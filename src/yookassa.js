import { bump } from "./stats.js";
// YooKassa (RUB, Russian cards). Prepaid access (no auto-renewal) + one-off credit packs.
// Payment truth always comes from GET /v3/payments/{id} with our own credentials; the webhook body and the browser are never trusted.
// Pending payments live in rates_cache (key yk_pay:<paymentId>) so unknown ids are dropped without any outbound call.
import { now, HttpError } from "./lib.js";
import { logSecurity } from "./security.js";

const base = (env) => env.YOOKASSA_API_BASE || "https://api.yookassa.ru";
export const enabled = (env) => !!(env.YOOKASSA_SHOP_ID && env.YOOKASSA_SECRET_KEY);
export const prices = (env) => ({ plus: Number(env.YK_PRICE_PLUS) || 490, pro: Number(env.YK_PRICE_PRO) || 1490, credits: Number(env.YK_PRICE_CREDITS) || 290 });
export const MONTHS = { 1: 1, 3: 3, 12: 10 }; // access months -> number of months paid (12 months = 10 paid)
export const publicConfig = (env) => (enabled(env) ? { prices: prices(env), months: Object.keys(MONTHS).map(Number), paid: MONTHS } : null);
const amountFor = (env, kind, plan, months) => (kind === "credits" ? prices(env).credits : prices(env)[plan] * MONTHS[months]);
const money = (n) => n.toFixed(2);

async function yk(env, method, path, body, idem) {
  if (!enabled(env)) throw new HttpError(503, "billing_not_configured");
  const r = await fetch(base(env) + path, {
    method, signal: AbortSignal.timeout(20000),
    headers: { Authorization: "Basic " + btoa(`${env.YOOKASSA_SHOP_ID}:${env.YOOKASSA_SECRET_KEY}`), "Content-Type": "application/json", ...(idem ? { "Idempotence-Key": idem } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text(); let j = {}; try { j = text ? JSON.parse(text) : {}; } catch { /* non-JSON */ }
  if (!r.ok) { console.error("yookassa error", method, path, r.status, text.slice(0, 300)); throw new HttpError(502, "billing_upstream_error"); }
  return j;
}
const cget = async (env, k) => (await env.DB.prepare("SELECT json FROM rates_cache WHERE base=?").bind(k).first())?.json || null;
const cput = (env, k, v) => env.DB.prepare("INSERT OR REPLACE INTO rates_cache(base,json,fetched_at) VALUES(?,?,?)").bind(k, v, now()).run();

export async function createPayment(env, user, o) {
  const kind = o.kind === "credits" ? "credits" : "plan", plan = o.plan, months = Number(o.months);
  if (kind === "plan") {
    if (!["plus", "pro"].includes(plan) || !MONTHS[months]) throw new HttpError(400, "invalid_plan");
    if (user.stripe_subscription_id && ["active", "trialing", "past_due"].includes(user.sub_status)) throw new HttpError(409, "already_subscribed");
  }
  const value = amountFor(env, kind, plan, months);
  const p = await yk(env, "POST", "/v3/payments", {
    amount: { value: money(value), currency: "RUB" }, capture: true,
    confirmation: { type: "redirect", return_url: `${env.APP_ORIGIN}/app/?yk=1` },
    description: kind === "credits" ? "LifeHub: 100 AI credits" : `LifeHub ${plan.toUpperCase()}: ${months} mo`,
    metadata: { user_id: user.id, kind, plan: plan || "", months: String(months || "") },
  }, crypto.randomUUID());
  const url = p.confirmation?.confirmation_url;
  if (!p.id || !url) throw new HttpError(502, "billing_upstream_error");
  await cput(env, "yk_pay:" + p.id, JSON.stringify({ u: user.id, k: kind, p: plan || "", m: months || 0 }));
  await cput(env, "yk_last:" + user.id, p.id);
  return url;
}

// Returns "granted" | "already" | "pending" | "unknown". onlyUserId: the caller may only settle their own payment.
export async function settle(env, paymentId, onlyUserId) {
  if (!/^[0-9a-f-]{36}$/.test(String(paymentId || ""))) return "unknown";
  const raw = await cget(env, "yk_pay:" + paymentId); if (!raw) return "unknown";
  const meta = JSON.parse(raw);
  if (onlyUserId && meta.u !== onlyUserId) { await logSecurity(env, "yk_wrong_user", { detail: paymentId }); throw new HttpError(403, "forbidden"); }
  const p = await yk(env, "GET", `/v3/payments/${paymentId}`);
  if (p.status !== "succeeded" || p.paid !== true) return "pending";
  const expected = amountFor(env, meta.k, meta.p, meta.m);
  if (p.amount?.currency !== "RUB" || Math.abs(parseFloat(p.amount?.value) - expected) > 0.001 || p.metadata?.user_id !== meta.u) {
    await logSecurity(env, "yk_amount_mismatch", { detail: `${paymentId} ${p.amount?.value} ${p.amount?.currency}` }); return "pending";
  }
  const ins = await env.DB.prepare("INSERT OR IGNORE INTO credit_grants(session_id,user_id,credits,at) VALUES(?,?,?,?)").bind("yk:" + paymentId, meta.u, meta.k === "credits" ? 100 : 0, now()).run();
  if (!ins.meta.changes) return "already";
  if (meta.k === "credits") { await bump(env, "credits"); await env.DB.prepare("UPDATE users SET bonus_credits=bonus_credits+100 WHERE id=?").bind(meta.u).run(); return "granted"; }
  await bump(env, "sub_" + meta.p);
  const u = await env.DB.prepare("SELECT tier, sub_status, current_period_end FROM users WHERE id=?").bind(meta.u).first(); if (!u) return "unknown";
  const t = now(), start = u.tier === meta.p && u.sub_status === "active" && u.current_period_end > t ? u.current_period_end : t;
  // Prepaid: cancel_at_period_end=1 makes effectiveTier() drop to free when the paid time is over.
  await env.DB.prepare("UPDATE users SET tier=?, sub_status='active', current_period_end=?, cancel_at_period_end=1, sub_event_at=? WHERE id=?").bind(meta.p, start + meta.m * 30 * 86400, t, meta.u).run();
  return "granted";
}
export async function settleLast(env, user) {
  const id = await cget(env, "yk_last:" + user.id); return id ? settle(env, id, user.id) : "unknown";
}
