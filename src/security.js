import { now, randomId } from "./lib.js";

// Fixed-window rate limiter backed by D1. Returns {ok, count}.
export async function rateLimit(env, key, limit, windowSec) {
  const t = now();
  const window = Math.floor(t / windowSec) * windowSec;
  const row = await env.DB.prepare(
    "INSERT INTO rate_limits(key,window,count) VALUES(?,?,1) ON CONFLICT(key,window) DO UPDATE SET count=count+1 RETURNING count"
  ).bind(key, window).first();
  if (Math.random() < 0.01) {
    await env.DB.prepare("DELETE FROM rate_limits WHERE window < ?").bind(t - 172800).run();
    await env.DB.prepare("DELETE FROM security_log WHERE at < ?").bind(t - 90 * 86400).run();
    await env.DB.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(t).run();
    await env.DB.prepare("DELETE FROM stripe_events WHERE processed_at < ?").bind(t - 90 * 86400).run();
  }
  return { ok: row.count <= limit, count: row.count, retryAfter: window + windowSec - t };
}

export async function logSecurity(env, kind, { ip, userId, detail } = {}) {
  try {
    await env.DB.prepare("INSERT INTO security_log(at,kind,ip,user_id,detail) VALUES(?,?,?,?,?)")
      .bind(now(), kind, ip || null, userId || null, detail ? String(detail).slice(0, 500) : null).run();
  } catch { /* logging must never break a request */ }
}

// CSRF defence for cookie-authenticated, state-changing requests:
// require JSON content type (not sendable by plain HTML forms) AND same-origin Origin header.
export function sameOrigin(request, url) {
  const origin = request.headers.get("Origin");
  return !!origin && origin === url.origin;
}

export async function verifyTurnstile(env, token, ip) {
  if (!env.TURNSTILE_SECRET) return true; // not configured: documented as requiring owner action
  if (!token || typeof token !== "string") return false;
  const body = new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token, remoteip: ip });
  try {
    const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body });
    const j = await r.json();
    return j.success === true;
  } catch { return false; }
}
export { randomId };
