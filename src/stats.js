import { json, HttpError } from "./lib.js";
const KEYS = ["visit", "signup", "sub_plus", "sub_pro", "credits"];
const day = (ms = Date.now()) => new Date(ms).toISOString().slice(0, 10);
export async function bump(env, key, n = 1) {
  if (!KEYS.includes(key)) return;
  try { await env.DB.prepare("INSERT INTO daily_stats(day,key,n) VALUES(?,?,?) ON CONFLICT(day,key) DO UPDATE SET n=n+excluded.n").bind(day(), key, n).run(); } catch (e) { console.error("stats_failed", String(e)); }
}
export async function adminStats(env, user) {
  if (!user?.is_admin) throw new HttpError(403, "forbidden");
  const since = day(Date.now() - 29 * 86400e3);
  const rows = (await env.DB.prepare("SELECT day,key,n FROM daily_stats WHERE day>=? ORDER BY day").bind(since).all()).results;
  const days = []; for (let i = 29; i >= 0; i--) days.push(day(Date.now() - i * 86400e3));
  const series = Object.fromEntries(KEYS.map((k) => [k, days.map((d) => rows.find((r) => r.day === d && r.key === k)?.n || 0)]));
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  const one = async (sql) => (await env.DB.prepare(sql).first()).c;
  const live = {
    users: await one("SELECT COUNT(*) c FROM users"),
    plus: await one("SELECT COUNT(*) c FROM users WHERE tier='plus' AND sub_status IN ('active','trialing')"),
    pro: await one("SELECT COUNT(*) c FROM users WHERE tier='pro' AND sub_status IN ('active','trialing')"),
    generations: await one("SELECT COUNT(*) c FROM generations"),
  };
  return json({ days, series, totals30: Object.fromEntries(KEYS.map((k) => [k, sum(series[k])])), live, tracking_since: rows[0]?.day || null });
}
