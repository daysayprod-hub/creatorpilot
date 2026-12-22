import { bump } from "./stats.js";
// PayPal provider (Subscriptions + Orders v2). Same surface as billing.js so the router can switch with PAYMENT_PROVIDER=paypal.
// Money state is only ever changed from data fetched from PayPal's API with our own credentials
// (webhook payloads are verified by PayPal's verify-webhook-signature API, and subscription state is re-read from the API).
// Column reuse: users.stripe_subscription_id holds the PayPal subscription id, users.stripe_customer_id the PayPal payer id.
import { now, HttpError } from "./lib.js";
import { logSecurity } from "./security.js";

const PLAN_PRICE = { plus: "5.00", pro: "15.00" };
const CREDITS = { value: "2.99", currency: "EUR", amount: 100 };
const base = (env) => env.PAYPAL_API_BASE || (env.PAYPAL_ENV === "live" ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com");
export const billingEnabled = (env) => !!(env.PAYPAL_CLIENT_ID && env.PAYPAL_CLIENT_SECRET && env.PAYPAL_WEBHOOK_ID);

let tokenCache = { v: null, exp: 0, key: "" };
async function token(env) {
  const key = env.PAYPAL_CLIENT_ID + base(env);
  if (tokenCache.v && tokenCache.key === key && tokenCache.exp > Date.now() + 30000) return tokenCache.v;
  const r = await fetch(base(env) + "/v1/oauth2/token", {
    method: "POST",
    headers: { Authorization: "Basic " + btoa(`${env.PAYPAL_CLIENT_ID}:${env.PAYPAL_CLIENT_SECRET}`), "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=client_credentials", signal: AbortSignal.timeout(20000),
  });
  if (!r.ok) throw new HttpError(502, "billing_upstream_error");
  const j = await r.json();
  tokenCache = { v: j.access_token, exp: Date.now() + (j.expires_in || 300) * 1000, key };
  return j.access_token;
}
async function pp(env, method, path, body, extraHeaders = {}, raw = false) {
  if (!billingEnabled(env)) throw new HttpError(503, "billing_not_configured");
  const r = await fetch(base(env) + path, {
    method, signal: AbortSignal.timeout(20000),
    headers: { Authorization: "Bearer " + (await token(env)), "Content-Type": "application/json", ...extraHeaders },
    body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
  });
  const text = await r.text(); let j = {};
  try { j = text ? JSON.parse(text) : {}; } catch { /* non-JSON */ }
  if (!r.ok) { console.error("paypal error", method, path, r.status, text.slice(0, 300)); const e = new HttpError(502, "billing_upstream_error"); e.upstream = j; throw e; }
  return j;
}
const link = (j, ...rels) => (j.links || []).find((l) => rels.includes(l.rel))?.href;
const origin = (env) => env.APP_ORIGIN;
const rid = () => crypto.randomUUID();

// ---- plans are created once (lazily) and cached; PAYPAL_PLAN_PLUS / PAYPAL_PLAN_PRO override ----
async function cacheGet(env, k) { const r = await env.DB.prepare("SELECT json FROM rates_cache WHERE base=?").bind(k).first(); return r?.json || null; }
async function cachePut(env, k, v) { await env.DB.prepare("INSERT OR REPLACE INTO rates_cache(base,json,fetched_at) VALUES(?,?,?)").bind(k, v, now()).run(); }
async function planId(env, plan, create) {
  const fromEnv = plan === "plus" ? env.PAYPAL_PLAN_PLUS : env.PAYPAL_PLAN_PRO;
  if (fromEnv) return fromEnv;
  const k = `__pp_plan_${plan}_${env.PAYPAL_API_BASE ? "mock" : env.PAYPAL_ENV === "live" ? "live" : "sbx"}`;
  let id = await cacheGet(env, k);
  if (id || !create) return id;
  const pk = k.replace("plan_" + plan, "product");
  let prod = await cacheGet(env, pk);
  if (!prod) { prod = (await pp(env, "POST", "/v1/catalogs/products", { name: "LifeHub", description: "LifeHub subscription", type: "SERVICE", category: "SOFTWARE" }, { "PayPal-Request-Id": "lifehub-product-v1" })).id; await cachePut(env, pk, prod); }
  const p = await pp(env, "POST", "/v1/billing/plans", {
    product_id: prod, name: "LifeHub " + plan[0].toUpperCase() + plan.slice(1), status: "ACTIVE",
    billing_cycles: [{ frequency: { interval_unit: "MONTH", interval_count: 1 }, tenure_type: "REGULAR", sequence: 1, total_cycles: 0, pricing_scheme: { fixed_price: { value: PLAN_PRICE[plan], currency_code: "EUR" } } }],
    payment_preferences: { auto_bill_outstanding: true, payment_failure_threshold: 3 },
    taxes: { percentage: env.PAYPAL_TAX_PERCENT || "0", inclusive: true },
  }, { "PayPal-Request-Id": `lifehub-plan-${plan}-v1` });
  await cachePut(env, k, p.id);
  return p.id;
}
async function planForId(env, id) {
  for (const p of ["plus", "pro"]) if ((await planId(env, p, false)) === id) return p;
  return null;
}

export async function createCheckout(env, user, plan) {
  if (!PLAN_PRICE[plan]) throw new HttpError(400, "invalid_plan");
  if (user.stripe_subscription_id && ["active", "trialing", "past_due"].includes(user.sub_status)) throw new HttpError(409, "already_subscribed");
  const s = await pp(env, "POST", "/v1/billing/subscriptions", {
    plan_id: await planId(env, plan, true), custom_id: user.id, subscriber: { email_address: user.email },
    application_context: { brand_name: "LifeHub", locale: user.lang === "ru" ? "ru-RU" : "en-US", user_action: "SUBSCRIBE_NOW", shipping_preference: "NO_SHIPPING",
      return_url: `${origin(env)}/app/?pp=sub`, cancel_url: `${origin(env)}/app/#/pricing?checkout=cancel` },
  }, { "PayPal-Request-Id": rid() });
  const url = link(s, "approve");
  if (!url) throw new HttpError(502, "billing_upstream_error");
  return url;
}
export async function createPortal(env, user) {
  if (!user.stripe_customer_id && !user.stripe_subscription_id) throw new HttpError(400, "no_billing_account");
  return env.PAYPAL_ENV === "live" ? "https://www.paypal.com/myaccount/autopay/" : "https://www.sandbox.paypal.com/myaccount/autopay/";
}
export async function changePlan(env, user, plan) {
  if (!PLAN_PRICE[plan] || !user.stripe_subscription_id) throw new HttpError(400, "invalid_plan");
  const r = await pp(env, "POST", `/v1/billing/subscriptions/${encodeURIComponent(user.stripe_subscription_id)}/revise`, {
    plan_id: await planId(env, plan, true),
    application_context: { brand_name: "LifeHub", shipping_preference: "NO_SHIPPING", return_url: `${origin(env)}/app/?pp=sub`, cancel_url: `${origin(env)}/app/#/account` },
  });
  return link(r, "approve") || null; // the buyer must approve the change at PayPal; the DB plan changes only from PayPal data
}
export async function setCancel(env, user, cancel) {
  if (!cancel) throw new HttpError(409, "resume_unsupported");
  if (!user.stripe_subscription_id) throw new HttpError(400, "no_subscription");
  await pp(env, "POST", `/v1/billing/subscriptions/${encodeURIComponent(user.stripe_subscription_id)}/cancel`, { reason: "Cancelled by the customer" });
  await syncSubscription(env, user.stripe_subscription_id);
}
export async function cancelNow(env, user) {
  if (user.stripe_subscription_id && billingEnabled(env)) {
    try { await pp(env, "POST", `/v1/billing/subscriptions/${encodeURIComponent(user.stripe_subscription_id)}/cancel`, { reason: "Account deleted" }); } catch { /* best effort */ }
  }
}
export async function listInvoices(env, user) {
  if (!user.stripe_subscription_id || !billingEnabled(env)) return [];
  try {
    const end = new Date(), start = new Date(end.getTime() - 360 * 86400000);
    const r = await pp(env, "GET", `/v1/billing/subscriptions/${encodeURIComponent(user.stripe_subscription_id)}/transactions?start_time=${start.toISOString()}&end_time=${end.toISOString()}`);
    return (r.transactions || []).slice(0, 24).map((x) => ({
      id: x.id, number: null, status: String(x.status || "").toLowerCase(), amount: Math.round(parseFloat(x.amount_with_breakdown?.gross_amount?.value || "0") * 100),
      currency: String(x.amount_with_breakdown?.gross_amount?.currency_code || "EUR").toLowerCase(), created: Math.floor(Date.parse(x.time) / 1000) || 0, url: null,
    }));
  } catch { return []; }
}

// ---- one-time credits (Orders v2) ----
export async function createCreditsCheckout(env, user) {
  const o = await pp(env, "POST", "/v2/checkout/orders", {
    intent: "CAPTURE",
    purchase_units: [{ custom_id: `credits100:${user.id}`, description: "LifeHub 100 AI credits", amount: { currency_code: CREDITS.currency, value: CREDITS.value } }],
    payment_source: { paypal: { experience_context: { brand_name: "LifeHub", user_action: "PAY_NOW", shipping_preference: "NO_SHIPPING", locale: user.lang === "ru" ? "ru-RU" : "en-US",
      return_url: `${origin(env)}/app/?pp=credits`, cancel_url: `${origin(env)}/app/#/pricing?checkout=cancel` } } },
  }, { "PayPal-Request-Id": rid() });
  const url = link(o, "payer-action", "approve");
  if (!url) throw new HttpError(502, "billing_upstream_error");
  return url;
}
async function grantOrder(env, orderId, userId, capture) {
  if (capture.status !== "COMPLETED") return false;
  if (capture.amount?.value !== CREDITS.value || capture.amount?.currency_code !== CREDITS.currency) { await logSecurity(env, "credits_amount_mismatch", { detail: `${orderId} ${capture.amount?.value} ${capture.amount?.currency_code}` }); return false; }
  const ins = await env.DB.prepare("INSERT OR IGNORE INTO credit_grants(session_id,user_id,credits,at) VALUES(?,?,?,?)").bind("pp:" + orderId, userId, CREDITS.amount, now()).run();
  if (ins.meta.changes) { await bump(env, "credits"); await env.DB.prepare("UPDATE users SET bonus_credits=bonus_credits+? WHERE id=?").bind(CREDITS.amount, userId).run(); }
  return true;
}
// Called by the browser after the buyer approves. The order is read from PayPal, never trusted from the client.
export async function captureCredits(env, user, orderId) {
  if (!/^[A-Z0-9]{10,30}$/.test(String(orderId || ""))) throw new HttpError(400, "invalid_order");
  let o = await pp(env, "GET", `/v2/checkout/orders/${orderId}`);
  const unit = o.purchase_units?.[0];
  if (unit?.custom_id !== `credits100:${user.id}`) { await logSecurity(env, "capture_wrong_user", { detail: orderId }); throw new HttpError(403, "forbidden"); }
  if (o.status === "APPROVED") o = await pp(env, "POST", `/v2/checkout/orders/${orderId}/capture`, undefined, { "PayPal-Request-Id": "cap-" + orderId });
  const cap = o.purchase_units?.[0]?.payments?.captures?.[0];
  if (!cap || !(await grantOrder(env, orderId, user.id, cap))) throw new HttpError(402, "payment_not_completed");
  return { credits: CREDITS.amount };
}

// ---- subscriptions: state always comes from PayPal's API ----
async function findUser(env, sub) {
  let u = sub.custom_id ? await env.DB.prepare("SELECT * FROM users WHERE id=?").bind(sub.custom_id).first() : null;
  if (!u) u = await env.DB.prepare("SELECT * FROM users WHERE stripe_subscription_id=?").bind(sub.id).first();
  return u;
}
export async function syncSubscription(env, subId, onlyForUserId) {
  const sub = await pp(env, "GET", `/v1/billing/subscriptions/${encodeURIComponent(subId)}`);
  const user = await findUser(env, sub);
  if (!user) { await logSecurity(env, "webhook_unknown_user", { detail: sub.id }); return null; }
  if (onlyForUserId && user.id !== onlyForUserId) { await logSecurity(env, "sync_wrong_user", { detail: sub.id }); throw new HttpError(403, "forbidden"); }
  const st = sub.status, plan = await planForId(env, sub.plan_id), payer = sub.subscriber?.payer_id || null;
  const next = sub.billing_info?.next_billing_time ? Math.floor(Date.parse(sub.billing_info.next_billing_time) / 1000) : null;
  const q = (sql, ...b) => env.DB.prepare(sql).bind(...b).run();
  if (st === "ACTIVE" && plan) {
    if (user.tier !== plan || user.sub_status !== "active") await bump(env, "sub_" + plan);
    await q("UPDATE users SET stripe_customer_id=COALESCE(?,stripe_customer_id), stripe_subscription_id=?, sub_status='active', tier=?, current_period_end=COALESCE(?,current_period_end), cancel_at_period_end=0, sub_event_at=? WHERE id=?", payer, sub.id, plan, next, now(), user.id);
  } else if (st === "SUSPENDED") {
    await q("UPDATE users SET stripe_subscription_id=?, sub_status='past_due', sub_event_at=? WHERE id=?", sub.id, now(), user.id);
  } else if (st === "CANCELLED" || st === "EXPIRED") {
    // Cancelled by the buyer or PayPal: paid time stays valid until current_period_end (see effectiveTier), then the plan drops to free.
    if (user.stripe_subscription_id === sub.id || user.stripe_subscription_id === null) {
      const end = user.current_period_end || 0;
      if (end > now() && user.sub_status === "active") await q("UPDATE users SET stripe_subscription_id=NULL, cancel_at_period_end=1, sub_event_at=? WHERE id=?", now(), user.id);
      else await q("UPDATE users SET stripe_subscription_id=NULL, sub_status='canceled', tier='free', cancel_at_period_end=0, sub_event_at=? WHERE id=?", now(), user.id);
    }
  } // APPROVAL_PENDING / APPROVED: nothing is granted yet
  return st;
}

// PayPal verifies its own signature; we send the body byte-for-byte.
export async function verifyWebhook(env, headers, raw) {
  if (!env.PAYPAL_WEBHOOK_ID) return false;
  const h = (n) => headers.get(n);
  if (!h("paypal-transmission-id") || !h("paypal-transmission-sig") || !h("paypal-cert-url") || !h("paypal-auth-algo") || !h("paypal-transmission-time")) return false;
  const body = `{"auth_algo":${JSON.stringify(h("paypal-auth-algo"))},"cert_url":${JSON.stringify(h("paypal-cert-url"))},"transmission_id":${JSON.stringify(h("paypal-transmission-id"))},"transmission_sig":${JSON.stringify(h("paypal-transmission-sig"))},"transmission_time":${JSON.stringify(h("paypal-transmission-time"))},"webhook_id":${JSON.stringify(env.PAYPAL_WEBHOOK_ID)},"webhook_event":${raw}}`;
  try { return (await pp(env, "POST", "/v1/notifications/verify-webhook-signature", body, {}, true)).verification_status === "SUCCESS"; } catch { return false; }
}
export async function handleWebhook(env, event) {
  const r = event.resource || {};
  switch (event.event_type) {
    case "BILLING.SUBSCRIPTION.ACTIVATED": case "BILLING.SUBSCRIPTION.UPDATED": case "BILLING.SUBSCRIPTION.RE-ACTIVATED":
    case "BILLING.SUBSCRIPTION.CANCELLED": case "BILLING.SUBSCRIPTION.SUSPENDED": case "BILLING.SUBSCRIPTION.EXPIRED":
      if (r.id) await syncSubscription(env, r.id);
      break;
    case "BILLING.SUBSCRIPTION.PAYMENT.FAILED":
      await logSecurity(env, "payment_failed", { detail: r.id || "" });
      if (r.id) await syncSubscription(env, r.id);
      break;
    case "PAYMENT.CAPTURE.COMPLETED": {
      const order = r.supplementary_data?.related_ids?.order_id, m = /^credits100:([0-9a-f]{32})$/.exec(r.custom_id || "");
      if (order && m) await grantOrder(env, order, m[1], r);
      break;
    }
    case "PAYMENT.CAPTURE.REFUNDED": case "PAYMENT.CAPTURE.REVERSED": case "CUSTOMER.DISPUTE.CREATED":
      await logSecurity(env, event.event_type.toLowerCase(), { detail: r.id || "" });
      break;
    default: break;
  }
}
