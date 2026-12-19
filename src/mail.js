import { now, randomToken, sha256Hex } from "./lib.js";

// Mail works only when a Cloudflare Email binding exists (needs an onboarded domain) or MAIL_MODE=outbox (tests only).
export const mailConfigured = (env) => env.MAIL_MODE === "outbox" || !!(env.EMAIL && env.MAIL_FROM);

export async function sendMail(env, to, subject, body) {
  if (env.MAIL_MODE === "outbox") {
    await env.DB.prepare("INSERT INTO outbox(at,to_email,subject,body) VALUES(?,?,?,?)").bind(now(), to, subject, body).run();
    return true;
  }
  if (!env.EMAIL || !env.MAIL_FROM) return false;
  try { await env.EMAIL.send({ to, from: { email: env.MAIL_FROM, name: "LifeHub" }, subject, text: body }); return true; }
  catch (e) { console.error("mail_send_failed", e?.code || "unknown"); return false; }
}
export async function createEmailToken(env, userId, kind, ttlSec) {
  const token = randomToken();
  await env.DB.prepare("DELETE FROM email_tokens WHERE user_id=? AND kind=?").bind(userId, kind).run();
  await env.DB.prepare("INSERT INTO email_tokens(token_hash,user_id,kind,expires_at) VALUES(?,?,?,?)").bind(await sha256Hex(token), userId, kind, now() + ttlSec).run();
  return token;
}
// Single-use: the UPDATE is the atomic gate.
export async function consumeEmailToken(env, token, kind) {
  if (typeof token !== "string" || token.length > 100) return null;
  const h = await sha256Hex(token);
  const u = await env.DB.prepare("UPDATE email_tokens SET used_at=? WHERE token_hash=? AND kind=? AND used_at IS NULL AND expires_at>?").bind(now(), h, kind, now()).run();
  if (!u.meta.changes) return null;
  const r = await env.DB.prepare("SELECT user_id FROM email_tokens WHERE token_hash=?").bind(h).first();
  return r?.user_id || null;
}
export const mailTexts = (lang, kind, link) => {
  const ru = lang === "ru";
  if (kind === "verify") return { subject: ru ? "Подтвердите email — LifeHub" : "Confirm your email — LifeHub", body: (ru ? "Подтвердите email по ссылке (действует 24 часа):\n" : "Confirm your email with this link (valid 24 hours):\n") + link + (ru ? "\n\nЕсли это были не вы, просто проигнорируйте письмо." : "\n\nIf this wasn't you, ignore this email.") };
  return { subject: ru ? "Сброс пароля — LifeHub" : "Reset your password — LifeHub", body: (ru ? "Сбросить пароль можно по ссылке (действует 1 час):\n" : "Reset your password with this link (valid 1 hour):\n") + link + (ru ? "\n\nЕсли это были не вы, проигнорируйте письмо — пароль не изменится." : "\n\nIf this wasn't you, ignore this email — your password stays the same.") };
};
// Verified email is enforced only when mail can actually be delivered AND the owner switched it on.
export const requireVerified = (env) => mailConfigured(env) && env.REQUIRE_VERIFIED_EMAIL === "1";
