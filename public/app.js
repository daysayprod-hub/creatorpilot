"use strict";
(() => {
const I = window.I18N;
const PLATFORMS = ["TikTok", "YouTube Shorts", "Instagram Reels", "YouTube", "LinkedIn", "Blog", "Other"];
const NAV = ["dashboard", "ideas", "script", "titles", "hashtags", "plan", "planner", "analytics", "history", "account"];
const TOOLS = ["ideas", "script", "titles", "hashtags", "plan"];
const STATUSES = ["idea", "draft", "ready", "posted"];
const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
let lang = lsGet("cpLang") || ((navigator.language || "en").toLowerCase().startsWith("ru") ? "ru" : "en");
const t = (k, n) => String(I[lang][k] ?? I.en[k] ?? k).replace("{n}", n);
const state = { me: null, cfg: null, page: "dashboard", turnstile: "" };
const root = document.getElementById("root");

// Safe DOM builder: text only goes through text nodes, never innerHTML.
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v === null || v === undefined) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (k === "value") el.value = v;
    else if (k === "checked" || k === "disabled" || k === "selected") el[k] = !!v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return el;
}
const $ = (sel, r = document) => r.querySelector(sel);

async function api(method, path, body) {
  const opts = { method, credentials: "same-origin", headers: {} };
  if (body !== undefined) { opts.headers["Content-Type"] = "application/json"; opts.body = JSON.stringify(body); }
  let r;
  try { r = await fetch(path, opts); } catch { throw { code: "generic", status: 0 }; }
  let j = null; try { j = await r.json(); } catch {}
  if (!r.ok) {
    if (r.status === 401 && state.me && path !== "/api/auth/login") { state.me = null; render(); }
    throw { code: (j && j.error) || "generic", status: r.status };
  }
  return j;
}
const errText = (e) => t("e_" + (e && e.code)) === "e_" + (e && e.code) ? t("e_generic") : t("e_" + e.code);
let toastTimer;
function toast(msg) {
  document.querySelectorAll(".toast").forEach((x) => x.remove());
  const el = h("div", { class: "toast", role: "status" }, msg); document.body.append(el);
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.remove(), 3500);
}
function download(name, text) {
  const a = h("a", { href: URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" })), download: name });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
async function copy(text) { try { await navigator.clipboard.writeText(text); toast(t("copied")); } catch { toast(text.slice(0, 80)); } }
const fmtDate = (ts) => (ts ? new Date(ts * 1000).toLocaleDateString(lang === "ru" ? "ru-RU" : "en-GB") : "—");
const plan = () => (state.me ? state.me.effectivePlan : "free");
const limits = () => state.me.limits;

async function refreshMe() { state.me = await api("GET", "/api/me"); }

// ---------- Auth ----------
function renderAuth() {
  let mode = "login";
  const err = h("div", { class: "err", role: "alert" });
  const email = h("input", { class: "field", type: "email", autocomplete: "email", required: true, maxlength: 254 });
  const pw = h("input", { class: "field", type: "password", required: true, minlength: 10, maxlength: 128 });
  const accept = h("input", { type: "checkbox", id: "accept" });
  const termsRow = h("label", { class: "check hidden", for: "accept" }, accept, h("span", null, t("terms1"), h("a", { href: "/terms.html", target: "_blank", rel: "noopener" }, t("terms2")), t("terms3"), h("a", { href: "/privacy.html", target: "_blank", rel: "noopener" }, t("terms4"))));
  const tsBox = h("div");
  const submit = h("button", { class: "btn", type: "submit" }, t("login"));
  const tabs = ["login", "register"].map((m) => h("button", { type: "button", class: m === mode ? "active" : "", onclick: () => { mode = m; sync(); } }, t(m)));
  function sync() {
    tabs.forEach((b, i) => b.classList.toggle("active", ["login", "register"][i] === mode));
    submit.textContent = t(mode); termsRow.classList.toggle("hidden", mode !== "register"); err.textContent = "";
    pw.autocomplete = mode === "login" ? "current-password" : "new-password";
  }
  const form = h("form", { class: "formgrid", onsubmit: async (e) => {
    e.preventDefault(); err.textContent = ""; submit.disabled = true;
    try {
      const body = { email: email.value, password: pw.value, lang };
      if (mode === "register") { body.accept_terms = accept.checked; body.turnstile = state.turnstile; }
      await api("POST", "/api/auth/" + mode, body);
      await refreshMe(); state.page = "dashboard"; render();
    } catch (x) { err.textContent = errText(x); if (window.turnstile && state.cfg.turnstileSiteKey) try { window.turnstile.reset(); state.turnstile = ""; } catch {} }
    finally { submit.disabled = false; }
  } },
    h("div", { class: "fieldwrap full" }, h("label", null, t("email")), email),
    h("div", { class: "fieldwrap full" }, h("label", null, t("password")), pw),
    h("div", { class: "full" }, termsRow), h("div", { class: "full" }, tsBox), h("div", { class: "full" }, submit));
  const langSel = langSelect();
  root.replaceChildren(h("div", { class: "authwrap" }, h("div", { class: "card authcard" },
    h("div", { class: "row between" }, h("div", { class: "brand" }, h("div", { class: "logo" }, "✦"), h("div", null, h("strong", null, t("app")), h("small", null, t("tagline")))), langSel),
    h("p", { class: "muted" }, t("authSub")), h("div", { class: "tabs" }, tabs), form, err, legalFooter())));
  sync();
  if (state.cfg && state.cfg.turnstileSiteKey) loadTurnstile(tsBox);
}
function loadTurnstile(box) {
  const mount = () => { if (window.turnstile) window.turnstile.render(box, { sitekey: state.cfg.turnstileSiteKey, callback: (tok) => { state.turnstile = tok; } }); };
  if (window.turnstile) return mount();
  const s = h("script", { src: "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit", async: true }); s.onload = mount; document.head.append(s);
}
function langSelect() {
  return h("select", { class: "select", "aria-label": t("language"), onchange: async (e) => {
    lang = e.target.value; lsSet("cpLang", lang); document.documentElement.lang = lang;
    if (state.me) { try { await api("PATCH", "/api/me", { lang }); } catch {} }
    render();
  } }, h("option", { value: "en", selected: lang === "en" }, "English"), h("option", { value: "ru", selected: lang === "ru" }, "Русский"));
}
function legalFooter() {
  return h("footer", { class: "foot" }, h("a", { href: "/impressum.html" }, t("footImp")), h("a", { href: "/privacy.html" }, t("footPriv")), h("a", { href: "/terms.html" }, t("footTerms")), h("a", { href: "/cancellation.html" }, t("footCancel")));
}

// ---------- Shell ----------
function render() {
  document.documentElement.lang = lang;
  if (!state.me) return renderAuth();
  const nav = h("nav", { class: "nav" }, NAV.map((p) => h("button", { class: p === state.page ? "active" : "", onclick: () => { state.page = p; render(); window.scrollTo(0, 0); } }, t(p))));
  const main = h("main", { class: "main" },
    h("div", { class: "topbar" }, h("div", { class: "crumb" }, t(state.page)), h("div", { class: "top-actions" }, h("span", { class: "badge " + plan() }, plan()), langSelect(), h("button", { class: "btn ghost small", onclick: logout }, t("logout")))));
  const view = h("div");
  main.append(view, legalFooter());
  root.replaceChildren(h("div", { class: "app" }, h("aside", { class: "sidebar" }, h("div", { class: "brand" }, h("div", { class: "logo" }, "✦"), h("div", null, h("strong", null, t("app")), h("small", null, t("tagline")))), h("div", null, h("div", { class: "navlabel" }, t("workspace")), nav)), main));
  const act = $(".nav button.active"); if (act && act.scrollIntoView) act.scrollIntoView({ inline: "center", block: "nearest" });
  const p = state.page;
  if (p === "dashboard") dashboardView(view);
  else if (TOOLS.includes(p)) toolView(view, p);
  else if (p === "planner") plannerView(view);
  else if (p === "analytics") analyticsView(view);
  else if (p === "history") historyView(view);
  else accountView(view);
}
async function logout() { try { await api("POST", "/api/auth/logout", {}); } catch {} state.me = null; render(); }
const hero = (title, sub) => h("div", { class: "hero" }, h("div", null, h("h1", null, title), sub ? h("p", null, sub) : null));
const field = (label, input) => h("div", { class: "fieldwrap" }, h("label", null, label), input);
const sel = (id, options, value) => h("select", { class: "field", id }, options.map(([v, l]) => h("option", { value: v, selected: String(v) === String(value) }, l)));
const bar = (a, b) => h("div", { class: "bar" }, h("i", { style: null, "data-w": Math.min(100, Math.round((a / b) * 100)) }));

// ---------- Dashboard ----------
async function dashboardView(view) {
  const u = state.me.usage, L = limits();
  view.append(hero(t("welcome"), t("welcomeSub")));
  const stat = (label, val) => h("div", { class: "card span3" }, h("div", { class: "muted tiny" }, label), h("div", { class: "stat" }, h("div", { class: "num" }, val)));
  const grid = h("div", { class: "grid" }); view.append(grid);
  const statsRow = [stat(t("usedGen"), `${u.generations} / ${L.generations}`), stat(t("planned"), "…"), stat(t("views"), "…"), stat(t("saved"), "…")];
  grid.append(...statsRow);
  const recent = h("div", { class: "card span12" }, h("h3", null, t("recent")), h("div", { class: "muted tiny" }, t("loading"))); grid.append(recent);
  try {
    const [posts, metrics, hist] = await Promise.all([api("GET", "/api/posts"), api("GET", "/api/metrics"), api("GET", "/api/history")]);
    statsRow[1].lastChild.firstChild.textContent = posts.items.length;
    statsRow[2].lastChild.firstChild.textContent = metrics.items.reduce((a, m) => a + m.views, 0).toLocaleString();
    statsRow[3].lastChild.firstChild.textContent = hist.items.length;
    recent.replaceChildren(h("h3", null, t("recent")), hist.items.length ? hist.items.slice(0, 5).map((x) => h("div", { class: "idea" }, h("strong", null, t(x.tool)), h("p", null, `${x.input.topic} · ${fmtDate(x.created_at)}`))) : h("div", { class: "empty" }, t("nothing")));
  } catch (e) { recent.append(h("div", { class: "err" }, errText(e))); }
}

// ---------- AI tools ----------
function toolFields(tool) {
  const L = limits(), plat = sel("platform", PLATFORMS.map((p) => [p, p]), "TikTok");
  const topic = h("input", { class: "field", id: "topic", maxlength: 300, required: true });
  const rng = (max, step = 1, min = 3) => { const a = []; for (let i = min; i <= max; i += step) a.push([i, i]); return a; };
  const f = { topic: field(t("topic"), topic), platform: field(t("platform"), plat) };
  if (tool === "ideas") {
    f.format = field(t("format"), sel("format", ["story", "list", "howto", "myth", "opinion"].map((x) => [x, t("f_" + x)]), "story"));
    f.audience = field(t("audience"), h("input", { class: "field", id: "audience", maxlength: 150 }));
    f.count = field(t("count"), sel("count", rng(L.maxIdeas, 1, 3).filter(([v]) => [3, 5, 8, 10, 12, 15].includes(v) || v === L.maxIdeas), Math.min(5, L.maxIdeas)));
  } else if (tool === "script") {
    f.duration = field(t("duration"), sel("duration", [30, 60, 90, 180].filter((d) => d <= L.maxScript).map((d) => [d, `${d} ${t("sec")}`]), 60));
    f.tone = field(t("tone"), sel("tone", ["dynamic", "educational", "dramatic", "friendly"].map((x) => [x, t("tn_" + x)]), "dynamic"));
    f.goal = field(t("goal"), sel("goal", ["engage", "teach", "story", "sell"].map((x) => [x, t("g_" + x)]), "engage"));
  } else if (tool === "titles") f.count = field(t("count"), sel("count", [[3, 3], [6, 6], [10, 10]], 6));
  else if (tool === "hashtags") f.count = field(t("count"), sel("count", [[10, 10], [15, 15], [20, 20], [30, 30]], 15));
  else if (tool === "plan") {
    f.days = field(t("days"), sel("days", [7, 14, 30].filter((d) => d <= L.maxPlanDays).map((d) => [d, d]), 7));
    f.perWeek = field(t("perWeek"), sel("perWeek", [1, 2, 3, 4, 5, 7].map((x) => [x, x]), 3));
  }
  return f;
}
function toolView(view, tool) {
  view.append(hero(t(tool)));
  if (!limits().tools.includes(tool)) {
    view.append(h("div", { class: "card" }, h("p", null, t("lockedTool")), h("button", { class: "btn", onclick: () => { state.page = "account"; render(); } }, t("upgrade")))); return;
  }
  const f = toolFields(tool), out = h("div", { class: "empty" }, t("empty")), err = h("div", { class: "err", role: "alert" });
  const btn = h("button", { class: "btn", type: "submit" }, t("generate"));
  const form = h("form", { class: "formgrid", onsubmit: async (e) => {
    e.preventDefault(); err.textContent = ""; btn.disabled = true; btn.textContent = t("generating");
    const body = { language: lang };
    for (const [k, w] of Object.entries(f)) { const el = w.querySelector("input,select"); body[k] = ["count", "duration", "days", "perWeek"].includes(k) ? Number(el.value) : el.value; }
    try {
      const r = await api("POST", "/api/ai/" + tool, body);
      state.me.usage = r.usage; out.className = ""; out.replaceChildren(renderResult(tool, r, body.topic, body.platform));
    } catch (x) { err.textContent = errText(x); }
    finally { btn.disabled = false; btn.textContent = t("generate"); }
  } }, Object.values(f).map((w, i) => (i === 0 ? Object.assign(w, { className: "fieldwrap full" }) : w)), h("div", { class: "full" }, btn), h("div", { class: "full" }, err));
  view.append(h("div", { class: "grid" }, h("div", { class: "card span5" }, form, h("p", { class: "muted tiny" }, `${state.me.usage.generations}/${limits().generations} ${t("usedGen")}`)), h("div", { class: "card span7" }, h("h3", null, t("results")), out)));
}
const todayPlus = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
async function savePost(p) { try { await api("POST", "/api/posts", p); toast(t("added")); } catch (e) { toast(errText(e)); } }
function renderResult(tool, r, topic, platform) {
  if (tool === "ideas") return h("div", null, r.ideas.map((x, i) => h("div", { class: "idea" }, h("strong", null, `${i + 1}. ${x.title}`), h("p", null, x.hook), h("div", { class: "actions" }, h("button", { class: "btn ghost small", onclick: () => copy(`${x.title}\n${x.hook}`) }, t("copy")), h("button", { class: "btn secondary small", onclick: () => savePost({ title: x.title, platform, status: "idea", body: x.hook }) }, t("toPlanner"))))));
  if (tool === "script") return h("div", null, h("div", { class: "output" }, r.script), h("div", { class: "actions" }, h("button", { class: "btn ghost small", onclick: () => copy(r.script) }, t("copy")), h("button", { class: "btn ghost small", onclick: () => download("creatorpilot-script.txt", r.script) }, t("download")), h("button", { class: "btn secondary small", onclick: () => savePost({ title: topic, platform, status: "draft", body: r.script }) }, t("toPlanner"))));
  if (tool === "titles") return h("div", null, r.items.map((x) => h("div", { class: "idea" }, h("strong", null, x.title), h("p", null, x.description), h("div", { class: "actions" }, h("button", { class: "btn ghost small", onclick: () => copy(`${x.title}\n\n${x.description}`) }, t("copy"))))));
  if (tool === "hashtags") return h("div", null, h("div", { class: "chips" }, r.hashtags.map((x) => h("span", { class: "chip" }, x))), h("div", { class: "actions" }, h("button", { class: "btn ghost small", onclick: () => copy(r.hashtags.join(" ")) }, t("copyAll"))));
  if (tool === "plan") return h("div", null, r.plan.map((x) => h("div", { class: "idea" }, h("div", { class: "day" }, `${t("days").toUpperCase()} ${x.day} · ${x.format}`), h("strong", null, x.title), h("p", null, x.hook))), h("div", { class: "actions" }, h("button", { class: "btn secondary small", onclick: async () => { for (const x of r.plan) await savePost({ title: x.title, platform, status: "idea", planned_date: todayPlus(x.day - 1), body: x.hook }); } }, t("addAll"))));
  return h("div");
}

// ---------- Planner ----------
async function plannerView(view) {
  view.append(hero(t("planner")));
  const list = h("div", { class: "empty" }, t("loading")), err = h("div", { class: "err" });
  const title = h("input", { class: "field", maxlength: 200, required: true }), date = h("input", { class: "field", type: "date" });
  const platf = sel("pp", PLATFORMS.map((p) => [p, p]), "TikTok"), status = sel("ps", STATUSES.map((s) => [s, t("s_" + s)]), "idea");
  const load = async () => {
    try {
      const { items } = await api("GET", "/api/posts");
      if (!items.length) { list.className = "empty"; list.replaceChildren(t("noPosts")); return; }
      list.className = "";
      list.replaceChildren(h("table", { class: "table" }, h("thead", null, h("tr", null, [t("ptitle"), t("platform"), t("date"), t("status"), ""].map((x) => h("th", null, x)))), h("tbody", null, items.map((p) => h("tr", null,
        h("td", null, p.title), h("td", null, p.platform || "—"), h("td", null, p.planned_date || "—"),
        h("td", null, h("select", { class: "select", onchange: async (e) => { try { await api("PATCH", "/api/posts/" + p.id, { status: e.target.value }); toast(t("saved_ok")); } catch (x) { toast(errText(x)); } } }, STATUSES.map((s) => h("option", { value: s, selected: s === p.status }, t("s_" + s))))),
        h("td", null, h("button", { class: "btn ghost small", onclick: async () => { await api("DELETE", "/api/posts/" + p.id); load(); } }, t("delete"))))))));
    } catch (e) { err.textContent = errText(e); }
  };
  view.append(h("div", { class: "card" }, h("form", { class: "formgrid", onsubmit: async (e) => { e.preventDefault(); err.textContent = ""; try { await api("POST", "/api/posts", { title: title.value, planned_date: date.value, platform: platf.value, status: status.value }); title.value = ""; load(); } catch (x) { err.textContent = errText(x); } } },
    field(t("ptitle"), title), field(t("date"), date), field(t("platform"), platf), field(t("status"), status), h("div", { class: "full" }, h("button", { class: "btn", type: "submit" }, t("add"))), h("div", { class: "full" }, err))), h("div", { class: "card mt" }, list));
  load();
}

// ---------- Analytics ----------
async function analyticsView(view) {
  view.append(hero(t("analytics"), t("analyticsNote")));
  const list = h("div", { class: "empty" }, t("loading")), sum = h("div", { class: "grid" }), err = h("div", { class: "err" });
  const num = (v = 0, max) => h("input", { class: "field", type: "number", min: 0, max, value: v });
  const name = h("input", { class: "field", maxlength: 200, required: true }), views = num(), likes = num(), comments = num(), ret = num(0, 100), platf = sel("mp", PLATFORMS.map((p) => [p, p]), "TikTok");
  const load = async () => {
    try {
      const { items } = await api("GET", "/api/metrics");
      const tv = items.reduce((a, m) => a + m.views, 0), best = items.slice().sort((a, b) => b.views - a.views)[0];
      sum.replaceChildren(...[[t("totalViews"), tv.toLocaleString()], [t("avgRet"), items.length ? (items.reduce((a, m) => a + m.retention, 0) / items.length).toFixed(1) + "%" : "—"], [t("best"), best ? best.name : "—"]].map(([l, v]) => h("div", { class: "card span4" }, h("div", { class: "muted tiny" }, l), h("div", { class: "num" }, v))));
      if (!items.length) { list.className = "empty"; list.replaceChildren(t("noMetrics")); return; }
      list.className = "";
      list.replaceChildren(h("table", { class: "table" }, h("thead", null, h("tr", null, [t("name"), t("platform"), t("views"), t("likes"), t("comments"), t("retention"), ""].map((x) => h("th", null, x)))), h("tbody", null, items.map((m) => h("tr", null, h("td", null, m.name), h("td", null, m.platform), h("td", null, m.views.toLocaleString()), h("td", null, m.likes), h("td", null, m.comments), h("td", null, m.retention + "%"), h("td", null, h("button", { class: "btn ghost small", onclick: async () => { await api("DELETE", "/api/metrics/" + m.id); load(); } }, t("delete"))))))));
    } catch (e) { err.textContent = errText(e); }
  };
  view.append(sum, h("div", { class: "card mt" }, h("form", { class: "formgrid", onsubmit: async (e) => { e.preventDefault(); err.textContent = ""; try { await api("POST", "/api/metrics", { name: name.value, platform: platf.value, views: Number(views.value), likes: Number(likes.value), comments: Number(comments.value), retention: Number(ret.value) }); name.value = ""; load(); toast(t("saved_ok")); } catch (x) { err.textContent = errText(x); } } },
    h("div", { class: "fieldwrap full" }, h("label", null, t("name")), name), field(t("platform"), platf), field(t("views"), views), field(t("likes"), likes), field(t("comments"), comments), field(t("retention"), ret), h("div", { class: "full" }, h("button", { class: "btn", type: "submit" }, t("save"))), h("div", { class: "full" }, err))), h("div", { class: "card mt" }, list));
  load();
}

// ---------- History ----------
async function historyView(view) {
  view.append(hero(t("history"), t("histNote")));
  const box = h("div", { class: "empty" }, t("loading")); view.append(box);
  try {
    const { items } = await api("GET", "/api/history");
    if (!items.length) { box.replaceChildren(t("histEmpty")); return; }
    box.className = ""; box.replaceChildren(...items.map((x) => h("div", { class: "card mt" }, h("div", { class: "cardhead" }, h("h3", null, `${t(x.tool)} — ${x.input.topic}`), h("span", { class: "muted tiny" }, new Date(x.created_at * 1000).toLocaleString(lang === "ru" ? "ru-RU" : "en-GB"))),
      renderResult(x.tool, x.output, x.input.topic, x.input.platform), h("div", { class: "actions" }, h("button", { class: "btn ghost small", onclick: async () => { await api("DELETE", "/api/history/" + x.id); render(); } }, t("delete"))))));
  } catch (e) { box.replaceChildren(errText(e)); }
}

// ---------- Account & billing ----------
async function pollMe(times = 8) { for (let i = 0; i < times; i++) { await new Promise((r) => setTimeout(r, 2000)); try { const before = plan() + state.me.user.cancel_at_period_end; await refreshMe(); if (plan() + state.me.user.cancel_at_period_end !== before) break; } catch { break; } } render(); }
function accountView(view) {
  const me = state.me, u = me.user, L = me.limits, cfg = state.cfg, subActive = ["active", "trialing"].includes(u.sub_status);
  view.append(hero(t("account"), u.email));
  const q = new URLSearchParams(location.search).get("checkout");
  if (q === "success") { view.append(h("div", { class: "notice" }, t("checkoutOk"))); pollMe(); history.replaceState(null, "", "/"); }
  if (q === "cancel") { view.append(h("div", { class: "notice" }, t("checkoutCancel"))); history.replaceState(null, "", "/"); }
  const use = (label, a, b) => h("div", { class: "mt" }, h("div", { class: "row between tiny muted" }, h("span", null, label), h("span", null, `${a.toLocaleString()} / ${b.toLocaleString()}`)), bar(a, b));
  view.append(h("div", { class: "card" }, h("div", { class: "row between" }, h("h3", null, t("current")), h("span", { class: "badge " + plan() }, plan())), use(t("usedGen"), me.usage.generations, L.generations),
    subActive ? h("p", { class: "muted tiny" }, `${u.cancel_at_period_end ? t("endsOn") : t("renewsOn")}: ${fmtDate(u.current_period_end)}`) : null));
  const billingBusy = async (fn) => { try { await fn(); } catch (e) { toast(errText(e)); } };
  const cards = ["free", "basic", "pro"].map((p) => {
    const c = cfg.plans[p], cur = plan() === p;
    const label = p === "free" ? "€0" : (cfg.priceLabels[p] || "—");
    let action = null;
    if (p !== "free") {
      if (!cfg.billingEnabled) action = h("button", { class: "btn small", disabled: true }, t("subscribe"));
      else if (!subActive) action = h("button", { class: "btn small", onclick: () => billingBusy(async () => { location.href = (await api("POST", "/api/billing/checkout", { plan: p })).url; }) }, t("subscribe"));
      else if (!cur) action = h("button", { class: "btn small", onclick: () => billingBusy(async () => { await api("POST", "/api/billing/change", { plan: p }); toast(t("loading")); pollMe(); }) }, t("switchTo"));
    }
    return h("div", { class: "plancard" + (cur ? " current" : "") }, h("h4", null, t(p)), h("div", { class: "price" }, label, p === "free" ? "" : h("span", { class: "muted tiny" }, " " + t("perMonth"))),
      h("ul", null, h("li", null, `${c.generations} ${t("feat_gen")}`), h("li", null, t("feat_ideas", c.maxIdeas)), h("li", null, t("feat_script", c.maxScript)), h("li", null, c.maxPlanDays ? t("feat_plan", c.maxPlanDays) : t("feat_noplan")), h("li", null, t("feat_posts", c.maxPosts))),
      cur ? h("button", { class: "btn ghost small", disabled: true }, t("currentBtn")) : action);
  });
  view.append(h("div", { class: "card mt" }, h("h3", null, t("plansTitle")), h("div", { class: "plans" }, cards), h("p", { class: "muted tiny" }, t("priceNote")), !cfg.billingEnabled ? h("div", { class: "notice" }, t("billingOff")) : null,
    h("div", { class: "actions" },
      u.has_billing && cfg.billingEnabled ? h("button", { class: "btn secondary small", onclick: () => billingBusy(async () => { location.href = (await api("POST", "/api/billing/portal", {})).url; }) }, t("manage")) : null,
      subActive && !u.cancel_at_period_end ? h("button", { class: "btn ghost small", onclick: () => confirm(t("cancelConfirm")) && billingBusy(async () => { await api("POST", "/api/billing/cancel", {}); pollMe(); }) }, t("cancelSub")) : null,
      subActive && u.cancel_at_period_end ? h("button", { class: "btn secondary small", onclick: () => billingBusy(async () => { await api("POST", "/api/billing/resume", {}); pollMe(); }) }, t("resume")) : null)));
  const cur = h("input", { class: "field", type: "password", autocomplete: "current-password", required: true, maxlength: 128 }), nw = h("input", { class: "field", type: "password", autocomplete: "new-password", required: true, minlength: 10, maxlength: 128 }), pwErr = h("div", { class: "err" });
  view.append(h("div", { class: "card mt" }, h("h3", null, t("chPw")), h("form", { class: "formgrid", onsubmit: async (e) => { e.preventDefault(); pwErr.textContent = ""; try { await api("POST", "/api/me/password", { current: cur.value, password: nw.value }); cur.value = nw.value = ""; toast(t("pwChanged")); } catch (x) { pwErr.textContent = errText(x); } } }, field(t("curPw"), cur), field(t("newPw"), nw), h("div", { class: "full" }, h("button", { class: "btn secondary small", type: "submit" }, t("save"))), h("div", { class: "full" }, pwErr))));
  view.append(h("div", { class: "card mt" }, h("h3", null, t("danger")), h("div", { class: "actions" },
    h("button", { class: "btn ghost small", onclick: async () => { try { const r = await fetch("/api/me/export", { credentials: "same-origin" }); download("creatorpilot-export.json", await r.text()); } catch (e) { toast(errText(e)); } } }, t("export")),
    h("button", { class: "btn ghost small", onclick: async () => { const pw = prompt(t("delConfirm")); if (!pw) return; try { await api("DELETE", "/api/me", { password: pw }); state.me = null; toast(t("deleted")); render(); } catch (e) { toast(errText(e)); } } }, t("delAcc")))));
}

// CSP forbids inline styles, so progress-bar widths are applied via CSSOM after render.
new MutationObserver(() => document.querySelectorAll("i[data-w]").forEach((el) => { el.style.width = el.dataset.w + "%"; })).observe(root, { childList: true, subtree: true });

(async function init() {
  try { state.cfg = await api("GET", "/api/config"); } catch { state.cfg = { plans: {}, priceLabels: {}, billingEnabled: false }; }
  try { await refreshMe(); if (state.me.user.lang !== lang) { lang = state.me.user.lang; lsSet("cpLang", lang); } if (new URLSearchParams(location.search).has("checkout")) state.page = "account"; } catch { state.me = null; }
  render();
})();
})();
