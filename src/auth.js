import { enc, now, randomId, randomToken, sha256Hex, timingSafeEqual, HttpError } from "./lib.js";

const ITER = 100000; // Workers WebCrypto PBKDF2 maximum
const SESSION_DAYS = 30;
export const COOKIE = "__Host-lh_session";

const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export async function hashPassword(password, saltB64) {
  const salt = saltB64 ? unb64(saltB64) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: ITER, hash: "SHA-256" }, key, 256);
  return { hash: b64(bits), salt: b64(salt) };
}

export function validateEmail(email) {
  if (typeof email !== "string") throw new HttpError(400, "invalid_email");
  const e = email.trim().toLowerCase();
  if (e.length > 254 || !/^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/.test(e)) throw new HttpError(400, "invalid_email");
  return e;
}
export function validatePassword(pw) {
  if (typeof pw !== "string" || pw.length < 10 || pw.length > 128) throw new HttpError(400, "weak_password");
  if (/^(.)\1+$/.test(pw)) throw new HttpError(400, "weak_password");
  return pw;
}

export async function createSession(env, userId) {
  const token = randomToken();
  const t = now();
  await env.DB.prepare("INSERT INTO sessions(token_hash,user_id,expires_at,created_at) VALUES(?,?,?,?)")
    .bind(await sha256Hex(token), userId, t + SESSION_DAYS * 86400, t).run();
  return token;
}
export const sessionCookie = (token) =>
  `${COOKIE}=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${SESSION_DAYS * 86400}`;
export const clearCookie = () => `${COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`;

export function readCookie(request, name) {
  const h = request.headers.get("Cookie") || "";
  for (const part of h.split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

export async function getUser(env, request) {
  const token = readCookie(request, COOKIE);
  if (!token || token.length > 100) return null;
  const th = await sha256Hex(token);
  const row = await env.DB.prepare(
    "SELECT u.*, s.expires_at AS s_exp FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=?"
  ).bind(th).first();
  if (!row) return null;
  if (row.s_exp < now()) {
    await env.DB.prepare("DELETE FROM sessions WHERE token_hash=?").bind(th).run();
    return null;
  }
  row._token_hash = th;
  return row;
}

export async function register(env, email, password, lang) {
  const { hash, salt } = await hashPassword(password);
  const id = randomId();
  try {
    await env.DB.prepare("INSERT INTO users(id,email,pw_hash,pw_salt,lang,created_at) VALUES(?,?,?,?,?,?)")
      .bind(id, email, hash, salt, lang === "ru" ? "ru" : "en", now()).run();
  } catch (e) {
    if (String(e).includes("UNIQUE")) throw new HttpError(409, "email_taken");
    throw e;
  }
  return id;
}

// Always performs one PBKDF2 so timing does not reveal whether the account exists.
export async function checkLogin(env, email, password) {
  const user = await env.DB.prepare("SELECT * FROM users WHERE email=?").bind(email).first();
  const { hash } = await hashPassword(password, user ? user.pw_salt : "AAAAAAAAAAAAAAAAAAAAAA==");
  if (!user || !timingSafeEqual(hash, user.pw_hash)) return null;
  return user;
}

export const publicUser = (u) => ({
  id: u.id, email: u.email, lang: u.lang, tier: u.tier, username: u.username, bio: u.bio,
  interests: u.interests, email_verified: !!u.email_verified, points: u.points, is_admin: !!u.is_admin,
  bonus_credits: u.bonus_credits, sub_status: u.sub_status,
  current_period_end: u.current_period_end, cancel_at_period_end: !!u.cancel_at_period_end,
  has_billing: !!u.stripe_customer_id,
});
