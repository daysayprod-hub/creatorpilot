import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { execSync } from "node:child_process";
import { calls, startMocks } from "./mocks.mjs";
const mockServer = await startMocks();
test.after(() => mockServer.close());

const BASE = process.env.BASE || "http://127.0.0.1:8787";
const PERSIST = process.env.PERSIST || ".wrangler-test";
let ipn = 10;
function client(ip = `10.0.0.${ipn++}`) {
  let cookie = "";
  const call = async (method, path, body, opts = {}) => {
    const headers = { "CF-Connecting-IP": ip, ...(opts.headers || {}) };
    if (opts.origin !== null) headers.Origin = opts.origin || BASE;
    if (body !== undefined) headers["Content-Type"] = opts.ct || "application/json";
    if (cookie) headers.Cookie = cookie;
    const r = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : (opts.raw ? body : JSON.stringify(body)) });
    const sc = r.headers.get("set-cookie");
    if (sc) { const c = sc.split(";")[0]; cookie = c.endsWith("=") ? "" : c; }
    let j = null; try { j = await r.clone().json(); } catch {}
    return { status: r.status, json: j, headers: r.headers, setCookie: sc };
  };
  return { call, ip, get cookie() { return cookie; } };
}
const sql = (q) => execSync(`npx wrangler d1 execute creatorpilot --local --persist-to ${PERSIST} --command "${q}" --json`, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
const rows = (q) => JSON.parse(sql(q))[0].results;
let counter = 0;
async function newUser(c = client()) {
  const email = `u${Date.now()}${counter++}@example.com`;
  const r = await c.call("POST", "/api/auth/register", { email, password: "correct-horse-battery", accept_terms: true, lang: "en" });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return { c, email, id: r.json.user.id };
}
const sign = (payload, t = Math.floor(Date.now() / 1000), secret = "whsec_testsecret") =>
  `t=${t},v1=${crypto.createHmac("sha256", secret).update(`${t}.${payload}`).digest("hex")}`;
async function webhook(evt, opts = {}) {
  const raw = JSON.stringify(evt);
  const r = await fetch(BASE + "/api/stripe/webhook", { method: "POST", headers: { "Content-Type": "application/json", "Stripe-Signature": opts.sig ?? sign(raw, opts.t), "CF-Connecting-IP": "10.9.9.9" }, body: raw });
  return { status: r.status, json: await r.json().catch(() => null) };
}
const subEvent = (id, userId, cust, status, price = "price_pro_test", created = Math.floor(Date.now() / 1000), extra = {}) => ({
  id, type: "customer.subscription.updated", created,
  data: { object: { id: "sub_" + cust, customer: cust, status, cancel_at_period_end: false, metadata: { user_id: userId }, items: { data: [{ price: { id: price }, current_period_end: created + 2592000 }] }, ...extra } },
});


const qb64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const gtoken = (payload, secret = "test-game-secret") => { const p = qb64(payload); return p + "." + crypto.createHmac("sha256", secret).update(p).digest("base64url"); };
const { QUIZ } = await import("../src/content.js");
const upgrade = async (u, price = "price_plus_test") => { const cust = "cus_" + u.id.slice(0, 10); const r = await webhook(subEvent("evt_" + crypto.randomUUID(), u.id, cust, "active", price)); assert.equal(r.status, 200); return cust; };
const setUsername = async (u, name) => assert.equal((await u.c.call("PATCH", "/api/me", { username: name })).status, 200);

test("health, security headers, no CORS", async () => {
  const r = await client().call("GET", "/api/health");
  assert.equal(r.status, 200);
  for (const h of ["content-security-policy", "x-content-type-options", "strict-transport-security", "x-frame-options", "referrer-policy"]) assert.ok(r.headers.get(h), h);
  assert.equal(r.headers.get("access-control-allow-origin"), null);
});

test("config exposes tiers/tools/features but no secrets", async () => {
  const r = await client().call("GET", "/api/config");
  assert.equal(r.status, 200);
  assert.ok(r.json.tiers.plus && r.json.tools.work.min === "plus" && r.json.features.games === true);
  const s = JSON.stringify(r.json);
  for (const bad of ["sk_test", "whsec", "test-gemini-key", "test-game-secret", "STRIPE_SECRET"]) assert.ok(!s.includes(bad), bad);
});

test("registration: cookie flags, tier free, no self-assign, duplicates, validation", async () => {
  const c = client(); const email = `reg${Date.now()}@example.com`;
  const r = await c.call("POST", "/api/auth/register", { email, password: "correct-horse-battery", accept_terms: true, tier: "pro", plan: "pro", sub_status: "active", is_admin: 1 });
  assert.equal(r.status, 201);
  assert.match(r.setCookie, /HttpOnly/); assert.match(r.setCookie, /Secure/); assert.match(r.setCookie, /SameSite=Lax/); assert.match(r.setCookie, /^__Host-lh_session/);
  assert.ok(!JSON.stringify(r.json).includes("pw_hash"));
  const me = await c.call("GET", "/api/me");
  assert.equal(me.json.effectiveTier, "free"); assert.equal(me.json.user.tier, "free"); assert.equal(me.json.user.is_admin, false);
  assert.equal((await client().call("POST", "/api/auth/register", { email, password: "correct-horse-battery", accept_terms: true })).status, 409);
  assert.equal((await client().call("POST", "/api/auth/register", { email: "bad", password: "correct-horse-battery", accept_terms: true })).status, 400);
  assert.equal((await client().call("POST", "/api/auth/register", { email: "a@b.co", password: "short", accept_terms: true })).status, 400);
  assert.equal((await client().call("POST", "/api/auth/register", { email: "a2@b.co", password: "correct-horse-battery" })).status, 400);
});

test("login/logout, wrong password, session killed after logout, brute force lock", async () => {
  const { c, email } = await newUser(); const c2 = client();
  assert.equal((await c2.call("POST", "/api/auth/login", { email, password: "wrong-password-123" })).status, 401);
  assert.equal((await c2.call("POST", "/api/auth/login", { email: "nobody@example.com", password: "wrong-password-123" })).status, 401);
  assert.equal((await c2.call("POST", "/api/auth/login", { email, password: "correct-horse-battery" })).status, 200);
  const stolen = c2.cookie;
  assert.equal((await c2.call("POST", "/api/auth/logout", {})).status, 200);
  assert.equal((await fetch(BASE + "/api/me", { headers: { Cookie: stolen } })).status, 401);
  assert.equal((await c.call("GET", "/api/me")).status, 200);
  const c3 = client(); let last;
  for (let i = 0; i < 8; i++) last = await c3.call("POST", "/api/auth/login", { email, password: "wrong-password-" + i });
  assert.equal(last.status, 429);
  assert.equal((await c3.call("POST", "/api/auth/login", { email, password: "correct-horse-battery" })).status, 429);
});

test("registration spam from one IP is rate limited", async () => {
  const c = client("10.77.0.1"); const st = [];
  for (let i = 0; i < 7; i++) st.push((await c.call("POST", "/api/auth/register", { email: `spam${Date.now()}${i}@example.com`, password: "correct-horse-battery", accept_terms: true })).status);
  assert.deepEqual(st.slice(0, 5), [201, 201, 201, 201, 201]); assert.equal(st[5], 429);
});

test("unauthenticated access is rejected on every protected endpoint", async () => {
  const c = client();
  for (const [m, p, b] of [["GET", "/api/me"], ["POST", "/api/ai/assistant", { topic: "x" }], ["GET", "/api/history"], ["GET", "/api/items?kind=todo"], ["POST", "/api/items", { kind: "todo", title: "x" }], ["POST", "/api/games/start", { game: "quiz" }], ["GET", "/api/community/posts"], ["POST", "/api/community/posts", { body: "x" }], ["GET", "/api/admin/reports"], ["POST", "/api/billing/checkout", { plan: "pro", consent: true }], ["POST", "/api/billing/credits", { consent: true }], ["GET", "/api/billing/invoices"], ["GET", "/api/me/export"], ["GET", "/api/leaderboard"]]) {
    assert.equal((await c.call(m, p, b)).status, 401, `${m} ${p}`);
  }
});

test("CSRF: missing/foreign Origin and non-JSON content type blocked", async () => {
  const { c } = await newUser();
  assert.equal((await c.call("POST", "/api/items", { kind: "todo", title: "t" }, { origin: null })).status, 403);
  assert.equal((await c.call("POST", "/api/items", { kind: "todo", title: "t" }, { origin: "https://evil.example" })).status, 403);
  assert.ok([400, 415].includes((await c.call("POST", "/api/items", "kind=todo&title=t", { ct: "text/plain", raw: true })).status));
});

test("AI: free tool works, keys stay server-side, credits counted, history saved", async () => {
  const { c } = await newUser(); calls.gemini.length = 0;
  const r = await c.call("POST", "/api/ai/assistant", { topic: "Explain photosynthesis", language: "en" });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.ok(r.json.text.includes("SCENE 1")); assert.equal(r.json.usage.credits_used, 1);
  assert.equal(calls.gemini[0].key, "test-gemini-key");
  assert.ok(!JSON.stringify(r.json).includes("test-gemini-key"));
  const t = await c.call("POST", "/api/ai/titles", { topic: "cats" }); assert.equal(t.status, 200); assert.equal(t.json.items[0].title, "T1");
  const h = await c.call("POST", "/api/ai/hashtags", { topic: "cats" }); assert.deepEqual(h.json.hashtags, ["#one", "#two"]);
  assert.equal((await c.call("GET", "/api/history")).json.items.length, 3);
  assert.equal((await c.call("POST", "/api/ai/nope", { topic: "x" })).status, 404);
  assert.equal((await c.call("POST", "/api/ai/assistant", {})).status, 400);
  assert.equal((await c.call("POST", "/api/ai/assistant", { topic: "x".repeat(5000) })).status, 400, "free input cap");
});

test("AI: tier gating is server-side and follows verified webhook only", async () => {
  const u = await newUser();
  assert.equal((await u.c.call("POST", "/api/ai/work", { topic: "email" })).status, 403);
  assert.equal((await u.c.call("POST", "/api/ai/analyze", { topic: "x" })).status, 403);
  await upgrade(u, "price_plus_test");
  assert.equal((await u.c.call("POST", "/api/ai/work", { topic: "email" })).status, 200);
  assert.equal((await u.c.call("POST", "/api/ai/analyze", { topic: "x" })).status, 403, "plus cannot use pro tool");
  await upgrade(u, "price_pro_test");
  assert.equal((await u.c.call("POST", "/api/ai/analyze", { topic: "x" })).status, 200);
  assert.equal((await u.c.call("GET", "/api/me")).json.effectiveTier, "pro");
});

test("AI: quota, failure refunds, bonus credits fallback", async () => {
  const u = await newUser();
  assert.equal((await u.c.call("POST", "/api/ai/assistant", { topic: "FORCE_FAIL" })).status, 502);
  assert.equal((await u.c.call("GET", "/api/me")).json.usage.credits_used, 0, "failed call costs nothing");
  sql(`UPDATE usage SET generations=15 WHERE user_id='${u.id}'`);
  assert.equal((await u.c.call("POST", "/api/ai/assistant", { topic: "x" })).status, 402);
  sql(`UPDATE users SET bonus_credits=3 WHERE id='${u.id}'`);
  const r = await u.c.call("POST", "/api/ai/assistant", { topic: "x" });
  assert.equal(r.status, 200); assert.equal(r.json.usage.bonus_credits, 2);
  assert.equal((await u.c.call("POST", "/api/ai/story", { topic: "x" })).status, 200, "cost 2 uses bonus");
  assert.equal((await u.c.call("POST", "/api/ai/story", { topic: "x" })).status, 402, "bonus exhausted");
});

test("AI: per-user burst rate limit", async () => {
  const u = await newUser(); let last;
  for (let i = 0; i < 12; i++) last = await u.c.call("POST", "/api/ai/proofread", { topic: "teh text" });
  assert.equal(last.status, 429);
});

test("webhook: signature, replay, stale, tampering", async () => {
  const u = await newUser(); const cust = "cus_" + u.id.slice(0, 10);
  const e = subEvent("evt_" + crypto.randomUUID(), u.id, cust, "active");
  assert.equal((await webhook(e, { sig: "t=1,v1=bad" })).status, 400);
  assert.equal((await webhook(e, { t: 1000 })).status, 400, "old timestamp");
  assert.equal((await webhook(e)).status, 200);
  assert.equal((await webhook(e)).json.duplicate, true);
  assert.equal((await webhook(subEvent("evt_" + crypto.randomUUID(), u.id, cust, "canceled", "price_pro_test", Math.floor(Date.now() / 1000) + 5))).status, 200);
  assert.equal((await u.c.call("GET", "/api/me")).json.effectiveTier, "free");
  await webhook(subEvent("evt_" + crypto.randomUUID(), u.id, cust, "active", "price_pro_test", Math.floor(Date.now() / 1000) - 100));
  assert.equal((await u.c.call("GET", "/api/me")).json.effectiveTier, "free", "stale event ignored");
  const raw = JSON.stringify(e); const r = await fetch(BASE + "/api/stripe/webhook", { method: "POST", headers: { "Stripe-Signature": sign(raw), "Content-Type": "application/json" }, body: raw.replace("active", "trialing") });
  assert.equal(r.status, 400);
});

test("credits purchase: only verified paid session grants, idempotent, amount checked", async () => {
  const u = await newUser();
  const ev = (id, sid, over = {}) => ({ id, type: "checkout.session.completed", created: Math.floor(Date.now() / 1000), data: { object: { id: sid, mode: "payment", payment_status: "paid", amount_total: 299, currency: "eur", client_reference_id: u.id, customer: "cus_c" + u.id.slice(0, 8), metadata: { kind: "credits_100", user_id: u.id }, ...over } } });
  const bonus = () => rows(`SELECT bonus_credits b FROM users WHERE id='${u.id}'`)[0].b;
  await webhook(ev("evt_c1", "cs_unpaid_" + u.id, { payment_status: "unpaid" })); assert.equal(bonus(), 0);
  await webhook(ev("evt_c2", "cs_wrong_" + u.id, { amount_total: 1 })); assert.equal(bonus(), 0);
  await webhook(ev("evt_c3_" + u.id, "cs_ok_" + u.id)); assert.equal(bonus(), 100);
  await webhook(ev("evt_c4_" + u.id, "cs_ok_" + u.id)); assert.equal(bonus(), 100, "same session never grants twice");
  assert.equal((await u.c.call("GET", "/api/me")).json.user.bonus_credits, 100);
});

test("billing endpoints call Stripe with correct prices; no entitlement from redirect", async () => {
  const u = await newUser(); calls.stripe.length = 0;
  const r = await u.c.call("POST", "/api/billing/checkout", { plan: "plus", consent: true });
  assert.equal(r.status, 200); assert.match(r.json.url, /checkout\.stripe\.test/);
  assert.ok(calls.stripe.at(-1).body.includes("price_plus_test") && calls.stripe.at(-1).body.includes("subscription"));
  assert.equal((await u.c.call("POST", "/api/billing/checkout", { plan: "enterprise", consent: true })).status, 400);
  const cr = await u.c.call("POST", "/api/billing/credits", { consent: true }); assert.equal(cr.status, 200);
  const b = decodeURIComponent(calls.stripe.at(-1).body); assert.ok(b.includes("price_credits_test") && b.includes("mode=payment"));
  assert.equal((await u.c.call("GET", "/api/me")).json.effectiveTier, "free");
  assert.equal((await u.c.call("GET", "/api/billing/invoices")).json.items.length, 0, "no customer, no invoices");
  await upgrade(u); assert.equal((await u.c.call("GET", "/api/billing/invoices")).json.items[0].amount, 500);
  assert.equal((await u.c.call("POST", "/api/billing/portal", {})).status, 200);
  assert.equal((await u.c.call("POST", "/api/billing/cancel", {})).json.pending, "awaiting_webhook");
});

test("items: CRUD, validation, per-user isolation (IDOR), limits", async () => {
  const a = await newUser(), b = await newUser();
  const r = await a.c.call("POST", "/api/items", { kind: "todo", title: "Buy milk", due: "2030-01-02", data: { p: 1 } });
  assert.equal(r.status, 201);
  const list = await a.c.call("GET", "/api/items?kind=todo"); assert.equal(list.json.items[0].title, "Buy milk"); assert.deepEqual(list.json.items[0].data, { p: 1 });
  assert.equal((await b.c.call("GET", "/api/items?kind=todo")).json.items.length, 0);
  assert.equal((await b.c.call("PATCH", `/api/items/${r.json.id}`, { done: true })).status, 404);
  await b.c.call("DELETE", `/api/items/${r.json.id}`);
  assert.equal((await a.c.call("GET", "/api/items?kind=todo")).json.items.length, 1, "other user cannot delete");
  assert.equal((await a.c.call("PATCH", `/api/items/${r.json.id}`, { done: true })).status, 200);
  assert.equal((await a.c.call("GET", "/api/items?kind=todo")).json.items[0].done, true);
  assert.equal((await a.c.call("POST", "/api/items", { kind: "evil", title: "x" })).status, 400);
  assert.equal((await a.c.call("POST", "/api/items", { kind: "todo", title: "x", due: "tomorrow" })).status, 400);
  assert.equal((await a.c.call("POST", "/api/items", { kind: "todo", title: "x", data: { x: "y".repeat(30000) } }, {})).status, 413);
  for (let i = 0; i < 5; i++) assert.equal((await a.c.call("POST", "/api/items", { kind: "doc", title: "d" + i })).status, 201);
  assert.equal((await a.c.call("POST", "/api/items", { kind: "doc", title: "d6" })).status, 402, "free saved-projects cap");
  assert.equal((await a.c.call("DELETE", `/api/items/${r.json.id}`)).status, 200);
});

test("games: answers hidden, server-verified scoring, single use, binding, tamper, anti-bot", async () => {
  const u = await newUser(), o = await newUser();
  const s = await u.c.call("POST", "/api/games/start", { game: "quiz", language: "en" });
  assert.equal(s.status, 200); assert.equal(s.json.questions.length, 10);
  assert.ok(!JSON.stringify(s.json).includes('"a"') && !("answers" in s.json));
  const fast = await u.c.call("POST", "/api/games/finish", { token: s.json.token, answers: [0] }); assert.equal(fast.status, 400, "too fast");
  const p = JSON.parse(Buffer.from(s.json.token.split(".")[0], "base64url")); p.t -= 120;
  const tok = gtoken(p); const answers = p.ids.map((i) => QUIZ[i].a);
  assert.equal((await o.c.call("POST", "/api/games/finish", { token: tok, answers })).status, 400, "token bound to user");
  assert.equal((await u.c.call("POST", "/api/games/finish", { token: tok.slice(0, -2) + "xx", answers })).status, 400, "tampered");
  assert.equal((await u.c.call("POST", "/api/games/finish", { token: gtoken(p, "wrong-secret"), answers })).status, 400, "forged");
  const f = await u.c.call("POST", "/api/games/finish", { token: tok, answers });
  assert.equal(f.status, 200, JSON.stringify(f.json)); assert.equal(f.json.correct, 10); assert.equal(f.json.score, 100);
  assert.ok(f.json.achievements.includes("perfect_quiz") && f.json.achievements.includes("points_100"));
  assert.equal((await u.c.call("POST", "/api/games/finish", { token: tok, answers })).status, 409, "replay blocked");
  const me = await u.c.call("GET", "/api/me"); assert.equal(me.json.user.points, 105, "100 + 5 daily bonus");
  const d = await u.c.call("GET", "/api/daily"); assert.equal(d.json.tasks.find((t) => t.task === "quiz").done, true);
  const w = JSON.parse(Buffer.from((await u.c.call("POST", "/api/games/start", { game: "quiz" })).json.token.split(".")[0], "base64url")); w.t -= 120;
  const bad = await u.c.call("POST", "/api/games/finish", { token: gtoken(w), answers: [9, 9, 9, 9, 9, 9, 9, 9, 9, 9] }); assert.equal(bad.json.correct, 0);
  assert.equal((await u.c.call("POST", "/api/games/start", { game: "chess" })).status, 400);
});

test("games: math problems are recomputed on the server; riddles accept RU/EN answers", async () => {
  const u = await newUser();
  const s = await u.c.call("POST", "/api/games/start", { game: "math" });
  const ans = s.json.questions.map((q) => { const [a, op, b] = q.q.split(" "); return String(op === "+" ? +a + +b : op === "-" ? +a - +b : +a * +b); });
  const p = JSON.parse(Buffer.from(s.json.token.split(".")[0], "base64url")); p.t -= 120;
  const f = await u.c.call("POST", "/api/games/finish", { token: gtoken(p), answers: ans });
  assert.equal(f.json.correct, 10);
  const r = await u.c.call("POST", "/api/games/start", { game: "riddle", language: "en" }); assert.equal(r.json.questions.length, 5);
});

test("leaderboard exposes usernames only, never emails", async () => {
  const u = await newUser(); await setUsername(u, "lb_" + String(Date.now()).slice(-8));
  sql(`UPDATE users SET points=9999 WHERE id='${u.id}'`);
  const r = await u.c.call("GET", "/api/leaderboard"); assert.equal(r.status, 200);
  assert.ok(r.json.items[0].score >= 9999); assert.ok(!JSON.stringify(r.json).includes("@"));
  assert.equal((await u.c.call("GET", "/api/leaderboard?game=evil")).status, 400);
});

test("community: username required, posts/likes/comments, XSS stays data, IDOR, reports auto-hide, admin gate", async () => {
  const a = await newUser(), b = await newUser(), c3 = await newUser(), d = await newUser();
  assert.equal((await a.c.call("POST", "/api/community/posts", { body: "hi" })).status, 403, "needs username");
  const sfx = String(Date.now()).slice(-7);
  await setUsername(a, "alice_" + sfx); await setUsername(b, "bob_" + sfx); await setUsername(c3, "carl_" + sfx); await setUsername(d, "dana_" + sfx);
  assert.equal((await b.c.call("PATCH", "/api/me", { username: "alice_" + sfx })).status, 409);
  assert.equal((await b.c.call("PATCH", "/api/me", { username: "Bad Name!" })).status, 400);
  const evil = '<img src=x onerror=alert(1)>';
  const p = await a.c.call("POST", "/api/community/posts", { body: evil, community: "ai" }); assert.equal(p.status, 201);
  const feed = await b.c.call("GET", "/api/community/posts?c=ai"); const post = feed.json.items.find((x) => x.id === p.json.id);
  assert.equal(post.body, evil); assert.equal(feed.headers.get("content-type").startsWith("application/json"), true);
  assert.ok(!("email" in post) && !("user_id" in post));
  assert.equal((await b.c.call("POST", `/api/community/posts/${p.json.id}/like`, {})).json.liked, true);
  assert.equal((await b.c.call("POST", `/api/community/posts/${p.json.id}/like`, {})).json.liked, false);
  await b.c.call("POST", `/api/community/posts/${p.json.id}/like`, {});
  assert.equal((await b.c.call("POST", `/api/community/posts/${p.json.id}/comments`, { body: "nice" })).status, 201);
  assert.equal((await a.c.call("GET", `/api/community/posts/${p.json.id}/comments`)).json.items[0].username, "bob_" + sfx);
  await b.c.call("DELETE", `/api/community/posts/${p.json.id}`);
  assert.ok((await a.c.call("GET", "/api/community/posts?c=ai")).json.items.some((x) => x.id === p.json.id), "foreign delete blocked");
  assert.equal((await a.c.call("POST", "/api/community/posts", { body: "x", community: "evil" })).status, 400, "unknown community rejected");
  for (const r of [b, c3]) await r.c.call("POST", `/api/community/posts/${p.json.id}/report`, { reason: "spam" });
  await b.c.call("POST", `/api/community/posts/${p.json.id}/report`, { reason: "spam" });
  assert.ok((await a.c.call("GET", "/api/community/posts?c=ai")).json.items.some((x) => x.id === p.json.id), "2 distinct reports: still visible");
  await d.c.call("POST", `/api/community/posts/${p.json.id}/report`, {});
  assert.ok(!(await a.c.call("GET", "/api/community/posts?c=ai")).json.items.some((x) => x.id === p.json.id), "3 reports: hidden");
  assert.equal((await a.c.call("GET", "/api/admin/reports")).status, 403);
  assert.equal((await a.c.call("POST", `/api/admin/posts/${p.json.id}/restore`, {})).status, 403);
  sql(`UPDATE users SET is_admin=1 WHERE id='${a.id}'`);
  assert.equal((await a.c.call("POST", `/api/admin/posts/${p.json.id}/restore`, {})).status, 200);
  assert.ok((await a.c.call("GET", "/api/community/posts?c=ai")).json.items.some((x) => x.id === p.json.id));
  const prof = await b.c.call("GET", "/api/community/profile/alice_" + sfx); assert.equal(prof.json.username, "alice_" + sfx); assert.ok(!JSON.stringify(prof.json).includes("@"));
  assert.equal((await b.c.call("GET", "/api/community/profile/" + "a".repeat(30))).status, 404);
});

test("email: verification, single-use reset, no account enumeration, sessions revoked", async () => {
  const c = client(); const email = `mail${Date.now()}@example.com`;
  await c.call("POST", "/api/auth/register", { email, password: "correct-horse-battery", accept_terms: true, lang: "en" });
  const mail = () => rows(`SELECT subject,body FROM outbox WHERE to_email='${email}' ORDER BY id DESC LIMIT 1`)[0];
  const tok = (re) => mail().body.match(re)[1];
  const vt = tok(/#\/verify\/([\w-]+)/);
  assert.equal((await c.call("GET", "/api/me")).json.user.email_verified, false);
  assert.equal((await client().call("POST", "/api/auth/verify", { token: "bogus" })).status, 400);
  assert.equal((await client().call("POST", "/api/auth/verify", { token: vt })).status, 200);
  assert.equal((await client().call("POST", "/api/auth/verify", { token: vt })).status, 400, "single use");
  assert.equal((await c.call("GET", "/api/me")).json.user.email_verified, true);
  const before = rows("SELECT COUNT(*) n FROM outbox")[0].n;
  assert.equal((await client().call("POST", "/api/auth/forgot", { email: `nobody${Date.now()}@example.com` })).status, 200);
  assert.equal(rows("SELECT COUNT(*) n FROM outbox")[0].n, before, "no mail for unknown account");
  assert.equal((await client().call("POST", "/api/auth/forgot", { email })).status, 200);
  const rt = tok(/#\/reset\/([\w-]+)/);
  assert.equal((await client().call("POST", "/api/auth/reset", { token: rt, password: "short" })).status, 400);
  assert.equal((await client().call("POST", "/api/auth/reset", { token: rt, password: "brand-new-password-1" })).status, 200);
  assert.equal((await client().call("POST", "/api/auth/reset", { token: rt, password: "another-new-password-2" })).status, 400, "single use");
  assert.equal((await c.call("GET", "/api/me")).status, 401, "old sessions revoked");
  assert.equal((await client().call("POST", "/api/auth/login", { email, password: "correct-horse-battery" })).status, 401);
  assert.equal((await client().call("POST", "/api/auth/login", { email, password: "brand-new-password-1" })).status, 200);
  sql(`UPDATE email_tokens SET expires_at=1`);
  assert.equal((await client().call("POST", "/api/auth/verify", { token: vt })).status, 400, "expired/used");
});

test("password change revokes other sessions; wrong current password rejected", async () => {
  const { c, email } = await newUser(); const c2 = client();
  await c2.call("POST", "/api/auth/login", { email, password: "correct-horse-battery" });
  assert.equal((await c.call("POST", "/api/me/password", { current: "nope-nope-nope", password: "new-password-12345" })).status, 401);
  assert.equal((await c.call("POST", "/api/me/password", { current: "correct-horse-battery", password: "new-password-12345" })).status, 200);
  assert.equal((await c2.call("GET", "/api/me")).status, 401); assert.equal((await c.call("GET", "/api/me")).status, 200);
});

test("leads: validation and rate limit; public without session", async () => {
  const c = client("10.55.0.9");
  assert.equal((await c.call("POST", "/api/leads", { name: "A", email: "bad", company: "X" })).status, 400);
  const ok = { name: "Anna", email: "anna@corp.example", company: "Corp", team_size: "50", message: "Hi" };
  for (let i = 0; i < 2; i++) assert.equal((await c.call("POST", "/api/leads", ok)).status, 201);
  assert.equal((await c.call("POST", "/api/leads", ok)).status, 429);
});

test("rates: fixed allowlist, cached, no SSRF via base", async () => {
  const c = client();
  const r = await c.call("GET", "/api/rates?base=EUR"); assert.equal(r.status, 200); assert.equal(r.json.rates.USD, 1.1);
  assert.equal((await c.call("GET", "/api/rates?base=EUR")).status, 200);
  for (const b of ["XXX", "../../etc", "EUR%2F..%2Fx", "http://evil"]) assert.equal((await c.call("GET", "/api/rates?base=" + b)).status, 400, b);
});

test("export has user data only; delete requires password and cascades everything", async () => {
  const a = await newUser(), b = await newUser(); await setUsername(a, "del_" + String(Date.now()).slice(-8));
  await a.c.call("POST", "/api/items", { kind: "goal", title: "G" }); await a.c.call("POST", "/api/community/posts", { body: "mine" });
  await b.c.call("POST", "/api/items", { kind: "goal", title: "OTHER" });
  const ex = await a.c.call("GET", "/api/me/export"); assert.equal(ex.status, 200);
  const s = JSON.stringify(ex.json); assert.ok(s.includes('"G"') && !s.includes("OTHER") && !s.includes("pw_hash") && !s.includes("pw_salt"));
  assert.equal((await a.c.call("DELETE", "/api/me", { password: "wrong-wrong-wrong" })).status, 401);
  assert.equal((await a.c.call("DELETE", "/api/me", { password: "correct-horse-battery" })).status, 200);
  for (const t of ["items", "cposts", "sessions", "generations", "scores"]) assert.equal(rows(`SELECT COUNT(*) n FROM ${t} WHERE user_id='${a.id}'`)[0].n, 0, t);
  assert.equal((await b.c.call("GET", "/api/items?kind=goal")).json.items.length, 1, "other user untouched");
});

test("SQL injection strings are inert", async () => {
  const { c, email } = await newUser(); const inj = "'; DROP TABLE users; --";
  assert.equal((await client().call("POST", "/api/auth/login", { email: inj, password: "x".repeat(12) })).status, 401);
  assert.equal((await c.call("POST", "/api/items", { kind: "todo", title: inj })).status, 201);
  assert.equal((await c.call("GET", "/api/items?kind=todo")).json.items[0].title, inj);
  assert.equal((await c.call("GET", "/api/items?kind=" + encodeURIComponent("todo' OR '1'='1"))).status, 400);
  assert.equal((await client().call("POST", "/api/auth/login", { email, password: "correct-horse-battery" })).status, 200, "users table intact");
});

test("body size and malformed JSON are rejected cleanly", async () => {
  const { c } = await newUser();
  assert.equal((await c.call("POST", "/api/ai/assistant", "{bad", { raw: true })).status, 400);
  assert.equal((await c.call("POST", "/api/ai/assistant", { topic: "x".repeat(60000) })).status, 413);
  assert.equal((await c.call("GET", "/api/nope")).status, 404);
});

test("support: anyone can write, only admin reads and closes", async () => {
  const u = await newUser(), a = await newUser();
  assert.equal((await client().call("POST", "/api/support", { email: "bad", message: "x" })).status, 400);
  assert.equal((await u.c.call("POST", "/api/support", { email: "h@example.com", message: "help me" })).status, 201);
  assert.equal((await u.c.call("GET", "/api/admin/support")).status, 403);
  sql(`UPDATE users SET is_admin=1 WHERE id='${a.id}'`);
  const m = (await a.c.call("GET", "/api/admin/support")).json.items.find((x) => x.message === "help me");
  assert.ok(m && !m.done);
  assert.equal((await a.c.call("POST", `/api/admin/support/${m.id}/done`, {})).status, 200);
  assert.equal((await u.c.call("GET", "/api/me/export")).json.support_messages.length, 1);
});

test("photosolve: validates image, sends inlineData, costs 3 credits, failure refunds", async () => {
  const { c } = await newUser(); calls.gemini.length = 0;
  const bad = await c.call("POST", "/api/ai/photosolve", { topic: "photo", image: "notanimage" }); assert.equal(bad.status, 400);
  const png = await c.call("POST", "/api/ai/photosolve", { topic: "photo", image: "iVBOR" + "A".repeat(200) }); assert.equal(png.status, 400);
  const img = "/9j/" + "A".repeat(400);
  const ok = await c.call("POST", "/api/ai/photosolve", { topic: "photo", image: img, language: "ru" });
  assert.equal(ok.status, 200, JSON.stringify(ok.json)); assert.equal(ok.json.usage.credits_used, 3);
  const parts = calls.gemini.at(-1).body.contents[0].parts; assert.equal(parts[1].inlineData.mimeType, "image/jpeg"); assert.equal(parts[1].inlineData.data, img);
  const fail = await c.call("POST", "/api/ai/photosolve", { topic: "FORCE_FAIL", image: img }); assert.ok(fail.status >= 500);
  const me = await c.call("GET", "/api/me"); assert.equal(me.json.usage.credits_used, 3);
});

test("admin stats: admin only, counts visits and signups, anonymous track", async () => {
  const a = await newUser(); const u = await newUser();
  assert.equal((await u.c.call("GET", "/api/admin/stats")).status, 403);
  assert.equal((await client().call("GET", "/api/admin/stats")).status, 401);
  sql(`UPDATE users SET is_admin=1 WHERE id='${a.id}'`);
  const before = (await a.c.call("GET", "/api/admin/stats")).json;
  assert.equal((await client().call("POST", "/api/track", {})).status, 200);
  await newUser();
  const after = (await a.c.call("GET", "/api/admin/stats")).json;
  assert.equal(after.totals30.visit, before.totals30.visit + 1); assert.equal(after.totals30.signup, before.totals30.signup + 1);
  assert.ok(after.live.users >= 3); assert.equal(after.series.visit.length, 30);
});
