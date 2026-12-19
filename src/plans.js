// Single source of truth for plan limits. Enforced ONLY on the server.
export const PLANS = {
  free:  { generations: 10,  tokens: 40000,   tools: ["ideas", "script", "titles", "hashtags"], maxIdeas: 5,  maxScript: 60,  maxPlanDays: 0,  maxPosts: 20,   maxHistory: 20 },
  basic: { generations: 150, tokens: 600000,  tools: ["ideas", "script", "titles", "hashtags", "plan"], maxIdeas: 10, maxScript: 90,  maxPlanDays: 14, maxPosts: 200,  maxHistory: 200 },
  pro:   { generations: 600, tokens: 2400000, tools: ["ideas", "script", "titles", "hashtags", "plan"], maxIdeas: 15, maxScript: 180, maxPlanDays: 30, maxPosts: 2000, maxHistory: 1000 },
};
export const periodNow = () => new Date().toISOString().slice(0, 7); // YYYY-MM (UTC)
export const dayNow = () => new Date().toISOString().slice(0, 10);

// A paid plan counts only while Stripe reports the subscription as paid.
export function effectivePlan(user) {
  if (user.plan !== "free" && user.sub_status && ["active", "trialing"].includes(user.sub_status)) return user.plan;
  return "free";
}

// Atomically reserve one generation. Prevents races from bypassing the quota.
export async function reserveGeneration(env, user, plan) {
  const period = periodNow();
  const day = dayNow();
  const cfg = PLANS[plan];
  await env.DB.prepare("INSERT OR IGNORE INTO usage(user_id,period,generations,tokens) VALUES(?,?,0,0)").bind(user.id, period).run();
  const u = await env.DB.prepare(
    "UPDATE usage SET generations=generations+1 WHERE user_id=? AND period=? AND generations<? AND tokens<?"
  ).bind(user.id, period, cfg.generations, cfg.tokens).run();
  if (!u.meta.changes) return { ok: false, reason: "quota_exceeded" };
  await env.DB.prepare("INSERT OR IGNORE INTO global_usage(day,generations) VALUES(?,0)").bind(day).run();
  const cap = Number(env.GLOBAL_DAILY_GENERATION_CAP || 2000);
  const g = await env.DB.prepare("UPDATE global_usage SET generations=generations+1 WHERE day=? AND generations<?").bind(day, cap).run();
  if (!g.meta.changes) {
    await releaseGeneration(env, user.id);
    return { ok: false, reason: "service_busy" };
  }
  return { ok: true };
}
export async function releaseGeneration(env, userId) {
  await env.DB.prepare("UPDATE usage SET generations=MAX(0,generations-1) WHERE user_id=? AND period=?").bind(userId, periodNow()).run();
  await env.DB.prepare("UPDATE global_usage SET generations=MAX(0,generations-1) WHERE day=?").bind(dayNow()).run();
}
export async function addTokens(env, userId, tokens) {
  await env.DB.prepare("UPDATE usage SET tokens=tokens+? WHERE user_id=? AND period=?").bind(tokens, userId, periodNow()).run();
}
export async function getUsage(env, userId) {
  const r = await env.DB.prepare("SELECT generations,tokens FROM usage WHERE user_id=? AND period=?").bind(userId, periodNow()).first();
  return { generations: r?.generations || 0, tokens: r?.tokens || 0, period: periodNow() };
}
