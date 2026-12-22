import { buildPushPayload } from "@block65/webcrypto-web-push";
import { json, err, readJson, HttpError, now } from "./lib.js";
import { rateLimit } from "./security.js";

const HR = 3600;
export const intervalFor = (leftSec) => (leftSec < 8 * HR ? HR : 2 * HR);
const vapid = (env) => ({ subject: env.VAPID_SUBJECT || "mailto:daysayprod@gmail.com", publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY });
export const pushConfigured = (env) => !!(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY);

export async function pushRoutes(c) {
  const { env, path, method, request, user } = c;
  if (!path.startsWith("/api/push/")) return null;
  if (path === "/api/push/key" && method === "GET") return json({ key: pushConfigured(env) ? env.VAPID_PUBLIC_KEY : null });
  if (!pushConfigured(env)) throw new HttpError(503, "push_unavailable");
  if (path === "/api/push/subscribe" && method === "POST") {
    if (!(await rateLimit(env, `push:${user.id}`, 20, 3600)).ok) return err(429, "rate_limited");
    const b = await readJson(request, 4000);
    const ep = String(b.endpoint || ""), p = String(b.keys?.p256dh || ""), a = String(b.keys?.auth || "");
    if (!/^https:\/\/[^\s]{10,900}$/.test(ep) || !/^[\w-]{40,120}$/.test(p) || !/^[\w-]{10,40}$/.test(a)) throw new HttpError(400, "invalid_field");
    const n = await env.DB.prepare("SELECT COUNT(*) c FROM push_subs WHERE user_id=? AND endpoint<>?").bind(user.id, ep).first();
    if (n.c >= 5) await env.DB.prepare("DELETE FROM push_subs WHERE endpoint IN (SELECT endpoint FROM push_subs WHERE user_id=? ORDER BY created_at LIMIT 1)").bind(user.id).run();
    await env.DB.prepare("INSERT INTO push_subs(endpoint,user_id,p256dh,auth,created_at) VALUES(?,?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id,p256dh=excluded.p256dh,auth=excluded.auth").bind(ep, user.id, p, a, now()).run();
    return json({ ok: true });
  }
  if (path === "/api/push/unsubscribe" && method === "POST") {
    const b = await readJson(request, 2000);
    await env.DB.prepare("DELETE FROM push_subs WHERE endpoint=? AND user_id=?").bind(String(b.endpoint || ""), user.id).run();
    return json({ ok: true });
  }
  return null;
}

async function send(env, sub, payload) {
  const body = await buildPushPayload({ data: JSON.stringify(payload), options: { ttl: 3600 } }, { endpoint: sub.endpoint, expirationTime: null, keys: { p256dh: sub.p256dh, auth: sub.auth } }, vapid(env));
  const r = await fetch(sub.endpoint, body);
  if (r.status === 404 || r.status === 410) await env.DB.prepare("DELETE FROM push_subs WHERE endpoint=?").bind(sub.endpoint).run();
  return r.status;
}

// Cron (every 5 min): remind about unfinished items with a deadline. Interval 2 h, hourly when < 8 h remain.
export async function runReminders(env, nowMs = Date.now()) {
  if (!pushConfigured(env)) return { sent: 0 };
  const rows = (await env.DB.prepare(
    `SELECT i.id,i.title,i.kind,i.user_id, CAST(json_extract(i.data,'$.at') AS INTEGER) at, s.sent_at
     FROM items i LEFT JOIN push_sent s ON s.item_id=i.id
     WHERE i.done=0 AND i.kind IN ('todo','goal','event') AND json_extract(i.data,'$.at') IS NOT NULL
       AND CAST(json_extract(i.data,'$.at') AS INTEGER) BETWEEN ? AND ?
       AND i.user_id IN (SELECT user_id FROM push_subs) LIMIT 500`).bind(nowMs - 24 * 3600e3, nowMs + 14 * 86400e3).all()).results;
  let sent = 0;
  for (const it of rows) {
    const left = Math.round((it.at - nowMs) / 1000);
    if (it.sent_at && nowMs / 1000 - it.sent_at < intervalFor(Math.max(left, 0)) - 150) continue;
    const subs = (await env.DB.prepare("SELECT endpoint,p256dh,auth FROM push_subs WHERE user_id=?").bind(it.user_id).all()).results;
    let ok = false;
    for (const s of subs) { try { const st = await send(env, s, { title: it.title, left, kind: it.kind }); if (st < 300) ok = true; } catch {} }
    if (ok) { sent++; await env.DB.prepare("INSERT INTO push_sent(item_id,sent_at) VALUES(?,?) ON CONFLICT(item_id) DO UPDATE SET sent_at=excluded.sent_at").bind(it.id, Math.floor(nowMs / 1000)).run(); }
  }
  await env.DB.prepare("DELETE FROM push_sent WHERE item_id NOT IN (SELECT id FROM items)").run();
  return { sent };
}
