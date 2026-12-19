import { json, err, securityHeaders, readJson, str, oneOf, int, clientIp, randomId, now, HttpError } from "./lib.js";
import { rateLimit, logSecurity, sameOrigin, verifyTurnstile } from "./security.js";
import { COOKIE, getUser, register, checkLogin, createSession, sessionCookie, clearCookie, validateEmail, validatePassword, hashPassword, publicUser } from "./auth.js";
import { PLANS, effectivePlan, reserveGeneration, releaseGeneration, addTokens, getUsage } from "./plans.js";
import { buildTask, callGemini, shapeOutput } from "./ai.js";
import { billingEnabled, createCheckout, createPortal, changePlan, setCancel, cancelNow, verifyWebhook, handleWebhook } from "./billing.js";

const STATUSES = ["idea", "draft", "ready", "posted"];
const PLATFORMS = ["TikTok", "YouTube Shorts", "Instagram Reels", "YouTube", "LinkedIn", "Blog", "Other"];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      return await route(request, env, url);
    } catch (e) {
      if (e instanceof HttpError) return err(e.status, e.code);
      console.error("unhandled", e?.stack || e);
      return err(500, "server_error");
    }
  },
};

async function route(request, env, url) {
  const path = url.pathname;
  const method = request.method;
  if (!path.startsWith("/api/")) return env.ASSETS.fetch(request);
  const ip = clientIp(request);

  // Stripe webhook: authenticated by signature only (no cookies, no origin).
  if (path === "/api/stripe/webhook") {
    if (method !== "POST") throw new HttpError(405, "method_not_allowed");
    const raw = await request.text();
    if (raw.length > 1_000_000) throw new HttpError(413, "payload_too_large");
    if (!(await verifyWebhook(env.STRIPE_WEBHOOK_SECRET, raw, request.headers.get("Stripe-Signature")))) {
      await logSecurity(env, "webhook_bad_signature", { ip });
      throw new HttpError(400, "bad_signature");
    }
    let event;
    try { event = JSON.parse(raw); } catch { throw new HttpError(400, "invalid_json"); }
    if (!event?.id || !event?.type) throw new HttpError(400, "invalid_event");
    const ins = await env.DB.prepare("INSERT OR IGNORE INTO stripe_events(event_id,type,processed_at) VALUES(?,?,?)").bind(event.id, event.type, now()).run();
    if (!ins.meta.changes) return json({ received: true, duplicate: true });
    try { await handleWebhook(env, event); }
    catch (e) {
      await env.DB.prepare("DELETE FROM stripe_events WHERE event_id=?").bind(event.id).run(); // allow Stripe retry
      console.error("webhook failed", e?.stack || e);
      throw new HttpError(500, "webhook_failed");
    }
    return json({ received: true });
  }

  if (path === "/api/health") return json({ ok: true });
  if ((await rateLimit(env, `ip:${ip}`, 300, 60)).ok === false) {
    await logSecurity(env, "ip_rate_limited", { ip });
    return err(429, "rate_limited", { "Retry-After": "30" });
  }

  const unsafe = method !== "GET" && method !== "HEAD";
  if (unsafe && !sameOrigin(request, url)) {
    await logSecurity(env, "csrf_blocked", { ip, detail: path });
    throw new HttpError(403, "bad_origin");
  }

  if (path === "/api/config" && method === "GET") {
    return json({
      turnstileSiteKey: env.TURNSTILE_SITEKEY || null,
      billingEnabled: billingEnabled(env),
      priceLabels: { basic: env.PRICE_LABEL_BASIC || null, pro: env.PRICE_LABEL_PRO || null },
      plans: PLANS,
    });
  }

  // ---- unauthenticated auth endpoints ----
  if (path === "/api/auth/register" && method === "POST") {
    const body = await readJson(request);
    if (!(await rateLimit(env, `reg:h:${ip}`, 5, 3600)).ok || !(await rateLimit(env, `reg:d:${ip}`, 15, 86400)).ok) {
      await logSecurity(env, "register_rate_limited", { ip });
      return err(429, "rate_limited");
    }
    if (!(await verifyTurnstile(env, body.turnstile, ip))) throw new HttpError(400, "bot_check_failed");
    if (body.accept_terms !== true) throw new HttpError(400, "terms_required");
    const email = validateEmail(body.email);
    const password = validatePassword(body.password);
    const id = await register(env, email, password, body.lang);
    const token = await createSession(env, id);
    const user = await env.DB.prepare("SELECT * FROM users WHERE id=?").bind(id).first();
    return json({ user: publicUser(user) }, 201, { "Set-Cookie": sessionCookie(token) });
  }
  if (path === "/api/auth/login" && method === "POST") {
    const body = await readJson(request);
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase().slice(0, 254) : "";
    const ipRl = await rateLimit(env, `login:ip:${ip}`, 20, 900);
    const emRl = await rateLimit(env, `login:em:${email}`, 6, 900);
    if (!ipRl.ok || !emRl.ok) {
      await logSecurity(env, "login_rate_limited", { ip, detail: email });
      return err(429, "rate_limited", { "Retry-After": String(Math.max(ipRl.retryAfter, emRl.retryAfter)) });
    }
    if (typeof body.password !== "string" || body.password.length > 128 || !email) throw new HttpError(400, "invalid_credentials");
    const user = await checkLogin(env, email, body.password);
    if (!user) {
      await logSecurity(env, "login_failed", { ip, detail: email });
      throw new HttpError(401, "invalid_credentials");
    }
    const token = await createSession(env, user.id);
    return json({ user: publicUser(user) }, 200, { "Set-Cookie": sessionCookie(token) });
  }

  // ---- everything below needs a session ----
  const user = await getUser(env, request);
  if (!user) throw new HttpError(401, "unauthorized");

  if (path === "/api/auth/logout" && method === "POST") {
    await env.DB.prepare("DELETE FROM sessions WHERE token_hash=?").bind(user._token_hash).run();
    return json({ ok: true }, 200, { "Set-Cookie": clearCookie() });
  }
  const plan = effectivePlan(user);

  if (path === "/api/me" && method === "GET") {
    return json({ user: publicUser(user), effectivePlan: plan, limits: PLANS[plan], usage: await getUsage(env, user.id) });
  }
  if (path === "/api/me" && method === "PATCH") {
    const body = await readJson(request);
    const lang = oneOf(body.lang, ["en", "ru"], user.lang);
    await env.DB.prepare("UPDATE users SET lang=? WHERE id=?").bind(lang, user.id).run();
    return json({ ok: true });
  }
  if (path === "/api/me/password" && method === "POST") {
    const body = await readJson(request);
    if (!(await rateLimit(env, `pw:${user.id}`, 5, 900)).ok) return err(429, "rate_limited");
    const cur = await checkLogin(env, user.email, String(body.current || "").slice(0, 128));
    if (!cur) throw new HttpError(401, "invalid_credentials");
    const { hash, salt } = await hashPassword(validatePassword(body.password));
    await env.DB.prepare("UPDATE users SET pw_hash=?, pw_salt=? WHERE id=?").bind(hash, salt, user.id).run();
    await env.DB.prepare("DELETE FROM sessions WHERE user_id=? AND token_hash<>?").bind(user.id, user._token_hash).run();
    return json({ ok: true });
  }
  if (path === "/api/me/export" && method === "GET") {
    const q = (sql) => env.DB.prepare(sql).bind(user.id).all().then((r) => r.results);
    return json({
      account: { email: user.email, lang: user.lang, plan: user.plan, created_at: user.created_at },
      generations: await q("SELECT id,tool,input,output,created_at FROM generations WHERE user_id=?"),
      posts: await q("SELECT id,title,platform,planned_date,status,body,created_at FROM posts WHERE user_id=?"),
      metrics: await q("SELECT id,name,platform,views,likes,comments,retention,created_at FROM metrics WHERE user_id=?"),
    }, 200, { "Content-Disposition": 'attachment; filename="creatorpilot-export.json"' });
  }
  if (path === "/api/me" && method === "DELETE") {
    const body = await readJson(request);
    if (!(await rateLimit(env, `del:${user.id}`, 5, 900)).ok) return err(429, "rate_limited");
    if (!(await checkLogin(env, user.email, String(body.password || "").slice(0, 128)))) throw new HttpError(401, "invalid_credentials");
    await cancelNow(env, user);
    await env.DB.prepare("DELETE FROM users WHERE id=?").bind(user.id).run(); // FK cascade removes all user data
    return json({ ok: true }, 200, { "Set-Cookie": clearCookie() });
  }

  // ---- AI ----
  let m;
  if ((m = path.match(/^\/api\/ai\/([a-z]+)$/)) && method === "POST") {
    const tool = m[1];
    if (!PLANS[plan].tools.includes(tool)) {
      if (["ideas", "script", "titles", "hashtags", "plan"].includes(tool)) throw new HttpError(403, "plan_required");
      throw new HttpError(404, "unknown_tool");
    }
    const body = await readJson(request);
    const task = buildTask(tool, body, plan);
    const rl = await rateLimit(env, `ai:${user.id}`, 10, 60);
    if (!rl.ok) {
      await logSecurity(env, "ai_rate_limited", { ip, userId: user.id });
      return err(429, "rate_limited", { "Retry-After": String(rl.retryAfter) });
    }
    if (!env.GEMINI_API_KEY) throw new HttpError(503, "ai_not_configured");
    const res = await reserveGeneration(env, user, plan);
    if (!res.ok) {
      if (res.reason === "quota_exceeded") await logSecurity(env, "quota_hit", { ip, userId: user.id, detail: plan });
      throw new HttpError(res.reason === "quota_exceeded" ? 402 : 503, res.reason);
    }
    let out, tokens;
    try {
      const r = await callGemini(env, task);
      tokens = r.tokens;
      out = shapeOutput(tool, r.text, task);
    } catch (e) {
      await releaseGeneration(env, user.id); // failed calls do not consume quota
      throw e;
    }
    await addTokens(env, user.id, tokens);
    const id = randomId();
    await env.DB.prepare("INSERT INTO generations(id,user_id,tool,input,output,tokens,created_at) VALUES(?,?,?,?,?,?,?)")
      .bind(id, user.id, tool, JSON.stringify(task.input), JSON.stringify(out), tokens, now()).run();
    await env.DB.prepare(
      "DELETE FROM generations WHERE user_id=? AND id NOT IN (SELECT id FROM generations WHERE user_id=? ORDER BY created_at DESC, rowid DESC LIMIT ?)"
    ).bind(user.id, user.id, PLANS[plan].maxHistory).run();
    return json({ id, ...out, usage: await getUsage(env, user.id) });
  }

  // ---- history ----
  if (path === "/api/history" && method === "GET") {
    const rows = await env.DB.prepare("SELECT id,tool,input,output,created_at FROM generations WHERE user_id=? ORDER BY created_at DESC, rowid DESC LIMIT 100").bind(user.id).all();
    return json({ items: rows.results.map((r) => ({ ...r, input: JSON.parse(r.input), output: JSON.parse(r.output) })) });
  }
  if ((m = path.match(/^\/api\/history\/([0-9a-f]{32})$/)) && method === "DELETE") {
    await env.DB.prepare("DELETE FROM generations WHERE id=? AND user_id=?").bind(m[1], user.id).run();
    return json({ ok: true });
  }

  // ---- planner ----
  if (path === "/api/posts" && method === "GET") {
    const rows = await env.DB.prepare("SELECT id,title,platform,planned_date,status,body FROM posts WHERE user_id=? ORDER BY created_at DESC LIMIT 500").bind(user.id).all();
    return json({ items: rows.results });
  }
  if (path === "/api/posts" && method === "POST") {
    const body = await readJson(request, 40000);
    const cnt = await env.DB.prepare("SELECT COUNT(*) c FROM posts WHERE user_id=?").bind(user.id).first();
    if (cnt.c >= PLANS[plan].maxPosts) throw new HttpError(402, "posts_limit");
    const title = str(body.title, 200, { required: true });
    const date = str(body.planned_date, 10);
    if (date && !DATE_RE.test(date)) throw new HttpError(400, "invalid_field");
    const id = randomId();
    await env.DB.prepare("INSERT INTO posts(id,user_id,title,platform,planned_date,status,body,created_at) VALUES(?,?,?,?,?,?,?,?)")
      .bind(id, user.id, title, oneOf(body.platform, PLATFORMS, "Other"), date || null, oneOf(body.status, STATUSES, "idea"), str(body.body, 20000) || null, now()).run();
    return json({ id }, 201);
  }
  if ((m = path.match(/^\/api\/posts\/([0-9a-f]{32})$/))) {
    if (method === "PATCH") {
      const body = await readJson(request);
      const r = await env.DB.prepare("UPDATE posts SET status=? WHERE id=? AND user_id=?").bind(oneOf(body.status, STATUSES, null) ?? (() => { throw new HttpError(400, "invalid_field"); })(), m[1], user.id).run();
      if (!r.meta.changes) throw new HttpError(404, "not_found");
      return json({ ok: true });
    }
    if (method === "DELETE") {
      await env.DB.prepare("DELETE FROM posts WHERE id=? AND user_id=?").bind(m[1], user.id).run();
      return json({ ok: true });
    }
  }

  // ---- analytics (manual entry) ----
  if (path === "/api/metrics" && method === "GET") {
    const rows = await env.DB.prepare("SELECT id,name,platform,views,likes,comments,retention,created_at FROM metrics WHERE user_id=? ORDER BY created_at DESC LIMIT 500").bind(user.id).all();
    return json({ items: rows.results });
  }
  if (path === "/api/metrics" && method === "POST") {
    const body = await readJson(request);
    const cnt = await env.DB.prepare("SELECT COUNT(*) c FROM metrics WHERE user_id=?").bind(user.id).first();
    if (cnt.c >= PLANS[plan].maxPosts) throw new HttpError(402, "posts_limit");
    const id = randomId();
    await env.DB.prepare("INSERT INTO metrics(id,user_id,name,platform,views,likes,comments,retention,created_at) VALUES(?,?,?,?,?,?,?,?,?)")
      .bind(id, user.id, str(body.name, 200, { required: true }), oneOf(body.platform, PLATFORMS, "Other"),
        int(body.views, 0, 1e10, 0), int(body.likes, 0, 1e10, 0), int(body.comments, 0, 1e10, 0), int(body.retention, 0, 100, 0), now()).run();
    return json({ id }, 201);
  }
  if ((m = path.match(/^\/api\/metrics\/([0-9a-f]{32})$/)) && method === "DELETE") {
    await env.DB.prepare("DELETE FROM metrics WHERE id=? AND user_id=?").bind(m[1], user.id).run();
    return json({ ok: true });
  }

  // ---- billing ----
  if (path.startsWith("/api/billing/") && method === "POST") {
    if (!(await rateLimit(env, `bill:${user.id}`, 10, 300)).ok) return err(429, "rate_limited");
    const body = await readJson(request);
    const act = path.slice("/api/billing/".length);
    if (act === "checkout") return json({ url: await createCheckout(env, user, oneOf(body.plan, ["basic", "pro"], null) ?? (() => { throw new HttpError(400, "invalid_plan"); })()) });
    if (act === "portal") return json({ url: await createPortal(env, user) });
    if (act === "change") { await changePlan(env, user, oneOf(body.plan, ["basic", "pro"], null) ?? (() => { throw new HttpError(400, "invalid_plan"); })()); return json({ ok: true, pending: "awaiting_webhook" }); }
    if (act === "cancel") { await setCancel(env, user, true); return json({ ok: true, pending: "awaiting_webhook" }); }
    if (act === "resume") { await setCancel(env, user, false); return json({ ok: true, pending: "awaiting_webhook" }); }
  }
  throw new HttpError(404, "not_found");
}
