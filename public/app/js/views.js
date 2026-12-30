import * as NF from "./notify.js";
import { phoneArt } from "./art.js";
import { icon, h, t, hasKey, state, api, toast, copy, download, errText, btn, field, select, busy, tier, tierOk, TIER_ORDER, fmtDate, go, refreshMe, ls } from "./core.js";

const box = (...k) => h("div", { class: "card stack" }, ...k);
export const needLogin = () => h("div", { class: "notice warn" }, t("login_required"), " ", h("a", { href: "#/login" }, t("login")), " · ", h("a", { href: "#/register" }, t("register")));
const upgradeNotice = (need) => h("div", { class: "notice warn" }, t("need_tier").replace("{n}", need.toUpperCase()), " ", h("a", { href: "#/pricing" }, t("see_plans")));
const label = (v) => (hasKey("o_" + v) ? t("o_" + v) : v);

// Minimal safe Markdown-ish renderer: headings, bullets, **bold**. DOM only.
function inline(s) { return s.split(/(\*\*[^*]+\*\*)/g).filter(Boolean).map((p) => (p.startsWith("**") && p.endsWith("**") ? h("strong", {}, p.slice(2, -2)) : p)); }
export function mdLite(text) {
  const root = h("div", { class: "out md" }); let ul = null;
  for (const line of String(text).split("\n")) {
    const m = /^(#{1,4})\s+(.*)$/.exec(line), li = /^\s*[-*•]\s+(.*)$/.exec(line);
    if (li) { if (!ul) { ul = h("ul"); root.append(ul); } ul.append(h("li", {}, inline(li[1]))); continue; }
    ul = null;
    if (m) root.append(h("h3", {}, inline(m[2]))); else if (line.trim()) root.append(h("p", {}, inline(line))); 
  }
  return root;
}

// ---------- AI tools ----------
const PLAT = ["TikTok", "YouTube Shorts", "Instagram Reels", "YouTube", "LinkedIn", "Blog", "Telegram", "Other"];
const TONES = ["friendly", "professional", "funny", "formal", "dramatic", "educational"];
const S = (n, opts) => ({ n, type: "select", opts }), N = (n, min, max, def) => ({ n, type: "number", min, max, def }), T = (n) => ({ n, type: "textarea" });
export const AI_FORMS = {
  assistant: [], write: [S("kind", ["email", "article", "social", "description", "letter", "other"]), S("tone", TONES)], ideas: [N("count", 3, 10, 5)],
  study: [S("level", ["beginner", "intermediate", "advanced"])], improve: [], story: [S("genre", ["fantasy", "sci-fi", "mystery", "romance", "adventure", "kids", "humor"])],
  greeting: [S("occasion", ["birthday", "wedding", "new-year", "anniversary", "thanks", "holiday", "other"]), S("tone", TONES)], titles: [S("platform", PLAT)], hashtags: [S("platform", PLAT)],
  script: [S("platform", PLAT), S("tone", TONES), N("duration", 15, 60, 45)], proofread: [], work: [S("kind", ["email", "report", "meeting-notes", "proposal", "policy", "other"])],
  recommend: [S("category", ["books", "movies", "hobbies", "learning", "travel", "habits", "other"])], post: [S("platform", PLAT), S("tone", TONES)], videoideas: [S("platform", PLAT)],
  cover: [T("job")], interview: [], projectplan: [], contentplan: [S("days", ["7", "14", "30"])], analyze: [], studyplan: [],
};
function renderResult(tool, r, topic) {
  const wrap = h("div", { class: "stack" }); let plain = "";
  if (r.text) { plain = r.text; wrap.append(mdLite(r.text)); }
  else if (r.ideas) { plain = r.ideas.map((x, i) => `${i + 1}. ${x.title}\n${x.detail}`).join("\n\n"); wrap.append(h("div", { class: "stack" }, r.ideas.map((x) => h("div", { class: "card" }, h("b", {}, x.title), h("p", { class: "muted" }, x.detail))))); }
  else if (r.items) { plain = r.items.map((x, i) => `${i + 1}. ${x.title}\n${x.description}`).join("\n\n"); wrap.append(h("div", { class: "stack" }, r.items.map((x) => h("div", { class: "card" }, h("b", {}, x.title), h("p", { class: "muted" }, x.description))))); }
  else if (r.hashtags) { plain = r.hashtags.join(" "); wrap.append(h("div", { class: "out" }, plain)); }
  else if (r.plan) { plain = r.plan.map((x) => `${t("day")} ${x.day}: ${x.title} — ${x.hook}`).join("\n"); wrap.append(h("div", { class: "stack" }, r.plan.map((x) => h("div", { class: "card" }, h("b", {}, `${t("day")} ${x.day}: ${x.title}`), h("p", { class: "muted" }, x.hook))))); }
  const save = btn(t("save_project"), async () => { try { await api("POST", "/api/items", { kind: "doc", title: (topic || tool).slice(0, 80), data: { tool, text: plain } }); toast(t("saved")); } catch (e) { toast(errText(e)); } }, "btn ghost sm");
  wrap.append(h("div", { class: "row noprint" }, btn(t("copy"), () => copy(plain), "btn ghost sm"), btn(t("download_txt"), () => download(`lifehub-${tool}.txt`, plain), "btn ghost sm"), save, btn(t("print_pdf"), () => printEl(wrap), "btn ghost sm")));
  wrap.classList.add("printarea"); return wrap;
}
export function printEl(el) { document.querySelectorAll(".printarea").forEach((e) => e.classList.remove("printarea")); el.classList.add("printarea"); document.body.classList.add("printing"); window.print(); setTimeout(() => document.body.classList.remove("printing"), 500); }

export function aiTool(id, meta) {
  if (!state.me) return needLogin();
  if (!state.cfg.features.ai) return h("div", { class: "notice warn" }, t("unavailable"));
  if (!tierOk(meta.min)) return upgradeNotice(meta.min);
  const topic = h("textarea", { maxlength: String(state.me.limits.maxInput), placeholder: t("ph_" + id) });
  const inputs = {}; const extra = AI_FORMS[id].map((f) => {
    let el; if (f.type === "select") el = select(f.opts, f.opts[0], label); else if (f.type === "number") el = h("input", { type: "number", min: f.min, max: f.max, value: f.def }); else el = h("textarea", { maxlength: "3000" });
    inputs[f.n] = el; return field(t("f_" + f.n), el);
  });
  const res = h("div"); const credits = h("p", { class: "muted small" });
  const upd = () => { const u = state.me.usage; credits.textContent = `${t("cost")}: ${meta.cost} ${t("credits")} · ${t("left")}: ${Math.max(0, state.me.limits.credits - u.credits_used) + u.bonus_credits}`; }; upd();
  const run = btn(t("generate"), null);
  run.addEventListener("click", busy(run, async () => {
    const body = { topic: topic.value, language: state.lang };
    for (const f of AI_FORMS[id]) { const v = inputs[f.n].value; body[f.n] = f.type === "number" ? Number(v) : v; }
    res.replaceChildren(h("p", { class: "muted" }, t("generating")));
    try { const r = await api("POST", "/api/ai/" + id, body); await refreshMe(); upd(); res.replaceChildren(renderResult(id, r, topic.value)); }
    catch (e) { res.replaceChildren(h("div", { class: "notice bad" }, errText(e), e.code === "quota_exceeded" ? [" ", h("a", { href: "#/pricing" }, t("buy_credits"))] : null)); }
  }));
  return box(field(t("topic_" + id), topic), extra, credits, run, res, h("p", { class: "muted small" }, t("ai_disclaimer")));
}
export function resumeTool(meta) {
  if (!state.me) return needLogin(); if (!tierOk(meta.min)) return upgradeNotice(meta.min);
  const f = { name: h("input", { maxlength: "80" }), role: h("input", { maxlength: "100" }), contact: h("input", { maxlength: "150" }), exp: h("textarea"), edu: h("textarea"), skills: h("textarea") }; const res = h("div");
  const run = btn(t("generate"), null);
  run.addEventListener("click", busy(run, async () => {
    const topic = [`Name: ${f.name.value}`, `Target role: ${f.role.value}`, `Contact: ${f.contact.value}`, `Experience:\n${f.exp.value}`, `Education:\n${f.edu.value}`, `Skills:\n${f.skills.value}`].join("\n");
    res.replaceChildren(h("p", { class: "muted" }, t("generating")));
    try { const r = await api("POST", "/api/ai/resume", { topic, language: state.lang }); await refreshMe(); res.replaceChildren(renderResult("resume", r, f.name.value + " — " + f.role.value)); } catch (e) { res.replaceChildren(h("div", { class: "notice bad" }, errText(e))); }
  }));
  return box(h("p", { class: "muted" }, t("resume_hint")), field(t("r_name"), f.name), field(t("r_role"), f.role), field(t("r_contact"), f.contact), field(t("r_exp"), f.exp), field(t("r_edu"), f.edu), field(t("r_skills"), f.skills), run, res);
}
export function savedDocs() {
  if (!state.me) return needLogin(); const root = h("div", { class: "stack" });
  const load = async () => { const { items } = await api("GET", "/api/items?kind=doc"); root.replaceChildren(items.length ? items.map((it) => { const view = h("div"); return h("div", { class: "card stack" }, h("div", { class: "row between" }, h("b", {}, it.title), h("span", { class: "muted small" }, fmtDate(it.created_at))), h("div", { class: "row" }, btn(t("open"), () => { view.hasChildNodes() ? view.replaceChildren() : view.append(mdLite(it.data?.text || it.note || "")); }, "btn ghost sm"), btn(t("delete"), async () => { await api("DELETE", "/api/items/" + it.id); load(); }, "btn danger sm")), view); }) : h("p", { class: "muted" }, t("empty"))); };
  load().catch((e) => root.replaceChildren(h("div", { class: "notice bad" }, errText(e)))); return root;
}

// ---------- Daily Life: generic items ----------
const today = () => new Date().toISOString().slice(0, 10);
const HR = 3600000, DAY = 86400000;
const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const spanText = (ms) => { const a = Math.abs(ms), d = Math.floor(a / DAY), hh = Math.floor((a % DAY) / HR), m = Math.floor((a % HR) / 60000); return (d ? [t("u_d", d), t("u_h", hh)] : hh ? [t("u_h", hh), t("u_m", m)] : [t("u_m", m)]).join(" "); };
export const dueMs = (it) => { if (!it.due) return null; const tm = it.data?.time || (it.kind === "event" ? "00:00" : "23:59"); const x = new Date(`${it.due}T${/^\d\d:\d\d$/.test(tm) ? tm : "23:59"}:00`).getTime(); return Number.isNaN(x) ? null : x; };
// Habit streak rules: "+" counts once per 16 h; after 16 h the flame turns grey (streak kept); after 48 h without a check-in the streak is 0.
export function habitState(d, now = Date.now()) {
  let last = Number(d?.last) || 0, streak = Number(d?.streak);
  if (!last && d?.days?.length) { const days = [...d.days].sort(); last = new Date(days[days.length - 1] + "T20:00:00").getTime(); }
  if (!Number.isFinite(streak)) { const s = new Set(d?.days || []); streak = 0; const x = new Date(last); while (s.has(localDay(x))) { streak++; x.setDate(x.getDate() - 1); } }
  const idle = last ? now - last : Infinity;
  return { last, streak: last && idle <= 48 * HR ? streak : 0, grey: !last || idle > 16 * HR, canAdd: !last || idle >= 16 * HR, expired: !!last && idle > 48 * HR };
}
export function itemsView(kind) {
  if (!state.me) return needLogin(); const root = h("div", { class: "stack" }), list = h("div", { class: "stack" });
  const title = h("input", { maxlength: "200", placeholder: t("ph_item_" + kind) }); const hasDue = ["todo", "goal", "event"].includes(kind);
  const due = hasDue ? h("input", { type: "date", value: kind === "event" ? localDay() : "", "aria-label": t("deadline") }) : null;
  const time = hasDue ? h("input", { type: "time", "aria-label": t("time") }) : null;
  const clock = kind === "event" ? h("div", { class: "clock" }) : null; const tickClock = () => { if (clock) clock.textContent = new Date().toLocaleString(state.lang === "ru" ? "ru-RU" : "en-GB", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }); };
  const add = btn(t("add"), null); add.addEventListener("click", busy(add, async () => {
    if (!title.value.trim()) return; if (kind === "event" && !due.value) return toast(t("pick_date"));
    let data = kind === "habit" ? { streak: 0, last: 0 } : kind === "goal" ? { progress: 0, ...(time?.value ? { time: time.value } : {}) } : hasDue && time.value ? { time: time.value } : undefined;
    if (data && data.time && due?.value) data.at = new Date(`${due.value}T${data.time}:00`).getTime();
    else if (due?.value && (kind === "todo" || kind === "goal" || kind === "event")) { const d0 = data || {}; d0.at = new Date(`${due.value}T${kind === "event" ? "00:00" : "23:59"}:00`).getTime(); data = d0; }
    try { await api("POST", "/api/items", { kind, title: title.value, due: due?.value || undefined, data }); title.value = ""; await load(); } catch (e) { toast(errText(e)); }
  }));
  title.addEventListener("keydown", (e) => e.key === "Enter" && add.click());
  const upd = (it, data) => api("PATCH", "/api/items/" + it.id, { data }).then(load).catch((e) => toast(errText(e)));
  const leftEl = (it) => { const el = h("div", { class: "left small" }); el._it = it; return el; };
  const paintLeft = (el) => { const it = el._it, ms = dueMs(it); if (ms === null || it.done) { el.textContent = ""; return; } const d = ms - Date.now(); el.textContent = (d >= 0 ? (it.kind === "goal" ? t("goal_left") : t("time_left")) + ": " + spanText(d) : t("overdue") + ": " + spanText(d)); el.className = "left small " + (d < 0 ? "bad" : d < 8 * HR ? "warn" : "muted"); };
  const row = (it) => {
    const del = btn(icon("trash"), async () => { await api("DELETE", "/api/items/" + it.id); load(); }, "btn ghost sm", { "aria-label": t("delete") });
    if (kind === "habit") {
      const s = habitState(it.data), flame = h("span", { class: "flame" + (s.grey ? " grey" : ""), title: s.grey ? t("flame_grey") : "" }, icon("flame"), " ", String(s.streak));
      const plus = btn(icon("plus", 18), () => upd(it, { ...it.data, streak: s.expired || !s.last ? 1 : s.streak + 1, last: Date.now() }), "btn sm", { "aria-label": t("check_in"), title: s.canAdd ? t("check_in") : t("next_in", 0) }); plus.disabled = !s.canAdd;
      const reset = btn(icon("close", 16), () => upd(it, { ...it.data, streak: 0, last: 0 }), "btn ghost sm", { "aria-label": t("reset_streak"), title: t("reset_streak") });
      return h("div", { class: "item" }, h("span", { class: "t" }, it.title, h("div", { class: "small muted" }, s.last ? t("last_check") + ": " + new Date(s.last).toLocaleString(state.lang === "ru" ? "ru-RU" : "en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : t("no_check"))), flame, plus, reset, del);
    }
    if (kind === "goal") { const p = it.data?.progress || 0; const bar = h("div", { class: "bar" }, h("i")); bar.firstChild.style.width = p + "%"; const rng = h("input", { type: "range", min: "0", max: "100", step: "5", value: p, "aria-label": t("progress") }); rng.addEventListener("change", async () => { await api("PATCH", "/api/items/" + it.id, { data: { ...it.data, progress: Number(rng.value) }, done: Number(rng.value) >= 100 }); load(); }); const le = leftEl(it); paintLeft(le); return h("div", { class: "item col" }, h("div", { class: "row between" }, h("span", { class: "t" }, it.title, it.due ? h("span", { class: "muted small" }, "  · " + it.due + (it.data?.time ? " " + it.data.time : "")) : null), del), le, bar, rng); }
    const cb = h("input", { type: "checkbox", checked: it.done, "aria-label": it.title, onchange: async (e) => { await api("PATCH", "/api/items/" + it.id, { done: e.target.checked }); load(); } });
    const le = leftEl(it); paintLeft(le);
    const when = kind === "event" ? h("b", {}, it.due + (it.data?.time ? " " + it.data.time : "") + "  ") : null;
    return h("div", { class: "item" + (it.done ? " done" : "") }, cb, h("span", { class: "t" }, when, it.title, kind === "todo" && it.due ? h("span", { class: "muted small" }, "  · " + it.due + (it.data?.time ? " " + it.data.time : "")) : null, le), del);
  };
  const load = async () => { try { let { items } = await api("GET", "/api/items?kind=" + kind); if (kind === "event") items.sort((a, b) => (a.due + (a.data?.time || "")).localeCompare(b.due + (b.data?.time || ""))); list.replaceChildren(items.length ? items.map(row) : h("p", { class: "muted" }, t("empty"))); } catch (e) { list.replaceChildren(h("div", { class: "notice bad" }, errText(e))); } };
  clearInterval(window.__lhTick); tickClock();
  window.__lhTick = setInterval(() => { if (!root.isConnected) return clearInterval(window.__lhTick); tickClock(); root.querySelectorAll(".left").forEach(paintLeft); if (kind === "habit") load(); }, 30000);
  root.append(clock, h("div", { class: "card stack" }, h("div", { class: "row" }, title, due, time, add)), list); load(); return root;
}

// ---------- Community ----------
const COMS = ["general", "ai", "work", "learning", "creative", "games", "life"];
export function community(sub) {
  if (!state.me) return needLogin(); const com = COMS.includes(sub) ? sub : null; const root = h("div", { class: "stack" });
  root.append(h("div", { class: "tabs" }, h("a", { class: "tab" + (!com ? " on" : ""), href: "#/community" }, t("all")), COMS.map((c) => h("a", { class: "tab" + (com === c ? " on" : ""), href: "#/community/" + c }, t("com_" + c)))));
  const feed = h("div", { class: "stack" });
  if (!state.me.user.username) root.append(h("div", { class: "notice warn" }, t("need_username"), " ", h("a", { href: "#/account" }, t("account"))));
  else {
    const body = h("textarea", { maxlength: "1000", placeholder: t("post_ph") }), sel = select(COMS, com || "general", (c) => t("com_" + c));
    const post = btn(t("publish"), null); post.addEventListener("click", busy(post, async () => { try { await api("POST", "/api/community/posts", { body: body.value, community: sel.value }); body.value = ""; load(); } catch (e) { toast(errText(e)); } }));
    root.append(box(body, h("div", { class: "row" }, sel, post), h("p", { class: "muted small" }, t("com_rules"))));
  }
  root.append(feed);
  const postCard = (p) => {
    const cm = h("div", { class: "stack" }); let open = false;
    const like = btn([icon("heart", 16), " " + p.likes], async () => { try { await api("POST", `/api/community/posts/${p.id}/like`, {}); load(); } catch (e) { toast(errText(e)); } }, "btn ghost sm" + (p.liked ? " liked" : " like"), { "aria-pressed": p.liked ? "true" : "false" });
    const loadC = async () => { const { items } = await api("GET", `/api/community/posts/${p.id}/comments`); const inp = h("input", { maxlength: "500", placeholder: t("comment_ph") }); const send = btn(t("send"), async () => { try { await api("POST", `/api/community/posts/${p.id}/comments`, { body: inp.value }); load(); } catch (e) { toast(errText(e)); } }, "btn sm"); cm.replaceChildren(items.map((c) => h("div", { class: "item" }, h("span", { class: "t" }, h("a", { href: "#/u/" + c.username }, "@" + c.username), "  ", c.body))), state.me.user.username ? h("div", { class: "row" }, inp, send) : null); };
    return h("div", { class: "card stack" }, h("div", { class: "row between" }, h("a", { href: "#/u/" + p.username }, "@" + p.username), h("span", { class: "muted small" }, t("com_" + p.community) + " · " + fmtDate(p.created_at))), h("p", { class: "pbody" }, p.body),
      h("div", { class: "row" }, like, btn([icon("comment", 16), " " + p.comments], async () => { open = !open; open ? await loadC() : cm.replaceChildren(); }, "btn ghost sm"), p.mine ? btn(t("delete"), async () => { await api("DELETE", "/api/community/posts/" + p.id); load(); }, "btn danger sm") : btn(t("report"), async () => { await api("POST", `/api/community/posts/${p.id}/report`, { reason: "user_report" }); toast(t("reported")); }, "btn ghost sm")), cm);
  };
  const load = async () => { try { const { items } = await api("GET", "/api/community/posts" + (com ? "?c=" + com : "")); feed.replaceChildren(items.length ? items.map(postCard) : h("p", { class: "muted" }, t("empty"))); } catch (e) { feed.replaceChildren(h("div", { class: "notice bad" }, errText(e))); } };
  load(); return root;
}
export function profile(name) {
  if (!state.me) return needLogin(); const root = h("div", { class: "card stack" });
  api("GET", "/api/community/profile/" + encodeURIComponent(name)).then((p) => root.replaceChildren(h("h2", {}, "@" + p.username), p.bio ? h("p", {}, p.bio) : null, h("p", { class: "muted" }, `${t("points")}: ${p.points} · ${t("posts")}: ${p.posts} · ${t("joined")}: ${fmtDate(p.joined)}`), h("div", { class: "row" }, p.achievements.map((a) => h("span", { class: "badge" }, icon("trophy", 14), " " + (state.cfg.achievements[a]?.[state.lang] || a)))))).catch((e) => root.replaceChildren(h("div", { class: "notice bad" }, errText(e)))); return root;
}
export function leaderboard(game) {
  if (!state.me) return needLogin(); const g = ["points", "quiz", "riddle", "math"].includes(game) ? game : "points"; const root = h("div", { class: "stack" });
  root.append(h("div", { class: "tabs" }, ["points", "quiz", "riddle", "math"].map((x) => h("a", { class: "tab" + (g === x ? " on" : ""), href: "#/leaderboard/" + x }, t("lb_" + x)))));
  const tbl = h("div"); root.append(tbl);
  api("GET", "/api/leaderboard?game=" + g).then(({ items }) => tbl.replaceChildren(items.length ? h("table", { class: "tbl" }, items.map((r, i) => h("tr", {}, h("td", {}, "#" + (i + 1)), h("td", {}, h("a", { href: "#/u/" + r.username }, "@" + r.username)), h("td", {}, String(r.score))))) : h("p", { class: "muted" }, t("empty")))).catch((e) => tbl.replaceChildren(h("div", { class: "notice bad" }, errText(e)))); return root;
}
export function daily() {
  if (!state.me) return needLogin(); const root = h("div", { class: "stack" });
  const links = { quiz: "#/t/quiz", riddle: "#/t/riddle", math: "#/t/mathsprint" };
  Promise.all([api("GET", "/api/daily"), api("GET", "/api/achievements")]).then(([d, a]) => root.replaceChildren(box(h("h2", {}, t("daily_tasks")), d.tasks.map((x) => h("div", { class: "item" + (x.done ? " done" : "") }, h("span", { class: "t" }, (x.done ? icon("check", 14) : ""), " ", t("dt_" + x.task)), x.done ? null : h("a", { class: "btn sm", href: links[x.task] }, t("start"))))), box(h("h2", {}, `${t("achievements")} · ${a.points} ${t("points")}`), h("div", { class: "grid" }, Object.entries(a.catalog).map(([k, v]) => { const e = a.earned.find((x) => x.code === k); return h("div", { class: "card" }, h("div", { class: "big" }, icon(e ? "trophy" : "lock", 28)), h("b", {}, v[state.lang]), e ? h("p", { class: "muted small" }, fmtDate(e.at)) : null); }))))).catch((e) => root.replaceChildren(h("div", { class: "notice bad" }, errText(e)))); return root;
}

// ---------- Auth ----------
let tsLoaded = false;
function turnstile(holder) {
  const key = state.cfg.turnstileSiteKey; const tok = { v: "" }; if (!key) return tok;
  const render = () => window.turnstile.render(holder, { sitekey: key, callback: (v) => { tok.v = v; } });
  if (window.turnstile) render(); else if (!tsLoaded) { tsLoaded = true; const s = h("script", { src: "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit", async: true }); s.onload = render; document.head.append(s); } else setTimeout(() => window.turnstile && render(), 800);
  return tok;
}
export function authForm(mode) {
  const email = h("input", { type: "email", autocomplete: "email", required: true }), pw = h("input", { type: "password", autocomplete: mode === "login" ? "current-password" : "new-password", minlength: "10" });
  const terms = h("input", { type: "checkbox" }), msg = h("div"), holder = h("div"); const tok = mode === "register" ? turnstile(holder) : { v: "" };
  const submit = btn(t(mode), null); submit.type = "submit";
  const tabs = h("div", { class: "tabs2", role: "tablist" }, h("a", { href: "#/login", class: mode === "login" ? "on" : "", role: "tab" }, t("login")), h("a", { href: "#/register", class: mode === "register" ? "on" : "", role: "tab" }, t("register")));
  const form = h("form", { class: "stack", novalidate: true }, h("h2", {}, t("auth_sub_" + mode)), field(t("email"), email), field(t("password"), pw, mode === "register" ? t("pw_rule") : null),
    mode === "register" ? h("label", { class: "row" }, terms, h("span", { class: "small" }, t("accept_terms_a"), " ", h("a", { href: "/terms.html", target: "_blank", rel: "noopener" }, t("terms")), " ", t("and"), " ", h("a", { href: "/privacy.html", target: "_blank", rel: "noopener" }, t("privacy")))) : null, holder, msg, submit,
    h("p", { class: "small" }, mode === "login" ? [h("a", { href: "#/register" }, t("no_account")), " · ", h("a", { href: "#/forgot" }, t("forgot"))] : h("a", { href: "#/login" }, t("have_account"))));
  form.addEventListener("submit", busy(submit, async (e) => {
    e.preventDefault(); msg.replaceChildren();
    try { const body = { email: email.value, password: pw.value }; if (mode === "register") Object.assign(body, { accept_terms: terms.checked, lang: state.lang, turnstile: tok.v }); await api("POST", "/api/auth/" + mode, body); await refreshMe(); go("/"); }
    catch (er) { msg.append(h("div", { class: "notice bad" }, errText(er))); }
  }));
  return h("div", { class: "auth-wrap" }, phoneArt(), h("div", { class: "auth card" }, tabs, form));
}
export function adminStats() {
  const root = h("div", { class: "stack" }, h("h1", {}, t("admin_stats")));
  if (!state.me?.user?.is_admin) return h("div", { class: "notice bad" }, t("admin_only"));
  api("GET", "/api/admin/stats").then((d) => {
    const kp = (l, v) => h("div", { class: "kpi" }, h("span", {}, l), h("b", {}, String(v)));
    const row = (k) => { const max = Math.max(1, ...d.series[k]); return h("div", { class: "card stack" }, h("div", { class: "row between" }, h("b", {}, t("st_" + k)), h("b", {}, String(d.totals30[k]))), h("div", { class: "spark", role: "img", "aria-label": t("st_" + k) }, d.series[k].map((n, i) => { const b = h("i", { title: d.days[i] + ": " + n }); b.style.height = Math.max(2, Math.round((n / max) * 100)) + "%"; return b; }))); };
    root.append(h("div", { class: "kpis" }, kp(t("st_users"), d.live.users), kp(t("st_active_plus"), d.live.plus), kp(t("st_active_pro"), d.live.pro), kp(t("st_gens"), d.live.generations)), h("h2", {}, t("st_30")), ["visit", "signup", "sub_plus", "sub_pro", "credits"].map(row), h("p", { class: "muted small" }, t("st_note") + (d.tracking_since ? " " + d.tracking_since : "")));
  }).catch((e) => root.append(h("div", { class: "notice bad" }, errText(e)))).finally(() => root.append(supportInbox()));
  return root;
}
export function forgot() {
  if (!state.cfg.features.mail) return h("div", { class: "notice warn" }, t("mail_unavailable"));
  const email = h("input", { type: "email" }), msg = h("div"); const b = btn(t("send_link"), null);
  b.addEventListener("click", busy(b, async () => { try { await api("POST", "/api/auth/forgot", { email: email.value }); msg.replaceChildren(h("div", { class: "notice ok" }, t("forgot_sent"))); } catch (e) { msg.replaceChildren(h("div", { class: "notice bad" }, errText(e))); } }));
  return box(h("h2", {}, t("forgot")), field(t("email"), email), b, msg);
}
export function resetForm(token) {
  const pw = h("input", { type: "password", autocomplete: "new-password" }), msg = h("div"); const b = btn(t("set_password"), null);
  b.addEventListener("click", busy(b, async () => { try { await api("POST", "/api/auth/reset", { token, password: pw.value }); msg.replaceChildren(h("div", { class: "notice ok" }, t("reset_done"), " ", h("a", { href: "#/login" }, t("login")))); } catch (e) { msg.replaceChildren(h("div", { class: "notice bad" }, errText(e))); } }));
  return box(h("h2", {}, t("set_password")), field(t("password"), pw, t("pw_rule")), b, msg);
}
export function verify(token) {
  const root = box(h("p", {}, t("loading"))); api("POST", "/api/auth/verify", { token }).then(() => root.replaceChildren(h("div", { class: "notice ok" }, t("verified")))).catch((e) => root.replaceChildren(h("div", { class: "notice bad" }, errText(e)))); return root;
}

// ---------- Pricing / account ----------
const price = (k) => state.cfg.priceLabels[k] || "—";
export function pricing() {
  const cfg = state.cfg, cur = state.me ? tier() : null; const info = []; const YK = cfg.yookassa;
  const consent = h("input", { type: "checkbox", "data-c": "1" });
  const needConsent = () => { if (consent.checked) return false; toast(t("e_consent_required")); consent.focus(); return true; };
  const consentBox = state.me ? h("label", { class: "notice row" }, consent, h("span", {}, t("consent_pre"), " ", h("a", { href: "/offer.html", target: "_blank", rel: "noopener" }, t("offer")), " ", t("consent_post"))) : null;
  const planCard = (id) => {
    const L = cfg.tiers[id]; const feats = [`${L.credits} ${t("credits_month")}`, `${t("input_up_to")} ${L.maxInput} ${t("chars")}`, `${t("saved_projects")}: ${L.maxDocs}`, id === "free" ? t("feat_free_tools") : t("feat_tools_" + id), L.ads ? t("feat_ads") : t("feat_noads")];
    const action = !state.me ? h("a", { class: "btn", href: "#/register" }, t("get_started")) : id === "free" ? (cur === "free" ? h("span", { class: "badge" }, t("current")) : null) : cur === id ? h("span", { class: "badge " + id }, t("current")) : YK ? null : (() => { const b = btn(cur === "free" ? t("upgrade") : t("switch_plan"), null); b.disabled = !cfg.billingEnabled; b.addEventListener("click", busy(b, async () => { if (needConsent()) return; try { const r = await api("POST", cur === "free" ? "/api/billing/checkout" : "/api/billing/change", { plan: id, consent: true }); if (r.url) location.href = r.url; else { toast(t("plan_change_pending")); } } catch (e) { toast(errText(e)); } })); return b; })();
    return h("div", { class: "card plan stack" + (cur === id ? " cur" : "") }, h("h3", {}, id.toUpperCase()), h("div", { class: "price" }, id === "free" ? (YK ? "0 ₽" : "€0") : (YK ? YK.prices[id] + " ₽" : price(id)), h("small", {}, id === "free" ? "" : " / " + t("month"))), h("ul", {}, feats.map((f) => h("li", {}, f))), action);
  };
  const credits = YK ? null : h("div", { class: "card stack" }, h("h3", {}, t("credits_pack")), h("div", { class: "price" }, price("credits100")), h("p", { class: "muted" }, t("credits_pack_desc")), (() => { const b = btn(t("buy"), null); b.disabled = !state.me || !cfg.billingEnabled; b.addEventListener("click", busy(b, async () => { if (needConsent()) return; try { location.href = (await api("POST", "/api/billing/credits", { consent: true })).url; } catch (e) { toast(errText(e)); } })); return b; })());
  const rub = (() => {
    const y = cfg.yookassa; if (!y) return null;
    const planSel = select(["plus", "pro"], "plus", (x) => x.toUpperCase()), monSel = select(y.months.map(String), "1", (m) => t("yk_months", Number(m)));
    const total = () => y.prices[planSel.value] * y.paid[monSel.value], priceEl = h("div", { class: "price" });
    const upd = () => { priceEl.textContent = total() + " ₽"; }; planSel.addEventListener("change", upd); monSel.addEventListener("change", upd); upd();
    const pay = (getBody) => async (ev) => {
      if (!state.me) { location.hash = "#/login"; return; }
      if (needConsent()) return;
      const b = ev.currentTarget; if (b.disabled) return; b.disabled = true;
      try { location.href = (await api("POST", "/api/billing/yookassa/checkout", { ...getBody(), consent: true })).url; } catch (e) { toast(errText(e)); b.disabled = false; }
    };
    const b1 = btn(t("yk_pay"), pay(() => ({ kind: "plan", plan: planSel.value, months: Number(monSel.value) }))), b2 = btn(t("yk_credits", y.prices.credits), pay(() => ({ kind: "credits" })), "btn ghost");
    return h("div", { class: "card stack" }, h("h3", {}, t("yk_title")), h("p", { class: "muted" }, t("yk_desc")), h("div", { class: "row" }, field(t("yk_plan"), planSel), field(t("yk_period"), monSel)), priceEl, h("div", { class: "row" }, b1, b2));
  })();
  return h("div", { class: "stack" }, consentBox, (!cfg.billingEnabled && !YK) ? h("div", { class: "notice warn" }, t("billing_unavailable")) : YK ? null : h("div", { class: "notice" }, t("test_mode_note")), h("div", { class: "plans" }, ["free", "plus", "pro"].map(planCard)), credits, rub, h("div", { class: "card stack" }, h("h3", {}, t("enterprise")), h("p", { class: "muted" }, t("enterprise_desc")), h("a", { class: "btn ghost", href: "#/enterprise" }, t("contact_sales"))), h("p", { class: "muted small" }, t("vat_note")));
}
export function support() {
  const email = h("input", { type: "email", maxlength: "254", value: state.me?.user?.email || "" }), msg = h("textarea", { maxlength: "2000" });
  const res = h("div"), holder = h("div"), tok = turnstile(holder); const b = btn(t("send"), null);
  b.addEventListener("click", busy(b, async () => { try { await api("POST", "/api/support", { email: email.value, message: msg.value, turnstile: tok.v }); msg.value = ""; res.replaceChildren(h("div", { class: "notice ok" }, t("support_sent"))); } catch (e) { res.replaceChildren(h("div", { class: "notice bad" }, errText(e))); } }));
  return box(h("h2", {}, t("support")), h("p", { class: "muted" }, t("support_desc")), field(t("support_email"), email), field(t("message"), msg), holder, b, res,
    h("p", { class: "muted small" }, t("support_mail") + " ", h("a", { href: "mailto:daysayprod@gmail.com" }, "daysayprod@gmail.com"), ". ", h("a", { href: "/privacy.html" }, t("privacy"))));
}
function supportInbox() {
  const list = h("div", { class: "stack" });
  const load = () => api("GET", "/api/admin/support").then(({ items }) => list.replaceChildren(items.length ? items.map((m) => h("div", { class: "card stack" },
    h("div", { class: "row between" }, h("a", { href: "mailto:" + encodeURIComponent(m.email).replace("%40", "@") }, m.email), h("span", { class: "muted small" }, fmtDate(m.created_at))),
    h("p", { class: "pbody" }, m.message),
    m.done ? h("span", { class: "badge" }, t("support_done")) : btn(t("support_mark"), async () => { try { await api("POST", `/api/admin/support/${m.id}/done`, {}); load(); } catch (e) { toast(errText(e)); } }, "btn ghost sm"))) : h("p", { class: "muted" }, t("empty")))).catch((e) => list.replaceChildren(h("div", { class: "notice bad" }, errText(e))));
  load(); return h("div", { class: "stack" }, h("h2", {}, t("support_inbox")), list);
}
export function enterprise() {
  const f = { name: h("input", { maxlength: "100" }), email: h("input", { type: "email" }), company: h("input", { maxlength: "150" }), size: h("input", { maxlength: "30" }), msg: h("textarea", { maxlength: "1500" }) }; const res = h("div"), holder = h("div"), tok = turnstile(holder); const b = btn(t("send"), null);
  b.addEventListener("click", busy(b, async () => { try { await api("POST", "/api/leads", { name: f.name.value, email: f.email.value, company: f.company.value, team_size: f.size.value, message: f.msg.value, turnstile: tok.v }); res.replaceChildren(h("div", { class: "notice ok" }, t("lead_sent"))); } catch (e) { res.replaceChildren(h("div", { class: "notice bad" }, errText(e))); } }));
  return box(h("h2", {}, t("enterprise")), h("p", { class: "muted" }, t("enterprise_desc")), field(t("r_name"), f.name), field(t("email"), f.email), field(t("company"), f.company), field(t("team_size"), f.size), field(t("message"), f.msg), holder, b, res);
}
export function account() {
  if (!state.me) return needLogin(); const me = state.me, u = me.user, root = h("div", { class: "stack" });
  const used = me.usage.credits_used, cap = me.limits.credits; const bar = h("div", { class: "bar" }, h("i")); bar.firstChild.style.width = Math.min(100, Math.round(used / cap * 100)) + "%";
  const sub = h("div", { class: "card stack" }, h("div", { class: "row between" }, h("h2", {}, t("subscription")), h("span", { class: "badge " + me.effectiveTier }, me.effectiveTier.toUpperCase())), bar, h("p", { class: "muted" }, `${used} / ${cap} ${t("credits_used")} · ${t("bonus")}: ${u.bonus_credits}`),
    u.current_period_end && me.effectiveTier !== "free" ? h("p", { class: "muted small" }, `${u.cancel_at_period_end ? t("ends_on") : t("renews_on")}: ${fmtDate(u.current_period_end)}`) : null,
    h("div", { class: "row" }, h("a", { class: "btn", href: "#/pricing" }, t("see_plans")), u.has_billing ? btn(t("manage_billing"), async () => { try { location.href = (await api("POST", "/api/billing/portal", {})).url; } catch (e) { toast(errText(e)); } }, "btn ghost") : null, me.effectiveTier !== "free" && u.has_billing ? (u.cancel_at_period_end ? btn(t("resume_sub"), async () => { try { await api("POST", "/api/billing/resume", {}); toast(t("plan_change_pending")); } catch (e) { toast(errText(e)); } }, "btn ghost") : btn(t("cancel_sub"), async () => { if (confirm(t("cancel_confirm"))) try { await api("POST", "/api/billing/cancel", {}); toast(t("plan_change_pending")); } catch (e) { toast(errText(e)); } }, "btn danger")) : null));
  const inv = h("div", { class: "card stack" }, h("h2", {}, t("payments")), h("p", { class: "muted" }, t("loading")));
  api("GET", "/api/billing/invoices").then(({ items }) => inv.replaceChildren(h("h2", {}, t("payments")), items.length ? h("table", { class: "tbl" }, items.map((i) => h("tr", {}, h("td", {}, fmtDate(i.created)), h("td", {}, `${(i.amount / 100).toFixed(2)} ${String(i.currency).toUpperCase()}`), h("td", {}, i.status), h("td", {}, i.url ? h("a", { href: i.url, target: "_blank", rel: "noopener noreferrer" }, t("invoice")) : "")))) : h("p", { class: "muted" }, t("no_payments")))).catch(() => inv.replaceChildren(h("h2", {}, t("payments")), h("p", { class: "muted" }, t("no_payments"))));
  const f = { username: h("input", { value: u.username || "", maxlength: "20", autocomplete: "off" }), bio: h("input", { value: u.bio || "", maxlength: "160" }), interests: h("input", { value: u.interests || "", maxlength: "200" }), lang: select(["en", "ru"], state.lang, (l) => (l === "en" ? "English" : "Русский")) };
  const saveP = btn(t("save"), null); saveP.addEventListener("click", busy(saveP, async () => { try { await api("PATCH", "/api/me", { lang: f.lang.value, username: f.username.value || undefined, bio: f.bio.value, interests: f.interests.value }); toast(t("saved")); await refreshMe(); location.reload(); } catch (e) { toast(errText(e)); } }));
  const prof = box(h("h2", {}, t("profile")), h("p", { class: "muted" }, u.email + (u.email_verified ? " ✓" : " · " + t("unverified"))), state.cfg.features.mail && !u.email_verified ? btn(t("resend_verify"), async () => { try { await api("POST", "/api/auth/resend", {}); toast(t("forgot_sent")); } catch (e) { toast(errText(e)); } }, "btn ghost sm") : null,
    field(t("username"), f.username, t("username_hint")), field(t("bio"), f.bio), field(t("interests"), f.interests, t("interests_hint")), field(t("language"), f.lang), saveP);
  const hist = h("div", { class: "card stack" }, h("h2", {}, t("history")));
  api("GET", "/api/history").then(({ items }) => hist.append(items.length ? items.slice(0, 15).map((x) => h("div", { class: "item" }, h("span", { class: "t" }, h("b", {}, t("tool_" + x.tool)), " — ", x.input.topic), h("span", { class: "muted small" }, fmtDate(x.created_at)), btn(icon("trash", 16), async () => { await api("DELETE", "/api/history/" + x.id); go("/account"); location.reload(); }, "btn ghost sm", { "aria-label": t("delete") }))) : h("p", { class: "muted" }, t("empty")))).catch(() => {});
  const cp = h("input", { type: "password", autocomplete: "current-password" }), np = h("input", { type: "password", autocomplete: "new-password" });
  const sec = box(h("h2", {}, t("security")), field(t("current_password"), cp), field(t("new_password"), np, t("pw_rule")), btn(t("change_password"), async () => { try { await api("POST", "/api/me/password", { current: cp.value, password: np.value }); toast(t("saved")); cp.value = np.value = ""; } catch (e) { toast(errText(e)); } }, "btn ghost"));
  const dp = h("input", { type: "password", autocomplete: "current-password" });
  const data = box(h("h2", {}, t("your_data")), h("p", { class: "muted small" }, t("data_desc")), h("div", { class: "row" }, btn(t("export_data"), async () => { try { const r = await fetch("/api/me/export", { credentials: "same-origin" }); download("lifehub-export.json", await r.text(), "application/json"); } catch { toast(t("e_generic")); } }, "btn ghost")), field(t("delete_account_pw"), dp), btn(t("delete_account"), async () => { if (!confirm(t("delete_confirm"))) return; try { await api("DELETE", "/api/me", { password: dp.value }); state.me = null; go("/"); location.reload(); } catch (e) { toast(errText(e)); } }, "btn danger"));
  const nState = h("p", { class: "muted small" }), nBtn = btn("", null, "btn");
  const nPaint = () => { const on = NF.isOn(); nBtn.textContent = on ? t("notif_off") : t("notif_on"); nState.textContent = !NF.supported() ? t("notif_unsupported") : (typeof Notification !== "undefined" && Notification.permission === "denied" ? t("notif_denied") : t("notif_hint")); nBtn.disabled = !NF.supported(); };
  nBtn.addEventListener("click", async () => { await NF.setOn(!NF.isOn()); nPaint(); }); nPaint();
  const notif = h("div", { class: "card stack" }, h("h2", {}, icon("bell"), " ", t("notifications")), nState, nBtn);
  const adm = u.is_admin ? h("div", { class: "card stack" }, h("h2", {}, icon("dashboard"), " ", t("admin_stats")), h("a", { class: "btn", href: "#/admin" }, t("admin_open"))) : null;
  const help = h("a", { class: "btn ghost", href: "#/support" }, t("support"));
  root.append(sub, help, notif, adm, inv, prof, hist, sec, data, btn(t("logout"), async () => { await api("POST", "/api/auth/logout", {}); state.me = null; go("/"); location.reload(); }, "btn ghost")); return root;
}
