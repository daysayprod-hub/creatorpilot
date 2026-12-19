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

test("health + security headers, no CORS", async () => {
  const r = await client().call("GET", "/api/health");
  assert.equal(r.status, 200);
  for (const h of ["content-security-policy", "x-content-type-options", "strict-transport-security", "x-frame-options", "referrer-policy"]) assert.ok(r.headers.get(h), h);
  assert.equal(r.headers.get("access-control-allow-origin"), null);
});

test("registration: success, cookie flags, hash not exposed, duplicate, validation", async () => {
  const c = client();
  const email = `reg${Date.now()}@example.com`;
  const r = await c.call("POST", "/api/auth/register", { email, password: "correct-horse-battery", accept_terms: true });
  assert.equal(r.status, 201);
  assert.match(r.setCookie, /HttpOnly/); assert.match(r.setCookie, /Secure/); assert.match(r.setCookie, /SameSite=Lax/); assert.match(r.setCookie, /^__Host-/);
  assert.ok(!JSON.stringify(r.json).includes("pw_hash"));
  assert.equal(r.json.user.plan, "free");
  assert.equal((await client().call("POST", "/api/auth/register", { email, password: "correct-horse-battery", accept_terms: true })).status, 409);
  assert.equal((await client().call("POST", "/api/auth/register", { email: "bad", password: "correct-horse-battery", accept_terms: true })).status, 400);
  assert.equal((await client().call("POST", "/api/auth/register", { email: "a@b.co", password: "short", accept_terms: true })).status, 400);
  assert.equal((await client().call("POST", "/api/auth/register", { email: "a2@b.co", password: "correct-horse-battery" })).status, 400);
});

test("register cannot self-assign a paid plan", async () => {
  const c = client();
  const r = await c.call("POST", "/api/auth/register", { email: `p${Date.now()}@example.com`, password: "correct-horse-battery", accept_terms: true, plan: "pro", sub_status: "active" });
  assert.equal(r.status, 201);
  const me = await c.call("GET", "/api/me");
  assert.equal(me.json.effectivePlan, "free");
  assert.equal(me.json.user.plan, "free");
});

test("login/logout, wrong password, session invalidated after logout", async () => {
  const { c, email } = await newUser();
  const c2 = client();
  assert.equal((await c2.call("POST", "/api/auth/login", { email, password: "wrong-password-123" })).status, 401);
  assert.equal((await c2.call("POST", "/api/auth/login", { email: "nobody@example.com", password: "wrong-password-123" })).status, 401);
  const ok = await c2.call("POST", "/api/auth/login", { email, password: "correct-horse-battery" });
  assert.equal(ok.status, 200);
  assert.equal((await c2.call("GET", "/api/me")).status, 200);
  const stolen = c2.cookie;
  assert.equal((await c2.call("POST", "/api/auth/logout", {})).status, 200);
  const replay = await fetch(BASE + "/api/me", { headers: { Cookie: stolen } });
  assert.equal(replay.status, 401);
  assert.equal((await c.call("GET", "/api/me")).status, 200);
});

test("login brute force is rate limited", async () => {
  const { email } = await newUser();
  const c = client();
  let last;
  for (let i = 0; i < 8; i++) last = await c.call("POST", "/api/auth/login", { email, password: "wrong-password-" + i });
  assert.equal(last.status, 429);
  const good = await c.call("POST", "/api/auth/login", { email, password: "correct-horse-battery" });
  assert.equal(good.status, 429, "even correct password is blocked while locked");
});

test("registration spam from one IP is rate limited", async () => {
  const c = client("10.77.0.1");
  let statuses = [];
  for (let i = 0; i < 7; i++) statuses.push((await c.call("POST", "/api/auth/register", { email: `spam${Date.now()}${i}@example.com`, password: "correct-horse-battery", accept_terms: true })).status);
  assert.deepEqual(statuses.slice(0, 5), [201, 201, 201, 201, 201]);
  assert.equal(statuses[5], 429);
});

test("unauthenticated API access is rejected", async () => {
  const c = client();
  for (const [m, p, b] of [["GET", "/api/me"], ["POST", "/api/ai/ideas", { topic: "x" }], ["GET", "/api/posts"], ["GET", "/api/history"], ["POST", "/api/billing/checkout", { plan: "pro" }], ["GET", "/api/me/export"]]) {
    assert.equal((await c.call(m, p, b)).status, 401, `${m} ${p}`);
  }
});

test("CSRF: missing/foreign Origin and non-JSON content type are blocked", async () => {
  const { c } = await newUser();
  assert.equal((await c.call("POST", "/api/posts", { title: "t" }, { origin: null })).status, 403);
  assert.equal((await c.call("POST", "/api/posts", { title: "t" }, { origin: "https://evil.example" })).status, 403);
  assert.equal((await c.call("POST", "/api/posts", "title=t", { ct: "application/x-www-form-urlencoded", raw: true })).status, 415);
  assert.equal((await c.call("POST", "/api/posts", "title=t", { ct: "text/plain", raw: true })).status, 415);
  assert.equal((await c.call("POST", "/api/posts", { title: "ok" })).status, 201);
});

test("free plan: ideas/script/titles/hashtags work and are sanitized", async () => {
  const { c } = await newUser();
  const i = await c.call("POST", "/api/ai/ideas", { topic: "gaming", count: 15, language: "ru" });
  assert.equal(i.status, 200); assert.ok(i.json.ideas.length <= 5, "free capped at 5 ideas"); assert.equal(i.json.ideas[0].title, "Idea A");
  const s = await c.call("POST", "/api/ai/script", { topic: "gaming", duration: 60 });
  assert.equal(s.status, 200); assert.ok(s.json.script.startsWith("SCENE 1"));
  const t = await c.call("POST", "/api/ai/titles", { topic: "gaming" });
  assert.equal(t.status, 200); assert.equal(t.json.items[0].title, "T1");
  const h = await c.call("POST", "/api/ai/hashtags", { topic: "gaming" });
  assert.equal(h.status, 200); assert.deepEqual(h.json.hashtags, ["#one", "#two"]);
  assert.ok(calls.gemini.every((x) => x.key === "test-gemini-key"));
  assert.ok(calls.gemini.every((x) => !x.url.includes("key=")), "API key never in URL");
  const hist = await c.call("GET", "/api/history");
  assert.equal(hist.json.items.length, 4);
});

test("free plan limits: no content plan, script > 60s blocked, bad input rejected", async () => {
  const { c } = await newUser();
  assert.equal((await c.call("POST", "/api/ai/plan", { topic: "x", days: 7 })).status, 403);
  assert.equal((await c.call("POST", "/api/ai/script", { topic: "x", duration: 90 })).status, 403);
  assert.equal((await c.call("POST", "/api/ai/ideas", { topic: "" })).status, 400);
  assert.equal((await c.call("POST", "/api/ai/ideas", { topic: "x", platform: "Evil" })).status, 400);
  assert.equal((await c.call("POST", "/api/ai/ideas", { topic: { a: 1 } })).status, 400);
  assert.equal((await c.call("POST", "/api/ai/nonexistent", { topic: "x" })).status, 404);
  assert.equal((await c.call("POST", "/api/ai/ideas", "x".repeat(30000), { raw: true })).status, 413);
});

test("quota: 11th generation blocked server-side; failures do not consume quota", async () => {
  const { c, id } = await newUser();
  const before = (await c.call("GET", "/api/me")).json.usage.generations;
  const f = await c.call("POST", "/api/ai/ideas", { topic: "FORCE_FAIL" });
  assert.equal(f.status, 502);
  assert.equal((await c.call("GET", "/api/me")).json.usage.generations, before);
  assert.equal((await c.call("POST", "/api/ai/ideas", { topic: "ok" })).status, 200);
  sql(`UPDATE usage SET generations=10 WHERE user_id='${id}'`);
  const r = await c.call("POST", "/api/ai/ideas", { topic: "ok" });
  assert.equal(r.status, 402); assert.equal(r.json.error, "quota_exceeded");
});

test("per-user AI rate limit (10/min)", async () => {
  const { c, id } = await newUser();
  sql(`INSERT OR IGNORE INTO usage(user_id,period,generations,tokens) VALUES('${id}','x',0,0)`);
  let got429 = false;
  for (let i = 0; i < 12; i++) { const r = await c.call("POST", "/api/ai/hashtags", { topic: "t" }); if (r.status === 429) { got429 = true; break; } }
  assert.ok(got429);
});

test("IDOR: user B cannot read, change or delete user A data", async () => {
  const a = await newUser(), b = await newUser();
  const post = (await a.c.call("POST", "/api/posts", { title: "secret A" })).json.id;
  const metric = (await a.c.call("POST", "/api/metrics", { name: "m", views: 5 })).json.id;
  const gen = (await a.c.call("POST", "/api/ai/hashtags", { topic: "t" })).json.id;
  assert.equal((await b.c.call("GET", "/api/posts")).json.items.length, 0);
  assert.equal((await b.c.call("GET", "/api/metrics")).json.items.length, 0);
  assert.equal((await b.c.call("GET", "/api/history")).json.items.length, 0);
  assert.equal((await b.c.call("PATCH", `/api/posts/${post}`, { status: "posted" })).status, 404);
  await b.c.call("DELETE", `/api/posts/${post}`); await b.c.call("DELETE", `/api/metrics/${metric}`); await b.c.call("DELETE", `/api/history/${gen}`);
  assert.equal((await a.c.call("GET", "/api/posts")).json.items.length, 1, "A post intact");
  assert.equal((await a.c.call("GET", "/api/metrics")).json.items.length, 1, "A metric intact");
  assert.equal((await a.c.call("GET", "/api/history")).json.items.length, 1, "A history intact");
  assert.equal((await b.c.call("GET", "/api/me/export")).json.posts.length, 0);
});

test("SQL injection attempts are inert", async () => {
  const { c, email } = await newUser();
  const evil = "x'); DROP TABLE users;--";
  assert.equal((await c.call("POST", "/api/posts", { title: evil })).status, 201);
  assert.equal((await client().call("POST", "/api/auth/login", { email: "' OR 1=1 --", password: "whatever-pass-1" })).status, 401);
  assert.equal((await client().call("POST", "/api/auth/login", { email: `${email}' OR '1'='1`, password: "whatever-pass-1" })).status, 401);
  assert.equal((await c.call("GET", "/api/posts")).json.items[0].title, evil);
  assert.equal((await c.call("GET", "/api/me")).status, 200);
});

test("user cannot upgrade plan via API", async () => {
  const { c } = await newUser();
  await c.call("PATCH", "/api/me", { plan: "pro", sub_status: "active", lang: "ru" });
  const me = (await c.call("GET", "/api/me")).json;
  assert.equal(me.effectivePlan, "free"); assert.equal(me.user.lang, "ru");
  assert.equal((await c.call("POST", "/api/ai/plan", { topic: "x", days: 7 })).status, 403);
  assert.equal((await c.call("POST", "/api/billing/change", { plan: "pro" })).status, 400);
});

test("webhook: signature, tolerance, idempotency, entitlement lifecycle", async () => {
  const { c, id } = await newUser();
  const cust = "cus_" + id.slice(0, 8);
  const body = { topic: "x", days: 7 };
  assert.equal((await webhook(subEvent("evt_x", id, cust, "active"), { sig: "t=1,v1=deadbeef" })).status, 400);
  const raw = JSON.stringify(subEvent("evt_y", id, cust, "active"));
  assert.equal((await webhook(subEvent("evt_y", id, cust, "active"), { sig: sign(raw + " ") })).status, 400, "tampered body");
  assert.equal((await webhook(subEvent("evt_old", id, cust, "active"), { t: Math.floor(Date.now() / 1000) - 3600 })).status, 400, "replayed old timestamp");
  assert.equal((await c.call("POST", "/api/ai/plan", body)).status, 403, "still free");

  const t0 = Math.floor(Date.now() / 1000);
  const e1 = subEvent("evt_" + id + "1", id, cust, "active", "price_pro_test", t0);
  assert.equal((await webhook(e1)).status, 200);
  let me = (await c.call("GET", "/api/me")).json;
  assert.equal(me.effectivePlan, "pro");
  assert.equal((await c.call("POST", "/api/ai/plan", body)).status, 200, "pro gets content plan");
  assert.equal((await c.call("POST", "/api/ai/script", { topic: "x", duration: 180 })).status, 200);
  assert.ok(!((await c.call("POST", "/api/ai/plan", { topic: "x", days: 30 })).status >= 400));

  const dup = await webhook(e1);
  assert.equal(dup.json.duplicate, true, "duplicate event not reprocessed");

  const stale = subEvent("evt_" + id + "stale", id, cust, "canceled", "price_pro_test", t0 - 100);
  assert.equal((await webhook(stale)).status, 200);
  assert.equal((await c.call("GET", "/api/me")).json.effectivePlan, "pro", "stale event ignored");

  await webhook(subEvent("evt_" + id + "2", id, cust, "active", "price_basic_test", t0 + 10, { cancel_at_period_end: true }));
  me = (await c.call("GET", "/api/me")).json;
  assert.equal(me.effectivePlan, "basic"); assert.equal(me.user.cancel_at_period_end, true);
  assert.equal((await c.call("POST", "/api/ai/plan", { topic: "x", days: 30 })).status, 403, "basic limited to 14 days");
  assert.equal((await c.call("POST", "/api/ai/script", { topic: "x", duration: 180 })).status, 403);

  await webhook(subEvent("evt_" + id + "3", id, cust, "past_due", "price_basic_test", t0 + 20));
  assert.equal((await c.call("GET", "/api/me")).json.effectivePlan, "free", "failed payment removes paid access");

  await webhook(subEvent("evt_" + id + "4", id, cust, "active", "price_pro_test", t0 + 30));
  assert.equal((await c.call("GET", "/api/me")).json.effectivePlan, "pro");
  await webhook({ id: "evt_" + id + "5", type: "customer.subscription.deleted", created: t0 + 40, data: { object: { id: "sub_" + cust, customer: cust, status: "canceled", items: { data: [{ price: { id: "price_pro_test" } }] }, metadata: {} } } });
  assert.equal((await c.call("GET", "/api/me")).json.effectivePlan, "free", "cancellation ends access");
});

test("webhook: unknown price id never grants a paid plan", async () => {
  const { c, id } = await newUser();
  await webhook(subEvent("evt_" + id + "u", id, "cus_u" + id.slice(0, 6), "active", "price_unknown"));
  assert.equal((await c.call("GET", "/api/me")).json.effectivePlan, "free");
});

test("billing: checkout/portal/cancel go to Stripe server-side; DB plan unchanged until webhook", async () => {
  const { c, id } = await newUser();
  calls.stripe.length = 0;
  const co = await c.call("POST", "/api/billing/checkout", { plan: "basic" });
  assert.equal(co.status, 200); assert.match(co.json.url, /^https:\/\/checkout\.stripe\.test/);
  const sent = calls.stripe.at(-1);
  assert.equal(sent.auth, "Bearer sk_test_fake");
  assert.match(sent.body, /price_basic_test/); assert.match(sent.body, new RegExp(`client_reference_id=${id}`));
  assert.equal((await c.call("GET", "/api/me")).json.effectivePlan, "free", "checkout alone grants nothing");
  assert.equal((await c.call("POST", "/api/billing/checkout", { plan: "enterprise" })).status, 400);
  assert.equal((await c.call("POST", "/api/billing/portal", {})).status, 400, "no billing account yet");
  const cust = "cus_b" + id.slice(0, 8);
  await webhook(subEvent("evt_" + id + "b", id, cust, "active", "price_basic_test"));
  assert.equal((await c.call("POST", "/api/billing/checkout", { plan: "pro" })).status, 409, "no double subscription");
  assert.equal((await c.call("POST", "/api/billing/portal", {})).status, 200);
  assert.equal((await c.call("POST", "/api/billing/cancel", {})).status, 200);
  assert.match(calls.stripe.at(-1).body, /cancel_at_period_end=true/);
  assert.equal((await c.call("POST", "/api/billing/change", { plan: "pro" })).status, 200);
  assert.match(calls.stripe.at(-1).body, /price_pro_test/);
  assert.equal((await c.call("GET", "/api/me")).json.effectivePlan, "basic", "plan switches only after webhook");
});

test("password change invalidates other sessions", async () => {
  const { c, email } = await newUser();
  const c2 = client(); await c2.call("POST", "/api/auth/login", { email, password: "correct-horse-battery" });
  assert.equal((await c.call("POST", "/api/me/password", { current: "wrong-password", password: "another-long-password" })).status, 401);
  assert.equal((await c.call("POST", "/api/me/password", { current: "correct-horse-battery", password: "another-long-password" })).status, 200);
  assert.equal((await c2.call("GET", "/api/me")).status, 401);
  assert.equal((await c.call("GET", "/api/me")).status, 200);
  assert.equal((await client().call("POST", "/api/auth/login", { email, password: "another-long-password" })).status, 200);
});

test("GDPR: export and account deletion (needs password) removes all data", async () => {
  const { c, email, id } = await newUser();
  await c.call("POST", "/api/posts", { title: "mine" }); await c.call("POST", "/api/ai/hashtags", { topic: "t" });
  const ex = await c.call("GET", "/api/me/export");
  assert.equal(ex.status, 200); assert.equal(ex.json.posts.length, 1); assert.equal(ex.json.generations.length, 1); assert.ok(!JSON.stringify(ex.json).includes("pw_hash"));
  assert.equal((await c.call("DELETE", "/api/me", { password: "wrong-password-1" })).status, 401);
  assert.equal((await c.call("DELETE", "/api/me", { password: "correct-horse-battery" })).status, 200);
  assert.equal((await client().call("POST", "/api/auth/login", { email, password: "correct-horse-battery" })).status, 401);
  const left = JSON.parse(sql(`SELECT (SELECT COUNT(*) FROM posts WHERE user_id='${id}')+(SELECT COUNT(*) FROM generations WHERE user_id='${id}')+(SELECT COUNT(*) FROM sessions WHERE user_id='${id}') AS n`))[0].results[0].n;
  assert.equal(left, 0);
});

test("suspicious activity is logged", async () => {
  const n = JSON.parse(sql("SELECT COUNT(*) AS n FROM security_log WHERE kind IN ('csrf_blocked','login_failed','webhook_bad_signature','login_rate_limited')"))[0].results[0].n;
  assert.ok(n >= 4, `security_log rows: ${n}`);
});
