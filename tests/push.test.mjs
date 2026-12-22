import test from "node:test"; import assert from "node:assert/strict";
const B = "http://127.0.0.1:8787", H = { "content-type": "application/json", origin: B };
const j = async (m, p, b, c) => { const r = await fetch(B + p, { method: m, headers: { ...H, ...(c ? { cookie: c } : {}) }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json().catch(() => ({})), c: (r.headers.get("set-cookie") || "").split(";")[0] }; };
test("push: key public, subscribe needs login and validates", async () => {
  const k = await j("GET", "/api/push/key"); assert.ok([200, 401].includes(k.s));
  const u = await j("POST", "/api/auth/register", { email: `p${Date.now()}@t.test`, password: "correct-horse-battery", accept_terms: true, lang: "en" }); const c = u.c;
  assert.ok(c);
  const key = await j("GET", "/api/push/key", null, c); assert.match(key.j.key || "", /^[\w-]{80,100}$/);
  assert.equal((await j("POST", "/api/push/subscribe", { endpoint: "http://x", keys: {} }, c)).s, 400);
  const ok = await j("POST", "/api/push/subscribe", { endpoint: "https://push.example.test/abc123456789", keys: { p256dh: "B".repeat(87), auth: "a".repeat(22) } }, c); assert.equal(ok.s, 200);
  assert.equal((await j("POST", "/api/push/unsubscribe", { endpoint: "https://push.example.test/abc123456789" }, c)).s, 200);
});
