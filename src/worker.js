import { json, err, readJson, str, oneOf, clientIp, randomId, now, HttpError } from "./lib.js";
import { rateLimit, logSecurity, sameOrigin, verifyTurnstile } from "./security.js";
import { getUser, register, checkLogin, createSession, sessionCookie, clearCookie, validateEmail, validatePassword, hashPassword, publicUser } from "./auth.js";
import { TIERS, effectiveTier, tierAtLeast, reserveCredits, releaseCredits, addTokens, getUsage } from "./plans.js";
import { TOOLS, buildTask, shapeOutput, callAI, aiConfigured } from "./ai.js";
import { billingEnabled, createCheckout, createCreditsCheckout, listInvoices, createPortal, changePlan, setCancel, cancelNow, providerName } from "./pay.js";
import { verifyWebhook, handleWebhook } from "./billing.js";
import * as PP from "./paypal.js";
import * as YK from "./yookassa.js";
import { mailConfigured, requireVerified, sendMail, createEmailToken, consumeEmailToken, mailTexts } from "./mail.js";
import { bump, adminStats } from "./stats.js";
import { pushRoutes, runReminders } from "./push.js";
import { itemsRoutes } from "./routes/items.js";
import { gamesRoutes } from "./routes/games.js";
import { communityRoutes, USERNAME_RE } from "./routes/community.js";
import { ACHIEVEMENTS } from "./content.js";

const CURRENCIES = ["EUR", "USD", "GBP", "RUB", "CHF", "PLN", "CZK", "TRY", "UAH", "KZT", "CNY", "JPY", "INR", "CAD", "AUD"];

export default {
  async scheduled(event, env, ctx) { ctx.waitUntil(runReminders(env)); },
  async fetch(request, env) {
    const url = new URL(request.url);
    try { return await route(request, env, url); }
    catch (e) {
      if (e instanceof HttpError) return err(e.status, e.code);
      console.error("unhandled", e?.stack || e);
      return err(500, "server_error");
    }
  },
};

function affiliateLinks(env) {
  try {
    const a = JSON.parse(env.AFFILIATE_LINKS || "[]");
    return a.filter((x) => x && typeof x.title === "string" && /^https:\/\//.test(x.url)).slice(0, 8).map((x) => ({ title: x.title.slice(0, 80), url: x.url, desc: String(x.desc || "").slice(0, 160) }));
  } catch { return []; }
}
async function sendVerification(env, user, lang) {
  const token = await createEmailToken(env, user.id, "verify", 86400);
  const t = mailTexts(lang, "verify", `${env.APP_ORIGIN}/app/#/verify/${token}`);
  return sendMail(env, user.email, t.subject, t.body);
}

async function route(request, env, url) {
  const path = url.pathname, method = request.method;
  if (!path.startsWith("/api/")) return env.ASSETS.fetch(request);
  const ip = clientIp(request);

  if (path === "/api/paypal/webhook") {
    if (method !== "POST") throw new HttpError(405, "method_not_allowed");
    if (env.PAYMENT_PROVIDER !== "paypal") throw new HttpError(404, "not_found");
    const raw = await request.text();
    if (raw.length > 1_000_000) throw new HttpError(413, "payload_too_large");
    if (!(await PP.verifyWebhook(env, request.headers, raw))) { await logSecurity(env, "webhook_bad_signature", { ip }); throw new HttpError(400, "bad_signature"); }
    let event;
    try { event = JSON.parse(raw); } catch { throw new HttpError(400, "invalid_json"); }
    if (!event?.id || !event?.event_type) throw new HttpError(400, "invalid_event");
    const ins = await env.DB.prepare("INSERT OR IGNORE INTO stripe_events(event_id,type,processed_at) VALUES(?,?,?)").bind(event.id, event.event_type, now()).run();
    if (!ins.meta.changes) return json({ received: true, duplicate: true });
    try { await PP.handleWebhook(env, event); }
    catch (e) { await env.DB.prepare("DELETE FROM stripe_events WHERE event_id=?").bind(event.id).run(); console.error("paypal webhook failed", e?.stack || e); throw new HttpError(500, "webhook_failed"); }
    return json({ received: true });
  }

  if (path === "/api/yookassa/webhook") {
    if (method !== "POST") throw new HttpError(405, "method_not_allowed");
    if (!YK.enabled(env)) throw new HttpError(404, "not_found");
    if (!(await rateLimit(env, `ykwh:${ip}`, 120, 60)).ok) return err(429, "rate_limited");
    const raw = await request.text(); if (raw.length > 100_000) throw new HttpError(413, "payload_too_large");
    let ev; try { ev = JSON.parse(raw); } catch { throw new HttpError(400, "invalid_json"); }
    if (ev?.type === "notification" && ev.event === "payment.succeeded") await YK.settle(env, ev.object?.id); // re-read from YooKassa; body is only a hint
    else if (ev?.event?.startsWith?.("refund")) await logSecurity(env, "yk_refund", { detail: String(ev.object?.id || "") });
    return json({ received: true });
  }

  if (path === "/api/stripe/webhook") {
    if (method !== "POST") throw new HttpError(405, "method_not_allowed");
    const raw = await request.text();
    if (raw.length > 1_000_000) throw new HttpError(413, "payload_too_large");
    if (!(await verifyWebhook(env.STRIPE_WEBHOOK_SECRET, raw, request.headers.get("Stripe-Signature")))) {
      await logSecurity(env, "webhook_bad_signature", { ip });
      throw new HttpError(400, "bad_signature");
    }
    let event;
    try { event = JSON.parse(raw); } catch { throw new HttpError(400, "invalid_json"); }
    if (!event?.id || !event?.type) throw new HttpError(400, "invalid_event");
    const ins = await env.DB.prepare("INSERT OR IGNORE INTO stripe_events(event_id,type,processed_at) VALUES(?,?,?)").bind(event.id, event.type, now()).run();
    if (!ins.meta.changes) return json({ received: true, duplicate: true });
    try { await handleWebhook(env, event); }
    catch (e) {
      await env.DB.prepare("DELETE FROM stripe_events WHERE event_id=?").bind(event.id).run();
      console.error("webhook failed", e?.stack || e);
      throw new HttpError(500, "webhook_failed");
    }
    return json({ received: true });
  }

  if (path === "/api/health") return json({ ok: true });
  if (path === "/api/track" && method === "POST") { // anonymous visit counter: no cookie, no IP stored
    if (!sameOrigin(request, url)) throw new HttpError(403, "forbidden");
    if (!(await rateLimit(env, `track:${ip}`, 30, 60)).ok) return err(429, "rate_limited");
    await bump(env, "visit"); return json({ ok: true });
  }
  if ((await rateLimit(env, `ip:${ip}`, 300, 60)).ok === false) {
    await logSecurity(env, "ip_rate_limited", { ip });
    return err(429, "rate_limited", { "Retry-After": "30" });
  }
  const unsafe = method !== "GET" && method !== "HEAD";
  if (unsafe && !sameOrigin(request, url)) {
    await logSecurity(env, "csrf_blocked", { ip, detail: path });
    throw new HttpError(403, "bad_origin");
  }

  if (path === "/api/config" && method === "GET") {
    return json({
      turnstileSiteKey: env.TURNSTILE_SITEKEY || null,
      billingEnabled: billingEnabled(env), billingProvider: providerName(env), yookassa: YK.publicConfig(env),
      priceLabels: { plus: env.PRICE_LABEL_PLUS || null, pro: env.PRICE_LABEL_PRO || null, credits100: env.PRICE_LABEL_CREDITS || null },
      tiers: TIERS,
      tools: Object.fromEntries(Object.entries(TOOLS).map(([k, v]) => [k, { min: v.min, cost: v.cost }])),
      features: { ai: aiConfigured(env), mail: mailConfigured(env), games: !!env.GAME_SECRET },
      ads: env.ADSENSE_CLIENT ? { client: env.ADSENSE_CLIENT } : null,
      affiliate: affiliateLinks(env),
      analytics: env.CF_ANALYTICS_TOKEN ? { cfToken: env.CF_ANALYTICS_TOKEN } : null,
      achievements: ACHIEVEMENTS,
    });
  }

  // ---- public endpoints ----
  if (path === "/api/rates" && method === "GET") {
    const base = (url.searchParams.get("base") || "EUR").toUpperCase();
    if (!CURRENCIES.includes(base)) throw new HttpError(400, "invalid_field");
    let row = await env.DB.prepare("SELECT json,fetched_at FROM rates_cache WHERE base=?").bind(base).first();
    if (!row || now() - row.fetched_at > 6 * 3600) {
      try { // fixed host: no user-controlled URL (SSRF-safe)
        const r = await fetch(`${env.RATES_API_BASE || "https://open.er-api.com"}/v6/latest/${base}`, { signal: AbortSignal.timeout(8000) });
        const d = await r.json();
        if (r.ok && d?.rates) {
          const rates = Object.fromEntries(CURRENCIES.filter((c) => typeof d.rates[c] === "number").map((c) => [c, d.rates[c]]));
          row = { json: JSON.stringify({ base, rates }), fetched_at: now() };
          await env.DB.prepare("INSERT OR REPLACE INTO rates_cache(base,json,fetched_at) VALUES(?,?,?)").bind(base, row.json, row.fetched_at).run();
        }
      } catch { /* fall back to stale cache */ }
    }
    if (!row) throw new HttpError(503, "rates_unavailable");
    return json({ ...JSON.parse(row.json), fetched_at: row.fetched_at });
  }
  if (path === "/api/leads" && method === "POST") {
    const b = await readJson(request);
    if (!(await rateLimit(env, `lead:${ip}`, 3, 3600)).ok) return err(429, "rate_limited");
    if (!(await verifyTurnstile(env, b.turnstile, ip))) throw new HttpError(400, "bot_check_failed");
    await env.DB.prepare("INSERT INTO leads(id,name,email,company,team_size,message,ip,created_at) VALUES(?,?,?,?,?,?,?,?)")
      .bind(randomId(), str(b.name, 100, { required: true }), validateEmail(b.email), str(b.company, 150, { required: true }), str(b.team_size, 30) || null, str(b.message, 1500) || null, ip, now()).run();
    return json({ ok: true }, 201);
  }
  if (path === "/api/support" && method === "POST") {
    const b = await readJson(request);
    if (!(await rateLimit(env, `support:${ip}`, 5, 3600)).ok) return err(429, "rate_limited");
    if (!(await verifyTurnstile(env, b.turnstile, ip))) throw new HttpError(400, "bot_check_failed");
    const u = await getUser(env, request);
    await env.DB.prepare("INSERT INTO support_messages(id,user_id,email,message,created_at) VALUES(?,?,?,?,?)")
      .bind(randomId(), u?.id ?? null, validateEmail(b.email), str(b.message, 2000, { required: true }), now()).run();
    return json({ ok: true }, 201);
  }
  if (path === "/api/auth/register" && method === "POST") {
    const body = await readJson(request);
    if (!(await rateLimit(env, `reg:h:${ip}`, 5, 3600)).ok || !(await rateLimit(env, `reg:d:${ip}`, 15, 86400)).ok) {
      await logSecurity(env, "register_rate_limited", { ip });
      return err(429, "rate_limited");
    }
    if (!(await verifyTurnstile(env, body.turnstile, ip))) throw new HttpError(400, "bot_check_failed");
    if (body.accept_terms !== true) throw new HttpError(400, "terms_required");
    const email = validateEmail(body.email), password = validatePassword(body.password);
    const id = await register(env, email, password, body.lang);
    let user = await env.DB.prepare("SELECT * FROM users WHERE id=?").bind(id).first();
    if (mailConfigured(env)) await sendVerification(env, user, user.lang);
    await bump(env, "signup");
    const token = await createSession(env, id);
    return json({ user: publicUser(user) }, 201, { "Set-Cookie": sessionCookie(token) });
  }
  if (path === "/api/auth/login" && method === "POST") {
    const body = await readJson(request);
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase().slice(0, 254) : "";
    const ipRl = await rateLimit(env, `login:ip:${ip}`, 20, 900), emRl = await rateLimit(env, `login:em:${email}`, 6, 900);
    if (!ipRl.ok || !emRl.ok) {
      await logSecurity(env, "login_rate_limited", { ip, detail: email });
      return err(429, "rate_limited", { "Retry-After": String(Math.max(ipRl.retryAfter, emRl.retryAfter)) });
    }
    if (typeof body.password !== "string" || body.password.length > 128 || !email) throw new HttpError(400, "invalid_credentials");
    const user = await checkLogin(env, email, body.password);
    if (!user) { await logSecurity(env, "login_failed", { ip, detail: email }); throw new HttpError(401, "invalid_credentials"); }
    return json({ user: publicUser(user) }, 200, { "Set-Cookie": sessionCookie(await createSession(env, user.id)) });
  }
  if (path === "/api/auth/forgot" && method === "POST") {
    const body = await readJson(request);
    if (!mailConfigured(env)) throw new HttpError(503, "mail_not_configured");
    if (!(await rateLimit(env, `forgot:ip:${ip}`, 5, 3600)).ok) return err(429, "rate_limited");
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase().slice(0, 254) : "";
    if (!(await rateLimit(env, `forgot:em:${email}`, 3, 3600)).ok) return json({ ok: true });
    const u = email ? await env.DB.prepare("SELECT * FROM users WHERE email=?").bind(email).first() : null;
    if (u) { const token = await createEmailToken(env, u.id, "reset", 3600); const t = mailTexts(u.lang, "reset", `${env.APP_ORIGIN}/app/#/reset/${token}`); await sendMail(env, u.email, t.subject, t.body); }
    return json({ ok: true }); // same answer whether or not the account exists
  }
  if (path === "/api/auth/reset" && method === "POST") {
    const body = await readJson(request);
    if (!(await rateLimit(env, `reset:ip:${ip}`, 10, 3600)).ok) return err(429, "rate_limited");
    const pw = validatePassword(body.password);
    const uid = await consumeEmailToken(env, body.token, "reset");
    if (!uid) throw new HttpError(400, "invalid_token");
    const { hash, salt } = await hashPassword(pw);
    await env.DB.prepare("UPDATE users SET pw_hash=?, pw_salt=?, email_verified=1 WHERE id=?").bind(hash, salt, uid).run();
    await env.DB.prepare("DELETE FROM sessions WHERE user_id=?").bind(uid).run();
    await logSecurity(env, "password_reset", { ip, userId: uid });
    return json({ ok: true });
  }
  if (path === "/api/auth/verify" && method === "POST") {
    const body = await readJson(request);
    if (!(await rateLimit(env, `verify:ip:${ip}`, 20, 3600)).ok) return err(429, "rate_limited");
    const uid = await consumeEmailToken(env, body.token, "verify");
    if (!uid) throw new HttpError(400, "invalid_token");
    await env.DB.prepare("UPDATE users SET email_verified=1 WHERE id=?").bind(uid).run();
    return json({ ok: true });
  }

  // ---- everything below needs a session ----
  const user = await getUser(env, request);
  if (!user) throw new HttpError(401, "unauthorized");
  const tier = effectiveTier(user);
  const ctx = { request, env, url, path, method, ip, user, tier };

  if (path === "/api/auth/logout" && method === "POST") {
    await env.DB.prepare("DELETE FROM sessions WHERE token_hash=?").bind(user._token_hash).run();
    return json({ ok: true }, 200, { "Set-Cookie": clearCookie() });
  }
  if (path === "/api/auth/resend" && method === "POST") {
    if (!mailConfigured(env)) throw new HttpError(503, "mail_not_configured");
    if (user.email_verified) return json({ ok: true });
    if (!(await rateLimit(env, `resend:${user.id}`, 3, 3600)).ok) return err(429, "rate_limited");
    await sendVerification(env, user, user.lang);
    return json({ ok: true });
  }
  if (path === "/api/me" && method === "GET") {
    return json({ user: publicUser(user), effectiveTier: tier, limits: TIERS[tier], usage: await getUsage(env, user.id) });
  }
  if (path === "/api/me" && method === "PATCH") {
    const b = await readJson(request);
    const lang = oneOf(b.lang, ["en", "ru"], user.lang);
    let username = user.username;
    if (b.username !== undefined) {
      const u = String(b.username).trim().toLowerCase();
      if (!USERNAME_RE.test(u)) throw new HttpError(400, "invalid_username");
      username = u;
    }
    const bio = b.bio !== undefined ? str(b.bio, 160) || null : user.bio;
    const interests = b.interests !== undefined ? str(b.interests, 200) || null : user.interests;
    try { await env.DB.prepare("UPDATE users SET lang=?, username=?, bio=?, interests=? WHERE id=?").bind(lang, username, bio, interests, user.id).run(); }
    catch (e) { if (String(e).includes("UNIQUE")) throw new HttpError(409, "username_taken"); throw e; }
    return json({ ok: true });
  }
  if (path === "/api/me/password" && method === "POST") {
    const b = await readJson(request);
    if (!(await rateLimit(env, `pw:${user.id}`, 5, 900)).ok) return err(429, "rate_limited");
    if (!(await checkLogin(env, user.email, String(b.current || "").slice(0, 128)))) throw new HttpError(401, "invalid_credentials");
    const { hash, salt } = await hashPassword(validatePassword(b.password));
    await env.DB.prepare("UPDATE users SET pw_hash=?, pw_salt=? WHERE id=?").bind(hash, salt, user.id).run();
    await env.DB.prepare("DELETE FROM sessions WHERE user_id=? AND token_hash<>?").bind(user.id, user._token_hash).run();
    return json({ ok: true });
  }
  if (path === "/api/me/export" && method === "GET") {
    const q = (sql) => env.DB.prepare(sql).bind(user.id).all().then((r) => r.results);
    return json({
      account: { email: user.email, username: user.username, bio: user.bio, interests: user.interests, lang: user.lang, tier: user.tier, points: user.points, created_at: user.created_at },
      generations: await q("SELECT id,tool,input,output,created_at FROM generations WHERE user_id=?"),
      support_messages: await q("SELECT email,message,created_at FROM support_messages WHERE user_id=?"),
      items: await q("SELECT id,kind,title,note,done,due,data,created_at FROM items WHERE user_id=?"),
      scores: await q("SELECT game,score,created_at FROM scores WHERE user_id=?"),
      achievements: await q("SELECT code,at FROM achievements WHERE user_id=?"),
      community_posts: await q("SELECT id,community,body,created_at FROM cposts WHERE user_id=?"),
      community_comments: await q("SELECT id,post_id,body,created_at FROM ccomments WHERE user_id=?"),
      legacy_posts: await q("SELECT id,title,platform,planned_date,status,body,created_at FROM posts WHERE user_id=?"),
    }, 200, { "Content-Disposition": 'attachment; filename="lifehub-export.json"' });
  }
  if (path === "/api/me" && method === "DELETE") {
    const b = await readJson(request);
    if (!(await rateLimit(env, `del:${user.id}`, 5, 900)).ok) return err(429, "rate_limited");
    if (!(await checkLogin(env, user.email, String(b.password || "").slice(0, 128)))) throw new HttpError(401, "invalid_credentials");
    await cancelNow(env, user);
    await env.DB.prepare("DELETE FROM users WHERE id=?").bind(user.id).run(); // FK cascade removes all user data
    return json({ ok: true }, 200, { "Set-Cookie": clearCookie() });
  }

  // ---- AI ----
  let m;
  if ((m = path.match(/^\/api\/ai\/([a-z]+)$/)) && method === "POST") {
    const def = TOOLS[m[1]];
    if (!def) throw new HttpError(404, "unknown_tool");
    if (!tierAtLeast(tier, def.min)) throw new HttpError(403, "plan_required");
    if (requireVerified(env) && !user.email_verified) throw new HttpError(403, "email_unverified");
    const body = await readJson(request, m[1] === "photosolve" ? 1000000 : 20000);
    const task = buildTask(m[1], body, tier, TIERS[tier]);
    const rl = await rateLimit(env, `ai:${user.id}`, 10, 60);
    if (!rl.ok) { await logSecurity(env, "ai_rate_limited", { ip, userId: user.id }); return err(429, "rate_limited", { "Retry-After": String(rl.retryAfter) }); }
    if (!aiConfigured(env)) throw new HttpError(503, "ai_not_configured");
    const res = await reserveCredits(env, user, tier, task.cost);
    if (!res.ok) {
      if (res.reason === "quota_exceeded") await logSecurity(env, "quota_hit", { ip, userId: user.id, detail: tier });
      throw new HttpError(res.reason === "quota_exceeded" ? 402 : 503, res.reason);
    }
    let out, tokens;
    try { const r = await callAI(env, task); tokens = r.tokens; out = shapeOutput(task, r.text); }
    catch (e) { await releaseCredits(env, user.id, res); throw e; } // failed calls cost nothing
    await addTokens(env, user.id, tokens);
    const id = randomId();
    await env.DB.prepare("INSERT INTO generations(id,user_id,tool,input,output,tokens,created_at) VALUES(?,?,?,?,?,?,?)")
      .bind(id, user.id, m[1], JSON.stringify(task.input), JSON.stringify(out), tokens, now()).run();
    await env.DB.prepare("DELETE FROM generations WHERE user_id=? AND id NOT IN (SELECT id FROM generations WHERE user_id=? ORDER BY created_at DESC, rowid DESC LIMIT ?)")
      .bind(user.id, user.id, TIERS[tier].maxHistory).run();
    return json({ id, ...out, usage: await getUsage(env, user.id) });
  }
  if (path === "/api/admin/stats" && method === "GET") return adminStats(env, user);
  if (path.startsWith("/api/admin/support")) {
    if (!user.is_admin) throw new HttpError(403, "forbidden");
    if (path === "/api/admin/support" && method === "GET") return json({ items: (await env.DB.prepare("SELECT id,email,message,done,created_at FROM support_messages ORDER BY done, created_at DESC LIMIT 100").all()).results });
    const d = path.match(/^\/api\/admin\/support\/([0-9a-f]{32})\/done$/);
    if (d && method === "POST") { await env.DB.prepare("UPDATE support_messages SET done=1 WHERE id=?").bind(d[1]).run(); return json({ ok: true }); }
  }
  if (path === "/api/history" && method === "GET") {
    const rows = await env.DB.prepare("SELECT id,tool,input,output,created_at FROM generations WHERE user_id=? ORDER BY created_at DESC, rowid DESC LIMIT 100").bind(user.id).all();
    return json({ items: rows.results.map((r) => ({ ...r, input: JSON.parse(r.input), output: JSON.parse(r.output) })) });
  }
  if ((m = path.match(/^\/api\/history\/([0-9a-f]{32})$/)) && method === "DELETE") {
    await env.DB.prepare("DELETE FROM generations WHERE id=? AND user_id=?").bind(m[1], user.id).run();
    return json({ ok: true });
  }

  for (const h of [pushRoutes, itemsRoutes, gamesRoutes, communityRoutes]) { const r = await h(ctx); if (r) return r; }

  // ---- billing ----
  if (path === "/api/billing/invoices" && method === "GET") return json({ items: await listInvoices(env, user) });
  if (path.startsWith("/api/billing/") && method === "POST") {
    if (!(await rateLimit(env, `bill:${user.id}`, 10, 300)).ok) return err(429, "rate_limited");
    const b = await readJson(request);
    const act = path.slice("/api/billing/".length);
    // Every purchase needs the explicit consent given by the checkbox (offer accepted, immediate start, loss of withdrawal right).
    if (["checkout", "credits", "change", "yookassa/checkout"].includes(act) && b.consent !== true) throw new HttpError(400, "consent_required");
    const planArg = () => oneOf(b.plan, ["plus", "pro"], null) ?? (() => { throw new HttpError(400, "invalid_plan"); })();
    if (act === "yookassa/checkout") return json({ url: await YK.createPayment(env, user, b) });
    if (act === "yookassa/check") return json({ status: await YK.settleLast(env, user) });
    if (act === "checkout") return json({ url: await createCheckout(env, user, planArg()) });
    if (act === "credits") return json({ url: await createCreditsCheckout(env, user) });
    if (act === "portal") return json({ url: await createPortal(env, user) });
    if (act === "change") { const url = await changePlan(env, user, planArg()); return json({ ok: true, pending: "awaiting_webhook", ...(url ? { url } : {}) }); }
    if (act === "paypal/capture" && env.PAYMENT_PROVIDER === "paypal") return json(await PP.captureCredits(env, user, b.order_id));
    if (act === "paypal/sync" && env.PAYMENT_PROVIDER === "paypal") { if (!/^I-[A-Z0-9]{6,30}$/.test(String(b.subscription_id || ""))) throw new HttpError(400, "invalid_subscription"); return json({ status: await PP.syncSubscription(env, b.subscription_id, user.id) }); }
    if (act === "cancel") { await setCancel(env, user, true); return json({ ok: true, pending: "awaiting_webhook" }); }
    if (act === "resume") { await setCancel(env, user, false); return json({ ok: true, pending: "awaiting_webhook" }); }
  }
  throw new HttpError(404, "not_found");
}
