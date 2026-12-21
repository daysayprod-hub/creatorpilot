// Single source of truth for LifeHub tiers. Enforced ONLY on the server.
// users.tier (free|plus|pro) is the LifeHub column; legacy users.plan is no longer read.
export const TIERS = {
  free: { credits: 15,   tokens: 60000,   maxInput: 1500,  maxItems: 100,   maxDocs: 5,    maxHistory: 30,   ads: true },
  plus: { credits: 300,  tokens: 1200000, maxInput: 6000,  maxItems: 1000,  maxDocs: 100,  maxHistory: 300,  ads: false },
  pro:  { credits: 1200, tokens: 4800000, maxInput: 12000, maxItems: 5000,  maxDocs: 1000, maxHistory: 1000, ads: false },
};
export const TIER_ORDER = ["free", "plus", "pro"];
export const tierAtLeast = (have, need) => TIER_ORDER.indexOf(have) >= TIER_ORDER.indexOf(need);
export const periodNow = () => new Date().toISOString().slice(0, 7);
export const dayNow = () => new Date().toISOString().slice(0, 10);

// A paid tier counts only while Stripe reports the subscription as paid.
export function effectiveTier(user) {
  if (user.tier !== "free" && user.sub_status && ["active", "trialing"].includes(user.sub_status)) {
    // A cancelled-at-period-end plan stays valid only until the paid period is over (providers that send no "ended" event).
    if (user.cancel_at_period_end && user.current_period_end && user.current_period_end < Math.floor(Date.now() / 1000)) return "free";
    return user.tier;
  }
  return "free";
}

// Atomically reserve `cost` credits: monthly allowance first, then purchased bonus credits.
// Returns {ok, source} so a failed generation can be refunded to the same pool.
export async function reserveCredits(env, user, tier, cost) {
  const period = periodNow(), day = dayNow(), cfg = TIERS[tier];
  await env.DB.prepare("INSERT OR IGNORE INTO usage(user_id,period,generations,tokens) VALUES(?,?,0,0)").bind(user.id, period).run();
  let source = null;
  const m = await env.DB.prepare("UPDATE usage SET generations=generations+? WHERE user_id=? AND period=? AND generations+?<=? AND tokens<?")
    .bind(cost, user.id, period, cost, cfg.credits, cfg.tokens).run();
  if (m.meta.changes) source = "monthly";
  else {
    const b = await env.DB.prepare("UPDATE users SET bonus_credits=bonus_credits-? WHERE id=? AND bonus_credits>=?").bind(cost, user.id, cost).run();
    if (b.meta.changes) source = "bonus";
  }
  if (!source) return { ok: false, reason: "quota_exceeded" };
  await env.DB.prepare("INSERT OR IGNORE INTO global_usage(day,generations) VALUES(?,0)").bind(day).run();
  const cap = Number(env.GLOBAL_DAILY_GENERATION_CAP || 2000);
  const g = await env.DB.prepare("UPDATE global_usage SET generations=generations+1 WHERE day=? AND generations<?").bind(day, cap).run();
  if (!g.meta.changes) { await releaseCredits(env, user.id, { source, cost, global: false }); return { ok: false, reason: "service_busy" }; }
  return { ok: true, source, cost, global: true };
}
export async function releaseCredits(env, userId, r) {
  if (r.source === "monthly") await env.DB.prepare("UPDATE usage SET generations=MAX(0,generations-?) WHERE user_id=? AND period=?").bind(r.cost, userId, periodNow()).run();
  else await env.DB.prepare("UPDATE users SET bonus_credits=bonus_credits+? WHERE id=?").bind(r.cost, userId).run();
  if (r.global !== false) await env.DB.prepare("UPDATE global_usage SET generations=MAX(0,generations-1) WHERE day=?").bind(dayNow()).run();
}
export async function addTokens(env, userId, tokens) {
  await env.DB.prepare("UPDATE usage SET tokens=tokens+? WHERE user_id=? AND period=?").bind(tokens, userId, periodNow()).run();
}
export async function getUsage(env, userId) {
  const r = await env.DB.prepare("SELECT generations,tokens FROM usage WHERE user_id=? AND period=?").bind(userId, periodNow()).first();
  const u = await env.DB.prepare("SELECT bonus_credits FROM users WHERE id=?").bind(userId).first();
  return { credits_used: r?.generations || 0, tokens: r?.tokens || 0, bonus_credits: u?.bonus_credits || 0, period: periodNow() };
}
