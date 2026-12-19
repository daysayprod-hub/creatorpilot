import { json, err, readJson, HttpError, now, randomId, str, oneOf } from "../lib.js";
import { rateLimit, logSecurity } from "../security.js";
import { COMMUNITIES } from "../content.js";
import { requireVerified } from "../mail.js";

export const USERNAME_RE = /^[a-z0-9_]{3,20}$/;
const ID = "([0-9a-f]{32})";
function needProfile(env, user) {
  if (!user.username) throw new HttpError(403, "username_required");
  if (requireVerified(env) && !user.email_verified) throw new HttpError(403, "email_unverified");
}
export async function communityRoutes(c) {
  const { env, path, method, request, user, ip } = c;
  let m;
  if (path === "/api/community/communities" && method === "GET") return json({ items: COMMUNITIES });
  if (path === "/api/community/posts" && method === "GET") {
    const q = new URL(request.url).searchParams;
    const com = q.get("c"); const before = Number(q.get("before")) || 9e12;
    if (com && !COMMUNITIES.includes(com)) throw new HttpError(400, "invalid_field");
    const sql = `SELECT p.id,p.community,p.body,p.likes,p.comments,p.created_at,u.username,(SELECT 1 FROM clikes l WHERE l.post_id=p.id AND l.user_id=?) liked
      FROM cposts p JOIN users u ON u.id=p.user_id WHERE p.hidden=0 AND p.created_at<? ${com ? "AND p.community=?" : ""} ORDER BY p.created_at DESC LIMIT 30`;
    const r = await (com ? env.DB.prepare(sql).bind(user.id, before, com) : env.DB.prepare(sql).bind(user.id, before)).all();
    return json({ items: r.results.map((x) => ({ ...x, liked: !!x.liked, mine: x.username === user.username })) });
  }
  if (path === "/api/community/posts" && method === "POST") {
    needProfile(env, user);
    if (!(await rateLimit(env, `cpost:${user.id}`, 5, 600)).ok) return err(429, "rate_limited");
    const b = await readJson(request);
    const body = str(b.body, 1000, { required: true });
    const id = randomId();
    await env.DB.prepare("INSERT INTO cposts(id,user_id,community,body,created_at) VALUES(?,?,?,?,?)").bind(id, user.id, oneOf(b.community, COMMUNITIES, "general"), body, now()).run();
    await env.DB.prepare("INSERT OR IGNORE INTO achievements(user_id,code,at) VALUES(?,?,?)").bind(user.id, "first_post", now()).run();
    return json({ id }, 201);
  }
  if ((m = path.match(new RegExp(`^/api/community/posts/${ID}$`))) && method === "DELETE") {
    await env.DB.prepare("DELETE FROM cposts WHERE id=? AND user_id=?").bind(m[1], user.id).run();
    return json({ ok: true });
  }
  if ((m = path.match(new RegExp(`^/api/community/posts/${ID}/like$`))) && method === "POST") {
    if (!(await rateLimit(env, `clike:${user.id}`, 60, 60)).ok) return err(429, "rate_limited");
    const p = await env.DB.prepare("SELECT id FROM cposts WHERE id=? AND hidden=0").bind(m[1]).first();
    if (!p) throw new HttpError(404, "not_found");
    const ins = await env.DB.prepare("INSERT OR IGNORE INTO clikes(post_id,user_id) VALUES(?,?)").bind(m[1], user.id).run();
    if (ins.meta.changes) await env.DB.prepare("UPDATE cposts SET likes=likes+1 WHERE id=?").bind(m[1]).run();
    else { await env.DB.prepare("DELETE FROM clikes WHERE post_id=? AND user_id=?").bind(m[1], user.id).run(); await env.DB.prepare("UPDATE cposts SET likes=MAX(0,likes-1) WHERE id=?").bind(m[1]).run(); }
    return json({ liked: !!ins.meta.changes });
  }
  if ((m = path.match(new RegExp(`^/api/community/posts/${ID}/comments$`)))) {
    if (method === "GET") {
      const r = await env.DB.prepare("SELECT c.id,c.body,c.created_at,u.username FROM ccomments c JOIN users u ON u.id=c.user_id JOIN cposts p ON p.id=c.post_id WHERE c.post_id=? AND p.hidden=0 ORDER BY c.created_at LIMIT 100").bind(m[1]).all();
      return json({ items: r.results });
    }
    if (method === "POST") {
      needProfile(env, user);
      if (!(await rateLimit(env, `ccom:${user.id}`, 10, 300)).ok) return err(429, "rate_limited");
      const p = await env.DB.prepare("SELECT id FROM cposts WHERE id=? AND hidden=0").bind(m[1]).first();
      if (!p) throw new HttpError(404, "not_found");
      const b = await readJson(request);
      const id = randomId();
      await env.DB.prepare("INSERT INTO ccomments(id,post_id,user_id,body,created_at) VALUES(?,?,?,?,?)").bind(id, m[1], user.id, str(b.body, 500, { required: true }), now()).run();
      await env.DB.prepare("UPDATE cposts SET comments=comments+1 WHERE id=?").bind(m[1]).run();
      return json({ id }, 201);
    }
  }
  if ((m = path.match(new RegExp(`^/api/community/posts/${ID}/report$`))) && method === "POST") {
    if (!(await rateLimit(env, `crep:${user.id}`, 10, 3600)).ok) return err(429, "rate_limited");
    const b = await readJson(request);
    const p = await env.DB.prepare("SELECT id FROM cposts WHERE id=?").bind(m[1]).first();
    if (!p) throw new HttpError(404, "not_found");
    const ins = await env.DB.prepare("INSERT OR IGNORE INTO creports(post_id,user_id,reason,created_at) VALUES(?,?,?,?)").bind(m[1], user.id, str(b.reason, 200) || null, now()).run();
    if (ins.meta.changes) await env.DB.prepare("UPDATE cposts SET reports=reports+1, hidden=CASE WHEN reports+1>=3 THEN 1 ELSE hidden END WHERE id=?").bind(m[1]).run();
    await logSecurity(env, "community_report", { ip, userId: user.id, detail: m[1] });
    return json({ ok: true });
  }
  if ((m = path.match(/^\/api\/community\/profile\/([a-z0-9_]{3,20})$/)) && method === "GET") {
    const u = await env.DB.prepare("SELECT id,username,bio,points,created_at FROM users WHERE username=?").bind(m[1]).first();
    if (!u) throw new HttpError(404, "not_found");
    const posts = await env.DB.prepare("SELECT COUNT(*) c FROM cposts WHERE user_id=? AND hidden=0").bind(u.id).first();
    const ach = await env.DB.prepare("SELECT code FROM achievements WHERE user_id=?").bind(u.id).all();
    return json({ username: u.username, bio: u.bio, points: u.points, joined: u.created_at, posts: posts.c, achievements: ach.results.map((a) => a.code) });
  }
  // ---- admin moderation (is_admin is set only directly in the database) ----
  if (path.startsWith("/api/admin/")) {
    if (!user.is_admin) { await logSecurity(env, "admin_denied", { ip, userId: user.id, detail: path }); throw new HttpError(403, "forbidden"); }
    if (path === "/api/admin/reports" && method === "GET") {
      const r = await env.DB.prepare("SELECT p.id,p.body,p.reports,p.hidden,u.username FROM cposts p JOIN users u ON u.id=p.user_id WHERE p.reports>0 ORDER BY p.reports DESC LIMIT 50").all();
      return json({ items: r.results });
    }
    if ((m = path.match(new RegExp(`^/api/admin/posts/${ID}/(hide|restore|delete)$`))) && method === "POST") {
      if (m[2] === "delete") await env.DB.prepare("DELETE FROM cposts WHERE id=?").bind(m[1]).run();
      else await env.DB.prepare("UPDATE cposts SET hidden=? WHERE id=?").bind(m[2] === "hide" ? 1 : 0, m[1]).run();
      await logSecurity(env, "admin_" + m[2], { ip, userId: user.id, detail: m[1] });
      return json({ ok: true });
    }
    throw new HttpError(404, "not_found");
  }
  return null;
}
