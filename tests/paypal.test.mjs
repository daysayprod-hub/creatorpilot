// PayPal provider tests against a local mock of the PayPal REST API. Never talks to PayPal.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { execSync } from "node:child_process";

const BASE = process.env.BASE || "http://127.0.0.1:8788", PERSIST = process.env.PERSIST || ".wrangler-test-pp", PORT = 8798;
const st = { plans: [], subs: {}, orders: {}, n: 0, captureAmount: "2.99", calls: [] };
const srv = http.createServer((req, res) => {
  let body = ""; req.on("data", (c) => (body += c));
  req.on("end", () => {
    res.setHeader("Content-Type", "application/json"); const u = req.url, j = () => { try { return JSON.parse(body); } catch { return {}; } };
    st.calls.push(req.method + " " + u);
    const send = (o, code = 200) => { res.statusCode = code; res.end(JSON.stringify(o)); };
    if (u === "/v1/oauth2/token") return send({ access_token: "tok", expires_in: 3600 });
    if (u === "/v1/catalogs/products") return send({ id: "PROD1" });
    if (u === "/v1/billing/plans") { const b = j(); st.plans.push(b); return send({ id: "P-" + b.name.split(" ")[1].toUpperCase() }); }
    if (u === "/v1/billing/subscriptions" && req.method === "POST") { const b = j(), id = "I-SUB" + ++st.n + "XYZ"; st.subs[id] = { id, custom_id: b.custom_id, plan_id: b.plan_id, status: "APPROVAL_PENDING", subscriber: { payer_id: "PAYER" + st.n } }; return send({ id, links: [{ rel: "approve", href: "https://paypal.test/approve/" + id }] }); }
    let m = /^\/v1\/billing\/subscriptions\/([^/?]+)(\/\w+)?/.exec(u);
    if (m) {
      const s = st.subs[m[1]]; if (!s) return send({}, 404);
      if (m[2] === "/cancel") { s.status = "CANCELLED"; res.statusCode = 204; return res.end(); }
      if (m[2] === "/revise") return send({ links: [{ rel: "approve", href: "https://paypal.test/revise/" + s.id }] });
      if (m[2] === "/transactions") return send({ transactions: [{ id: "T1", status: "COMPLETED", amount_with_breakdown: { gross_amount: { value: "5.00", currency_code: "EUR" } }, time: new Date().toISOString() }] });
      return send(s);
    }
    if (u === "/v2/checkout/orders" && req.method === "POST") { const b = j(), id = "ORDER" + String(++st.n).padStart(8, "0") + "AB"; st.orders[id] = { id, status: "CREATED", purchase_units: [{ custom_id: b.purchase_units[0].custom_id, amount: b.purchase_units[0].amount }], body: b }; return send({ id, links: [{ rel: "payer-action", href: "https://paypal.test/pay/" + id }] }); }
    m = /^\/v2\/checkout\/orders\/([A-Z0-9]+)(\/capture)?$/.exec(u);
    if (m) {
      const o = st.orders[m[1]]; if (!o) return send({}, 404);
      if (m[2]) { o.status = "COMPLETED"; o.purchase_units[0].payments = { captures: [{ id: "CAP1", status: "COMPLETED", amount: { value: st.captureAmount, currency_code: "EUR" } }] }; }
      return send(o);
    }
    if (u === "/v1/notifications/verify-webhook-signature") return send({ verification_status: body.includes('"transmission_sig":"good"') && body.includes('"webhook_id":"WH-TEST"') ? "SUCCESS" : "FAILURE" });
    return send({}, 404);
  });
});
await new Promise((r) => srv.listen(PORT, "127.0.0.1", r));
test.after(() => srv.close());

let ipn = 40;
function client() {
  let cookie = ""; const ip = `10.7.0.${ipn++}`;
  const call = async (method, path, body, headers = {}) => {
    const h = { "CF-Connecting-IP": ip, Origin: BASE, ...headers }; if (body !== undefined) h["Content-Type"] = "application/json"; if (cookie) h.Cookie = cookie;
    const r = await fetch(BASE + path, { method, headers: h, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) });
    const sc = r.headers.get("set-cookie"); if (sc) cookie = sc.split(";")[0];
    return { status: r.status, json: await r.json().catch(() => null) };
  };
  return { call };
}
const rows = (q) => JSON.parse(execSync(`npx wrangler d1 execute creatorpilot --local --persist-to ${PERSIST} --command "${q}" --json`, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }))[0].results;
let cnt = 0;
async function newUser() {
  const c = client(), r = await c.call("POST", "/api/auth/register", { email: `pp${Date.now()}${cnt++}@example.com`, password: "correct-horse-battery", accept_terms: true, lang: "en" });
  assert.equal(r.status, 201, JSON.stringify(r.json)); return { c, id: r.json.user.id };
}
async function hook(evt, sig = "good") {
  const r = await fetch(BASE + "/api/paypal/webhook", { method: "POST", headers: { "Content-Type": "application/json", "CF-Connecting-IP": "10.7.9.9", "paypal-transmission-id": "tid", "paypal-transmission-sig": sig, "paypal-cert-url": "https://api.paypal.com/cert", "paypal-auth-algo": "SHA256withRSA", "paypal-transmission-time": new Date().toISOString() }, body: JSON.stringify(evt) });
  return { status: r.status, json: await r.json().catch(() => null) };
}
const subHook = (id, type, subId) => ({ id, event_type: type, resource: { id: subId } });
const urow = (id) => rows(`SELECT tier, sub_status, stripe_subscription_id AS sid, cancel_at_period_end AS cap, bonus_credits AS bonus FROM users WHERE id='${id}'`)[0];
const activate = (subId, plan) => { st.subs[subId].status = "ACTIVE"; st.subs[subId].plan_id = plan; st.subs[subId].billing_info = { next_billing_time: new Date(Date.now() + 30 * 864e5).toISOString() }; };

test("config reports PayPal as provider and billing enabled", async () => {
  const r = await client().call("GET", "/api/config");
  assert.equal(r.json.billingProvider, "paypal"); assert.equal(r.json.billingEnabled, true);
});
test("checkout creates plans once (EUR, correct prices) and returns the PayPal approval link", async () => {
  const a = await newUser(), r = await a.c.call("POST", "/api/billing/checkout", { plan: "pro", consent: true });
  assert.equal(r.status, 200, JSON.stringify(r.json)); assert.match(r.json.url, /^https:\/\/paypal\.test\/approve\/I-SUB/);
  const pro = st.plans.find((p) => p.name.includes("Pro")); assert.equal(pro.billing_cycles[0].pricing_scheme.fixed_price.value, "15.00"); assert.equal(pro.billing_cycles[0].pricing_scheme.fixed_price.currency_code, "EUR");
  const before = st.plans.length; await a.c.call("POST", "/api/billing/checkout", { plan: "pro", consent: true }); assert.equal(st.plans.length, before, "plan is cached, not re-created");
  assert.equal(urow(a.id).tier, "free", "no entitlement before PayPal confirms");
  assert.equal((await a.c.call("POST", "/api/billing/checkout", { plan: "gold", consent: true })).status, 400);
});
test("webhook with a bad signature is rejected and changes nothing", async () => {
  const a = await newUser(); await a.c.call("POST", "/api/billing/checkout", { plan: "plus", consent: true });
  const sid = Object.values(st.subs).find((s) => s.custom_id === a.id).id; activate(sid, "P-PLUS");
  const r = await hook(subHook("WH-bad1", "BILLING.SUBSCRIPTION.ACTIVATED", sid), "forged"); assert.equal(r.status, 400); assert.equal(urow(a.id).tier, "free");
});
test("verified ACTIVATED webhook grants the plan from PayPal data; replays are ignored", async () => {
  const a = await newUser(); await a.c.call("POST", "/api/billing/checkout", { plan: "plus", consent: true });
  const sid = Object.values(st.subs).find((s) => s.custom_id === a.id).id; activate(sid, "P-PLUS");
  const ev = subHook("WH-ok1", "BILLING.SUBSCRIPTION.ACTIVATED", sid);
  assert.equal((await hook(ev)).status, 200); const u = urow(a.id); assert.equal(u.tier, "plus"); assert.equal(u.sub_status, "active"); assert.equal(u.sid, sid);
  assert.equal((await hook(ev)).json.duplicate, true);
  assert.equal((await a.c.call("GET", "/api/me")).json.effectiveTier, "plus");
  const inv = await a.c.call("GET", "/api/billing/invoices"); assert.equal(inv.json.items[0].amount, 500);
});
test("a user cannot sync someone else's subscription", async () => {
  const a = await newUser(), b = await newUser(); await a.c.call("POST", "/api/billing/checkout", { plan: "plus", consent: true });
  const sid = Object.values(st.subs).find((s) => s.custom_id === a.id).id; activate(sid, "P-PLUS");
  const r = await b.c.call("POST", "/api/billing/paypal/sync", { subscription_id: sid }); assert.equal(r.status, 403); assert.equal(urow(b.id).tier, "free");
  assert.equal((await a.c.call("POST", "/api/billing/paypal/sync", { subscription_id: sid })).status, 200); assert.equal(urow(a.id).tier, "plus");
  assert.equal((await a.c.call("POST", "/api/billing/paypal/sync", { subscription_id: "../x" })).status, 400);
});
test("cancel keeps paid time until the period ends, then drops to free; resume is refused", async () => {
  const a = await newUser(); await a.c.call("POST", "/api/billing/checkout", { plan: "pro", consent: true });
  const sid = Object.values(st.subs).find((s) => s.custom_id === a.id).id; activate(sid, "P-PRO"); await hook(subHook("WH-c1", "BILLING.SUBSCRIPTION.ACTIVATED", sid));
  assert.equal((await a.c.call("POST", "/api/billing/cancel", {})).status, 200);
  let u = urow(a.id); assert.equal(u.cap, 1); assert.equal(u.tier, "pro"); assert.equal((await a.c.call("GET", "/api/me")).json.effectiveTier, "pro");
  assert.equal((await a.c.call("POST", "/api/billing/resume", {})).json.error, "resume_unsupported");
  execSync(`npx wrangler d1 execute creatorpilot --local --persist-to ${PERSIST} --command "UPDATE users SET current_period_end=1000 WHERE id='${a.id}'" --json`, { stdio: "ignore" });
  assert.equal((await a.c.call("GET", "/api/me")).json.effectiveTier, "free", "access ends with the paid period");
});
test("plan change returns an approval link and does not change the plan itself", async () => {
  const a = await newUser(); await a.c.call("POST", "/api/billing/checkout", { plan: "plus", consent: true });
  const sid = Object.values(st.subs).find((s) => s.custom_id === a.id).id; activate(sid, "P-PLUS"); await hook(subHook("WH-ch1", "BILLING.SUBSCRIPTION.ACTIVATED", sid));
  const r = await a.c.call("POST", "/api/billing/change", { plan: "pro", consent: true }); assert.match(r.json.url, /revise/); assert.equal(urow(a.id).tier, "plus");
});
test("credits: capture grants 100 once, only for the order's owner, only for the exact amount", async () => {
  const a = await newUser(), b = await newUser();
  const url = (await a.c.call("POST", "/api/billing/credits", { consent: true })).json.url; const oid = url.split("/").pop();
  assert.equal((await a.c.call("POST", "/api/billing/paypal/capture", { order_id: oid })).status, 402, "not approved/completed yet → no credits");
  st.orders[oid].status = "APPROVED";
  assert.equal((await b.c.call("POST", "/api/billing/paypal/capture", { order_id: oid })).status, 403); assert.equal(urow(b.id).bonus, 0);
  assert.equal((await a.c.call("POST", "/api/billing/paypal/capture", { order_id: oid })).status, 200); assert.equal(urow(a.id).bonus, 100);
  assert.equal((await a.c.call("POST", "/api/billing/paypal/capture", { order_id: oid })).status, 200); assert.equal(urow(a.id).bonus, 100, "idempotent");
  const url2 = (await a.c.call("POST", "/api/billing/credits", { consent: true })).json.url, o2 = url2.split("/").pop(); st.orders[o2].status = "APPROVED"; st.captureAmount = "0.01";
  assert.equal((await a.c.call("POST", "/api/billing/paypal/capture", { order_id: o2 })).status, 402); st.captureAmount = "2.99"; assert.equal(urow(a.id).bonus, 100);
  assert.equal((await a.c.call("POST", "/api/billing/paypal/capture", { order_id: "bad id" })).status, 400);
});
test("credits webhook backup grant shares the idempotency key with the capture route", async () => {
  const a = await newUser(), oid = (await a.c.call("POST", "/api/billing/credits", { consent: true })).json.url.split("/").pop();
  const ev = { id: "WH-cap1", event_type: "PAYMENT.CAPTURE.COMPLETED", resource: { id: "CAP1", status: "COMPLETED", custom_id: "credits100:" + a.id, amount: { value: "2.99", currency_code: "EUR" }, supplementary_data: { related_ids: { order_id: oid } } } };
  assert.equal((await hook(ev)).status, 200); assert.equal(urow(a.id).bonus, 100);
  st.orders[oid].status = "APPROVED"; await a.c.call("POST", "/api/billing/paypal/capture", { order_id: oid }); assert.equal(urow(a.id).bonus, 100, "no double grant");
});
