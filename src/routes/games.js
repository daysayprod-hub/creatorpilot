import { json, err, readJson, HttpError, now, sha256Hex, enc, timingSafeEqual, int } from "../lib.js";
import { rateLimit } from "../security.js";
import { QUIZ, RIDDLES, ACHIEVEMENTS, DAILY } from "../content.js";
import { dayNow } from "../plans.js";

const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function hmac(secret, data) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64u(await crypto.subtle.sign("HMAC", key, enc.encode(data)));
}
async function sign(env, payload) { const p = b64u(enc.encode(JSON.stringify(payload))); return `${p}.${await hmac(env.GAME_SECRET, p)}`; }
async function verify(env, token) {
  if (typeof token !== "string" || token.length > 600 || !token.includes(".")) return null;
  const [p, s] = token.split(".");
  if (!timingSafeEqual(s, await hmac(env.GAME_SECRET, p))) return null;
  try { return JSON.parse(atob(p.replace(/-/g, "+").replace(/_/g, "/"))); } catch { return null; }
}
// Deterministic PRNG so the server can recompute math problems from the seed.
function prng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function mathProblems(seed, n = 10) {
  const r = prng(seed), out = [];
  for (let i = 0; i < n; i++) {
    const op = ["+", "-", "×"][Math.floor(r() * 3)];
    const a = op === "×" ? 2 + Math.floor(r() * 11) : 10 + Math.floor(r() * 90);
    const b = op === "×" ? 2 + Math.floor(r() * 11) : 5 + Math.floor(r() * 60);
    out.push({ text: `${a} ${op} ${b}`, answer: op === "+" ? a + b : op === "-" ? a - b : a * b });
  }
  return out;
}
const pickIdx = (len, n) => { const a = [...Array(len).keys()]; for (let i = a.length - 1; i > 0; i--) { const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a.slice(0, n); };
const norm = (s) => String(s || "").toLowerCase().replace(/ё/g, "е").trim().replace(/^(a|an|the)\s+/, "");

async function award(env, user, game, score, detail) {
  const t = now(), day = dayNow();
  await env.DB.prepare("UPDATE users SET points=points+? WHERE id=?").bind(score, user.id).run();
  const got = [];
  const give = async (code) => { const r = await env.DB.prepare("INSERT OR IGNORE INTO achievements(user_id,code,at) VALUES(?,?,?)").bind(user.id, code, t).run(); if (r.meta.changes) got.push(code); };
  await give("first_game");
  const pts = (await env.DB.prepare("SELECT points FROM users WHERE id=?").bind(user.id).first()).points;
  if (pts >= 100) await give("points_100");
  if (pts >= 500) await give("points_500");
  if (game === "quiz" && detail.correct === detail.total) await give("perfect_quiz");
  if (game === "riddle") { const c = await env.DB.prepare("SELECT COUNT(*) c FROM scores WHERE user_id=? AND game='riddle' AND score>0").bind(user.id).first(); if (c.c >= 5) await give("riddle_master"); }
  let dailyBonus = 0;
  if (DAILY.includes(game) && score > 0) {
    const d = await env.DB.prepare("INSERT OR IGNORE INTO daily_done(user_id,day,task) VALUES(?,?,?)").bind(user.id, day, game).run();
    if (d.meta.changes) {
      dailyBonus = 5;
      await env.DB.prepare("UPDATE users SET points=points+5 WHERE id=?").bind(user.id).run();
      const c = await env.DB.prepare("SELECT COUNT(*) c FROM daily_done WHERE user_id=? AND day=?").bind(user.id, day).first();
      if (c.c >= DAILY.length) await give("daily_hero");
    }
  }
  return { achievements: got, dailyBonus };
}

export async function gamesRoutes(c) {
  const { env, path, method, request, user } = c;
  if (path === "/api/achievements" && method === "GET") {
    const rows = (await env.DB.prepare("SELECT code,at FROM achievements WHERE user_id=?").bind(user.id).all()).results;
    return json({ catalog: ACHIEVEMENTS, earned: rows, points: user.points });
  }
  if (path === "/api/daily" && method === "GET") {
    const rows = (await env.DB.prepare("SELECT task FROM daily_done WHERE user_id=? AND day=?").bind(user.id, dayNow()).all()).results;
    return json({ day: dayNow(), tasks: DAILY.map((t) => ({ task: t, done: rows.some((r) => r.task === t) })) });
  }
  if (path === "/api/leaderboard" && method === "GET") {
    const game = new URL(request.url).searchParams.get("game") || "points";
    if (game === "points") {
      const r = await env.DB.prepare("SELECT username,points AS score FROM users WHERE username IS NOT NULL AND points>0 ORDER BY points DESC LIMIT 20").all();
      return json({ items: r.results });
    }
    if (!["quiz", "riddle", "math"].includes(game)) throw new HttpError(400, "invalid_field");
    const r = await env.DB.prepare("SELECT u.username, MAX(s.score) score FROM scores s JOIN users u ON u.id=s.user_id WHERE s.game=? AND u.username IS NOT NULL GROUP BY s.user_id ORDER BY score DESC LIMIT 20").bind(game).all();
    return json({ items: r.results });
  }
  if (path === "/api/games/start" && method === "POST") {
    if (!env.GAME_SECRET) throw new HttpError(503, "games_not_configured");
    if (!(await rateLimit(env, `gs:${user.id}`, 20, 600)).ok) return err(429, "rate_limited");
    const body = await readJson(request);
    const game = body.game, lang = body.language === "ru" ? 1 : 0, t = now();
    if (game === "quiz") {
      const ids = pickIdx(QUIZ.length, 10);
      const token = await sign(env, { u: user.id, g: game, ids, t });
      return json({ token, questions: ids.map((i) => ({ q: QUIZ[i].q[lang], options: QUIZ[i].o[lang] })) });
    }
    if (game === "riddle") {
      const ids = pickIdx(RIDDLES.length, 5);
      return json({ token: await sign(env, { u: user.id, g: game, ids, t }), questions: ids.map((i) => ({ q: RIDDLES[i].q[lang] })) });
    }
    if (game === "math") {
      const seed = crypto.getRandomValues(new Uint32Array(1))[0];
      return json({ token: await sign(env, { u: user.id, g: game, seed, t }), questions: mathProblems(seed).map((p) => ({ q: p.text })) });
    }
    throw new HttpError(400, "invalid_field");
  }
  if (path === "/api/games/finish" && method === "POST") {
    if (!env.GAME_SECRET) throw new HttpError(503, "games_not_configured");
    const body = await readJson(request);
    const s = await verify(env, body.token);
    if (!s || s.u !== user.id) throw new HttpError(400, "invalid_token");
    const elapsed = now() - s.t;
    const answers = Array.isArray(body.answers) ? body.answers.slice(0, 12) : [];
    const lang = body.language === "ru" ? 1 : 0;
    const total = s.g === "quiz" ? s.ids.length : s.g === "riddle" ? s.ids.length : 10;
    if (elapsed > 3600) throw new HttpError(400, "token_expired");
    if (elapsed < total * 1.2) throw new HttpError(400, "too_fast"); // anti-bot minimum
    const id = await sha256Hex(body.token);
    let correct = 0;
    if (s.g === "quiz") s.ids.forEach((qi, i) => { if (Number(answers[i]) === QUIZ[qi].a) correct++; });
    else if (s.g === "riddle") s.ids.forEach((qi, i) => { if (RIDDLES[qi].a[lang].includes(norm(answers[i])) || RIDDLES[qi].a[1 - lang].includes(norm(answers[i]))) correct++; });
    else if (s.g === "math") mathProblems(s.seed).forEach((p, i) => { if (String(answers[i]).trim() === String(p.answer)) correct++; });
    else throw new HttpError(400, "invalid_token");
    const score = s.g === "riddle" ? correct * 15 : s.g === "math" ? correct * 10 + (elapsed < 60 && correct === 10 ? 20 : 0) : correct * 10;
    const ins = await env.DB.prepare("INSERT OR IGNORE INTO scores(id,user_id,game,score,detail,created_at) VALUES(?,?,?,?,?,?)").bind(id, user.id, s.g, score, JSON.stringify({ correct, total }), now()).run();
    if (!ins.meta.changes) throw new HttpError(409, "already_submitted"); // token is single-use
    const extra = await award(env, user, s.g, score, { correct, total });
    const out = { correct, total, score, ...extra };
    if (s.g !== "math") out.solutions = s.g === "quiz" ? s.ids.map((qi) => QUIZ[qi].a) : undefined;
    return json(out);
  }
  return null;
}
