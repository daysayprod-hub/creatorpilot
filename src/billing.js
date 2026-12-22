import { bump } from "./stats.js";
import { enc, now, timingSafeEqual, HttpError } from "./lib.js";
import { logSecurity } from "./security.js";

export const billingEnabled = (env) => !!(env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET && env.STRIPE_PRICE_PLUS && env.STRIPE_PRICE_PRO);
const priceFor = (env, plan) => (plan === "plus" ? env.STRIPE_PRICE_PLUS : plan === "pro" ? env.STRIPE_PRICE_PRO : null);
const planForPrice = (env, id) => (id === env.STRIPE_PRICE_PLUS ? "plus" : id === env.STRIPE_PRICE_PRO ? "pro" : null);

function form(obj) {
  const p = new URLSearchParams();
  const walk = (prefix, v) => {
    if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(`${prefix}[${k}]`, x);
    else if (v !== undefined && v !== null) p.append(prefix, String(v));
  };
  for (const [k, v] of Object.entries(obj)) walk(k, v);
  return p;
}
async function stripe(env, method, path, body) {
  if (!billingEnabled(env)) throw new HttpError(503, "billing_not_configured");
  const r = await fetch((env.STRIPE_API_BASE || "https://api.stripe.com") + "/v1" + path, {
    method,
    headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: body ? form(body) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  const j = await r.json();
  if (!r.ok) throw new HttpError(502, "billing_upstream_error");
  return j;
}

export async function createCheckout(env, user, plan) {
  const price = priceFor(env, plan);
  if (!price) throw new HttpError(400, "invalid_plan");
  if (user.stripe_subscription_id && ["active", "trialing", "past_due"].includes(user.sub_status)) throw new HttpError(409, "already_subscribed");
  const body = {
    mode: "subscription",
    "line_items": { 0: { price, quantity: 1 } },
    client_reference_id: user.id,
    success_url: `${env.APP_ORIGIN}/app/#/account?checkout=success`,
    cancel_url: `${env.APP_ORIGIN}/app/#/pricing?checkout=cancel`,
    allow_promotion_codes: "false",
    billing_address_collection: "required",
    metadata: { user_id: user.id },
    subscription_data: { metadata: { user_id: user.id } },
    locale: user.lang === "ru" ? "auto" : "en",
  };
  if (env.STRIPE_AUTOMATIC_TAX === "1") body.automatic_tax = { enabled: "true" };
  if (user.stripe_customer_id) body.customer = user.stripe_customer_id; else body.customer_email = user.email;
  const s = await stripe(env, "POST", "/checkout/sessions", body);
  return s.url;
}
export async function createPortal(env, user) {
  if (!user.stripe_customer_id) throw new HttpError(400, "no_billing_account");
  const s = await stripe(env, "POST", "/billing_portal/sessions", { customer: user.stripe_customer_id, return_url: `${env.APP_ORIGIN}/app/#/account` });
  return s.url;
}
export async function changePlan(env, user, plan) {
  const price = priceFor(env, plan);
  if (!price || !user.stripe_subscription_id) throw new HttpError(400, "invalid_plan");
  const sub = await stripe(env, "GET", `/subscriptions/${encodeURIComponent(user.stripe_subscription_id)}`);
  const item = sub.items?.data?.[0];
  if (!item) throw new HttpError(502, "billing_upstream_error");
  await stripe(env, "POST", `/subscriptions/${encodeURIComponent(user.stripe_subscription_id)}`, {
    items: { 0: { id: item.id, price } }, proration_behavior: "create_prorations", cancel_at_period_end: "false",
  });
  // The DB plan is NOT changed here; only the verified webhook updates it.
}
export async function setCancel(env, user, cancel) {
  if (!user.stripe_subscription_id) throw new HttpError(400, "no_subscription");
  await stripe(env, "POST", `/subscriptions/${encodeURIComponent(user.stripe_subscription_id)}`, { cancel_at_period_end: cancel ? "true" : "false" });
}
export async function cancelNow(env, user) {
  if (user.stripe_subscription_id && billingEnabled(env)) {
    try { await stripe(env, "DELETE", `/subscriptions/${encodeURIComponent(user.stripe_subscription_id)}`); } catch { /* best effort on account deletion */ }
  }
}

// Stripe-Signature: t=timestamp,v1=hex(HMAC_SHA256(secret, `${t}.${rawBody}`))
export async function verifyWebhook(secret, rawBody, header, tolerance = 300) {
  if (!secret || !header) return false;
  const parts = Object.fromEntries(header.split(",").map((p) => { const i = p.indexOf("="); return [p.slice(0, i), p.slice(i + 1)]; }));
  const sigs = header.split(",").filter((p) => p.startsWith("v1=")).map((p) => p.slice(3));
  const t = Number(parts.t);
  if (!t || !sigs.length || Math.abs(now() - t) > tolerance) return false;
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, enc.encode(`${t}.${rawBody}`));
  const hex = [...new Uint8Array(mac)].map((x) => x.toString(16).padStart(2, "0")).join("");
  return sigs.some((s) => timingSafeEqual(s, hex));
}

export const CREDIT_PACKS = { 100: 100 }; // price id -> credits is resolved via env; amount allowlist below
export async function createCreditsCheckout(env, user) {
  if (!env.STRIPE_PRICE_CREDITS_100) throw new HttpError(503, "billing_not_configured");
  const s = await stripe(env, "POST", "/checkout/sessions", {
    mode: "payment",
    line_items: { 0: { price: env.STRIPE_PRICE_CREDITS_100, quantity: 1 } },
    client_reference_id: user.id,
    success_url: `${env.APP_ORIGIN}/app/#/account?checkout=credits`,
    cancel_url: `${env.APP_ORIGIN}/app/#/pricing?checkout=cancel`,
    billing_address_collection: "required",
    invoice_creation: { enabled: "true" },
    metadata: { user_id: user.id, kind: "credits_100" },
    ...(user.stripe_customer_id ? { customer: user.stripe_customer_id } : { customer_email: user.email }),
  });
  return s.url;
}
export async function listInvoices(env, user) {
  if (!user.stripe_customer_id || !billingEnabled(env)) return [];
  const r = await stripe(env, "GET", `/invoices?customer=${encodeURIComponent(user.stripe_customer_id)}&limit=24`);
  return (r.data || []).map((i) => ({
    id: i.id, number: i.number, status: i.status, amount: i.amount_paid ?? i.total, currency: i.currency,
    created: i.created, url: i.hosted_invoice_url || null,
  }));
}
async function grantCredits(env, o) {
  // Only a verified webhook with payment_status=paid grants credits; idempotent per Checkout Session.
  if (o.mode !== "payment" || o.payment_status !== "paid" || o.metadata?.kind !== "credits_100" || !o.client_reference_id) return;
  if (o.amount_total !== 299 || o.currency !== "eur") { await logSecurity(env, "credits_amount_mismatch", { detail: `${o.id} ${o.amount_total} ${o.currency}` }); return; }
  const ins = await env.DB.prepare("INSERT OR IGNORE INTO credit_grants(session_id,user_id,credits,at) VALUES(?,?,?,?)").bind(o.id, o.client_reference_id, 100, now()).run();
  if (!ins.meta.changes) return;
  await bump(env, "credits");
  await env.DB.prepare("UPDATE users SET bonus_credits=bonus_credits+100 WHERE id=?").bind(o.client_reference_id).run();
}

async function findUser(env, customerId, userId) {
  let u = customerId ? await env.DB.prepare("SELECT * FROM users WHERE stripe_customer_id=?").bind(customerId).first() : null;
  if (!u && userId) u = await env.DB.prepare("SELECT * FROM users WHERE id=?").bind(userId).first();
  return u;
}

async function applySubscription(env, sub, eventCreated) {
  const user = await findUser(env, sub.customer, sub.metadata?.user_id);
  if (!user) { await logSecurity(env, "webhook_unknown_user", { detail: sub.id }); return; }
  if (eventCreated < user.sub_event_at) return; // stale/out-of-order event
  const priceId = sub.items?.data?.[0]?.price?.id;
  const plan = planForPrice(env, priceId) || "free";
  const paid = ["active", "trialing"].includes(sub.status);
  if (paid && (user.tier !== plan || !["active", "trialing"].includes(user.sub_status))) await bump(env, "sub_" + plan);
  const ended = ["canceled", "unpaid", "incomplete_expired"].includes(sub.status);
  await env.DB.prepare(
    "UPDATE users SET stripe_customer_id=COALESCE(stripe_customer_id,?), stripe_subscription_id=?, sub_status=?, tier=?, current_period_end=?, cancel_at_period_end=?, sub_event_at=? WHERE id=?"
  ).bind(sub.customer, ended ? null : sub.id, sub.status, paid ? plan : "free",
    sub.items?.data?.[0]?.current_period_end ?? sub.current_period_end ?? null, sub.cancel_at_period_end ? 1 : 0, eventCreated, user.id).run();
}

export async function handleWebhook(env, event) {
  const o = event.data?.object || {};
  switch (event.type) {
    case "checkout.session.completed": {
      if (o.customer && o.client_reference_id) {
        await env.DB.prepare("UPDATE users SET stripe_customer_id=? WHERE id=? AND stripe_customer_id IS NULL").bind(o.customer, o.client_reference_id).run();
      }
      await grantCredits(env, o);
      break; // entitlement is granted by the subscription event, never by the redirect or this event alone
    }
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
      await applySubscription(env, event.type.endsWith("deleted") ? { ...o, status: "canceled" } : o, event.created);
      break;
    case "checkout.session.async_payment_succeeded":
      await grantCredits(env, { ...o, payment_status: "paid" });
      break;
    case "invoice.payment_failed":
      await logSecurity(env, "payment_failed", { detail: `${o.customer} ${o.id}` });
      break;
    case "charge.refunded":
    case "charge.dispute.created":
      await logSecurity(env, event.type, { detail: `${o.customer} ${o.id}` });
      break;
    default: break;
  }
}
