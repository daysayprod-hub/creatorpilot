import { json, err, readJson, HttpError, now, randomId, str, oneOf } from "../lib.js";
import { rateLimit } from "../security.js";
import { TIERS } from "../plans.js";

const KINDS = ["todo", "shopping", "habit", "goal", "event", "doc", "project"];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
function cleanData(v) {
  if (v === undefined || v === null) return null;
  const s = JSON.stringify(v);
  if (s.length > 20000) throw new HttpError(413, "payload_too_large");
  return s;
}
export async function itemsRoutes(c) {
  const { env, path, method, request, user, tier } = c;
  if (path === "/api/items" && method === "GET") {
    const kind = new URL(request.url).searchParams.get("kind");
    if (!KINDS.includes(kind)) throw new HttpError(400, "invalid_field");
    const r = await env.DB.prepare("SELECT id,kind,title,note,done,due,data,created_at,updated_at FROM items WHERE user_id=? AND kind=? ORDER BY created_at DESC LIMIT 500").bind(user.id, kind).all();
    return json({ items: r.results.map((x) => ({ ...x, done: !!x.done, data: x.data ? JSON.parse(x.data) : null })) });
  }
  if (path === "/api/items" && method === "POST") {
    if (!(await rateLimit(env, `item:${user.id}`, 60, 60)).ok) return err(429, "rate_limited");
    const b = await readJson(request, 40000);
    const kind = oneOf(b.kind, KINDS, null);
    if (!kind) throw new HttpError(400, "invalid_field");
    const cfg = TIERS[tier];
    const total = await env.DB.prepare("SELECT COUNT(*) c FROM items WHERE user_id=?").bind(user.id).first();
    if (total.c >= cfg.maxItems) throw new HttpError(402, "items_limit");
    if (kind === "doc" || kind === "project") {
      const d = await env.DB.prepare("SELECT COUNT(*) c FROM items WHERE user_id=? AND kind IN ('doc','project')").bind(user.id).first();
      if (d.c >= cfg.maxDocs) throw new HttpError(402, "saved_projects_limit");
    }
    const due = str(b.due, 10);
    if (due && !DATE_RE.test(due)) throw new HttpError(400, "invalid_field");
    const id = randomId(), t = now();
    await env.DB.prepare("INSERT INTO items(id,user_id,kind,title,note,done,due,data,created_at,updated_at) VALUES(?,?,?,?,?,0,?,?,?,?)")
      .bind(id, user.id, kind, str(b.title, 200, { required: true }), str(b.note, 20000) || null, due || null, cleanData(b.data), t, t).run();
    return json({ id }, 201);
  }
  const m = path.match(/^\/api\/items\/([0-9a-f]{32})$/);
  if (m && method === "PATCH") {
    const b = await readJson(request, 40000);
    const sets = [], vals = [];
    if (b.title !== undefined) { sets.push("title=?"); vals.push(str(b.title, 200, { required: true })); }
    if (b.note !== undefined) { sets.push("note=?"); vals.push(str(b.note, 20000) || null); }
    if (b.done !== undefined) { sets.push("done=?"); vals.push(b.done ? 1 : 0); }
    if (b.due !== undefined) { const d = str(b.due, 10); if (d && !DATE_RE.test(d)) throw new HttpError(400, "invalid_field"); sets.push("due=?"); vals.push(d || null); }
    if (b.data !== undefined) { sets.push("data=?"); vals.push(cleanData(b.data)); }
    if (!sets.length) throw new HttpError(400, "invalid_field");
    sets.push("updated_at=?"); vals.push(now());
    const r = await env.DB.prepare(`UPDATE items SET ${sets.join(",")} WHERE id=? AND user_id=?`).bind(...vals, m[1], user.id).run();
    if (!r.meta.changes) throw new HttpError(404, "not_found");
    return json({ ok: true });
  }
  if (m && method === "DELETE") {
    await env.DB.prepare("DELETE FROM items WHERE id=? AND user_id=?").bind(m[1], user.id).run();
    return json({ ok: true });
  }
  return null;
}
