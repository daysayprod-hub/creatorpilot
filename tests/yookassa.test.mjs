// YooKassa tests against a local mock of its REST API. Never talks to YooKassa.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import crypto from "node:crypto";
import { execSync } from "node:child_process";

const BASE = process.env.BASE || "http://127.0.0.1:8788", PERSIST = process.env.PERSIST || ".wrangler-test-pp", PORT = 8797;
const AUTH = "Basic " + Buffer.from("shop1:secret1").toString("base64");
const pays = {}; let badAuth = 0;
const srv = http.createServer((req, res) => {
  let body = ""; req.on("data", (c) => (body += c));
  req.on("end", () => {
    res.setHeader("Content-Type", "application/json");
    if (req.headers.authorization !== AUTH) { badAuth++; res.statusCode = 401; return res.end("{}"); }
    if (req.method === "POST" && req.url === "/v3/payments") {
      if (!req.headers["idempotence-key"]) { res.statusCode = 400; return res.end("{}"); }
      const b = JSON.parse(body), id = crypto.randomUUID(); pays[id] = { id, status: "pending", paid: false, amount: b.amount, metadata: b.metadata, body: b, confirmation: { type: "redirect", confirmation_url: "https://yoomoney.test/pay/" + id } };
      return res.end(JSON.stringify(pays[id]));
    }
    const m = /^\/v3\/payments\/([0-9a-f-]+)$/.exec(req.url);
    if (req.method === "GET" && m && pays[m[1]]) return res.end(JSON.stringify(pays[m[1]]));
    res.statusCode = 404; res.end("{}");
  });
});
await new Promise((r) => srv.listen(PORT, "127.0.0.1", r));
test.after(() => srv.close());

let ipn = 90;
function client() {
  let cookie = ""; const ip = `10.8.0.${ipn++}`;
  const call = async (method, path, body) => {
    const h = { "CF-Connecting-IP": ip, Origin: BASE }; if (body !== undefined) h["Content-Type"] = "application/json"; if (cookie) h.Cookie = cookie;
    const r = await fetch(BASE + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = r.headers.get("set-cookie"); if (sc) cookie = sc.split(";")[0];
    return { status: r.status, json: await r.json().catch(() => null) };
  };
  return { call };
}
const rows = (q) => JSON.parse(execSync(`npx wrangler d1 execute creatorpilot --local --persist-to ${PERSIST} --command "${q}" --json`, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }))[0].results;
let cnt = 0;
async function newUser() {
  const c = client(), r = await c.call("POST", "/api/auth/register", { email: `yk${Date.now()}${cnt++}@example.com`, password: "correct-horse-battery", accept_terms: true, lang: "ru" });
  assert.equal(r.status, 201, JSON.stringify(r.json)); return { c, id: r.json.user.id };
}
const urow = (id) => rows(`SELECT tier, sub_status AS ss, current_period_end AS pe, cancel_at_period_end AS cap, bonus_credits AS bonus FROM users WHERE id='${id}'`)[0];
const idOf = (url) => url.split("/").pop();
const hook = async (id, ev = "payment.succeeded") => (await fetch(BASE + "/api/yookassa/webhook", { method: "POST", headers: { "Content-Type": "application/json", "CF-Connecting-IP": "10.8.9.9" }, body: JSON.stringify({ type: "notification", event: ev, object: { id, status: "succeeded", paid: true } }) })).status;
const succeed = (id) => { pays[id].status = "succeeded"; pays[id].paid = true; };

test("config exposes ruble prices and months", async () => {
  const r = await client().call("GET", "/api/config"); assert.deepEqual(r.json.yookassa.months, [1, 3, 12]); assert.equal(r.json.yookassa.prices.plus, 490);
});
test("payment creation: RUB amount computed server-side, auth and idempotence key sent, nothing granted yet", async () => {
  const a = await newUser(), r = await a.c.call("POST", "/api/billing/yookassa/checkout", { kind: "plan", consent: true, plan: "pro", months: 12 });
  assert.equal(r.status, 200, JSON.stringify(r.json)); const p = pays[idOf(r.json.url)];
  assert.equal(p.amount.value, "14900.00"); assert.equal(p.amount.currency, "RUB"); assert.equal(p.metadata.user_id, a.id); assert.equal(badAuth, 0);
  assert.equal(urow(a.id).tier, "free");
  assert.equal((await a.c.call("POST", "/api/billing/yookassa/checkout", { kind: "plan", consent: true, plan: "gold", months: 1 })).status, 400);
  assert.equal((await a.c.call("POST", "/api/billing/yookassa/checkout", { kind: "plan", consent: true, plan: "plus", months: 7 })).status, 400);
  assert.equal((await client().call("POST", "/api/billing/yookassa/checkout", { kind: "credits", consent: true })).status, 401);
});
test("webhook for an unpaid payment, or an unknown id, grants nothing", async () => {
  const a = await newUser(), id = idOf((await a.c.call("POST", "/api/billing/yookassa/checkout", { kind: "plan", consent: true, plan: "plus", months: 1 })).json.url);
  assert.equal(await hook(id), 200); assert.equal(urow(a.id).tier, "free", "status pending at YooKassa → no access");
  assert.equal(await hook(crypto.randomUUID()), 200); assert.equal(await hook("not-a-uuid"), 200);
});
test("paid plan: webhook grants prepaid time once; time expires; renewal extends", async () => {
  const a = await newUser(), id = idOf((await a.c.call("POST", "/api/billing/yookassa/checkout", { kind: "plan", consent: true, plan: "plus", months: 3 })).json.url); succeed(id);
  assert.equal(await hook(id), 200); const u = urow(a.id), t = Math.floor(Date.now() / 1000);
  assert.equal(u.tier, "plus"); assert.equal(u.cap, 1); assert.ok(Math.abs(u.pe - (t + 90 * 86400)) < 60);
  assert.equal(await hook(id), 200); assert.equal(urow(a.id).pe, u.pe, "replay does not extend twice");
  assert.equal((await a.c.call("GET", "/api/me")).json.effectiveTier, "plus");
  const id2 = idOf((await a.c.call("POST", "/api/billing/yookassa/checkout", { kind: "plan", consent: true, plan: "plus", months: 1 })).json.url); succeed(id2); await a.c.call("POST", "/api/billing/yookassa/check", {});
  assert.ok(Math.abs(urow(a.id).pe - (u.pe + 30 * 86400)) < 5, "same tier extends from the current end");
  execSync(`npx wrangler d1 execute creatorpilot --local --persist-to ${PERSIST} --command "UPDATE users SET current_period_end=1000 WHERE id='${a.id}'" --json`, { stdio: "ignore" });
  assert.equal((await a.c.call("GET", "/api/me")).json.effectiveTier, "free", "access ends with the prepaid period");
});
test("tampered amount at YooKassa is refused", async () => {
  const a = await newUser(), id = idOf((await a.c.call("POST", "/api/billing/yookassa/checkout", { kind: "plan", consent: true, plan: "pro", months: 1 })).json.url); succeed(id); pays[id].amount.value = "1.00";
  await hook(id); assert.equal(urow(a.id).tier, "free");
});
test("credits: +100 once via check route; another user cannot settle it", async () => {
  const a = await newUser(), b = await newUser(), id = idOf((await a.c.call("POST", "/api/billing/yookassa/checkout", { kind: "credits", consent: true })).json.url);
  assert.equal(pays[id].amount.value, "290.00"); assert.equal((await a.c.call("POST", "/api/billing/yookassa/check", {})).json.status, "pending");
  succeed(id); assert.equal((await a.c.call("POST", "/api/billing/yookassa/check", {})).json.status, "granted"); assert.equal(urow(a.id).bonus, 100);
  assert.equal((await a.c.call("POST", "/api/billing/yookassa/check", {})).json.status, "already"); await hook(id); assert.equal(urow(a.id).bonus, 100, "idempotent across webhook and check");
  assert.equal((await b.c.call("POST", "/api/billing/yookassa/check", {})).json.status, "unknown"); assert.equal(urow(b.id).bonus, 0);
});
