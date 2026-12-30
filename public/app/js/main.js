import { icon, hasIcon, h, t, hasKey, state, api, ls, setLang, LANGS, go, refreshMe, tier, tierOk, btn, toast, errText } from "./core.js";
import { phoneArt, storeButtons } from "./art.js";
import * as T from "./tools.js";
import * as G from "./games.js";
import * as V from "./views.js";

const CATS = [["ai","ai"],["tools","tools"],["fun","fun"],["learn","learn"],["create","create"],["life","life"],["work","work"],["community","community"]];
// id, categories, icon, render(meta). AI tools take min tier/cost from the server config.
const REG = [
  ...["assistant", "write", "ideas", "improve", "recommend", "analyze"].map((id) => ({ id, cats: ["ai"], ai: true })),
  { id: "study", cats: ["ai", "learn"], ai: true }, { id: "work", cats: ["ai", "work"], ai: true },
  { id: "calc", cats: ["tools"], r: T.calc }, { id: "percent", cats: ["tools"], r: T.percent }, { id: "loan", cats: ["tools"], r: T.loan }, { id: "bmi", cats: ["tools"], r: T.bmi }, { id: "dates", cats: ["tools"], r: T.dates },
  { id: "units", cats: ["tools"], r: T.units }, { id: "currency", cats: ["tools"], r: T.currency }, { id: "qr", cats: ["tools"], r: T.qr }, { id: "password", cats: ["tools"], r: T.password },
  { id: "textcheck", cats: ["tools"], r: T.textcheck }, { id: "proofread", cats: ["tools"], ai: true }, { id: "json", cats: ["tools"], r: T.jsontool }, { id: "base64", cats: ["tools"], r: T.base64 },
  { id: "hash", cats: ["tools"], r: T.hashtool }, { id: "uuid", cats: ["tools"], r: T.uuidtool }, { id: "image", cats: ["tools"], r: T.imagetool },
  { id: "quiz", cats: ["fun", "learn"], r: () => G.serverGame("quiz") }, { id: "riddle", cats: ["fun"], r: () => G.serverGame("riddle") }, { id: "mathsprint", cats: ["fun", "learn"], r: () => G.serverGame("math") },
  { id: "memory", cats: ["fun"], r: G.memory }, { id: "tictactoe", cats: ["fun"], r: G.tictactoe }, { id: "slider", cats: ["fun"], r: G.slider },
  { id: "dailytasks", cats: ["fun"], page: "/daily" }, { id: "leaderboard", cats: ["fun"], page: "/leaderboard" },
  { id: "flashcards", cats: ["learn"], r: G.flashcards }, { id: "digits", cats: ["learn"], r: G.digits }, { id: "mathpractice", cats: ["learn"], r: G.mathPractice }, { id: "studyplan", cats: ["learn"], ai: true },
  ...["story", "greeting", "script", "videoideas", "post", "titles", "hashtags", "contentplan"].map((id) => ({ id, cats: ["create"], ai: true })),
  ...["todo", "shopping", "habit", "goal", "event"].map((id) => ({ id, cats: ["life"], r: () => V.itemsView(id) })),
  { id: "resume", cats: ["work"], ai: true, special: "resume" }, { id: "cover", cats: ["work"], ai: true }, { id: "projectplan", cats: ["work"], ai: true }, { id: "interview", cats: ["work"], ai: true }, { id: "saved", cats: ["work"], r: V.savedDocs },
  { id: "feed", cats: ["community"], page: "/community" },
];
const ICON = Object.fromEntries(["assistant", "write", "ideas", "improve", "recommend", "analyze", "study", "work", "calc", "percent", "loan", "bmi", "dates", "units", "currency", "qr", "password", "textcheck", "proofread", "json", "base64", "hash", "uuid", "image", "quiz", "riddle", "mathsprint", "memory", "tictactoe", "slider", "dailytasks", "leaderboard", "flashcards", "digits", "mathpractice", "studyplan", "story", "greeting", "script", "videoideas", "post", "titles", "hashtags", "contentplan", "todo", "shopping", "habit", "goal", "event", "resume", "cover", "projectplan", "interview", "saved", "feed", "photosolve"].map((k) => [k, k]));
const meta = (id) => state.cfg.tools[id] || { min: "free", cost: 0 };
const REQUIRES_LOGIN = (x) => x.ai || ["quiz", "riddle", "mathsprint", "todo", "shopping", "habit", "goal", "event", "saved", "feed", "dailytasks", "leaderboard"].includes(x.id);
const toolHref = (x) => (x.page ? "#" + x.page : "#/t/" + x.id);
const root = document.getElementById("root");

function applyTheme(th) { document.documentElement.dataset.theme = th; ls.set("lhTheme", th); document.querySelector('meta[name="theme-color"]').content = th === "dark" ? "#0d0f1a" : "#f5f6fd"; }
applyTheme(ls.get("lhTheme") || (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark"));

function toolCard(x) {
  const m = x.ai ? meta(x.id) : null;
  return h("a", { class: "card", href: toolHref(x) }, h("div", { class: "big", "aria-hidden": "true" }, icon(ICON[x.id] || "dot", 28)), h("h3", {}, t("tool_" + x.id)), h("p", { class: "muted small" }, t("desc_" + x.id)),
    m && m.min !== "free" ? h("span", { class: "badge " + m.min }, m.min.toUpperCase()) : x.ai ? h("span", { class: "badge" }, "AI") : null);
}
function partner() {
  const a = state.cfg.affiliate; if (!a.length || tier() !== "free") return null;
  return h("div", { class: "ad stack" }, h("span", { class: "muted small" }, t("ad_label")), a.map((x) => h("a", { href: x.url, target: "_blank", rel: "sponsored noopener noreferrer" }, x.title, x.desc ? " — " + x.desc : "")));
}
function search() {
  const inp = h("input", { type: "search", placeholder: t("search_ph"), "aria-label": t("search"), autocomplete: "off" }), res = h("div", { class: "results hide" });
  const hits = (q) => { q = q.trim().toLowerCase(); if (!q) return []; return [...CATS.map(([id]) => ({ cat: id, name: t("cat_" + id), href: "#/c/" + id, icon: CATS.find((c) => c[0] === id)[1] })), ...REG.map((x) => ({ name: t("tool_" + x.id), desc: t("desc_" + x.id), href: toolHref(x), icon: ICON[x.id] || "dot" }))].filter((x) => (x.name + " " + (x.desc || "")).toLowerCase().includes(q)).slice(0, 8); };
  const upd = () => { const r = hits(inp.value); res.replaceChildren(...(r.length ? r.map((x) => h("a", { href: x.href, onclick: () => { inp.value = ""; res.classList.add("hide"); } }, h("span", {}, icon(x.icon, 18)), h("span", {}, x.name))) : [h("div", { class: "small muted", style: null }, t("no_results"))])); res.classList.toggle("hide", !inp.value.trim()); };
  inp.addEventListener("input", upd); inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { const r = hits(inp.value)[0]; if (r) { location.hash = r.href; inp.value = ""; upd(); } } if (e.key === "Escape") { inp.value = ""; upd(); } });
  return h("div", { class: "search" }, inp, res);
}

// Search box for the side menu / drawer: results are listed inline (no floating dropdown).
function searchIn(after) {
  const inp = h("input", { type: "search", placeholder: t("tools_search_ph"), "aria-label": t("search"), autocomplete: "off" }), res = h("div", { class: "sresults hide" });
  const items = [...CATS.map(([id, ic]) => ({ name: t("cat_" + id), href: "#/c/" + id, icon: ic })), ...REG.map((x) => ({ name: t("tool_" + x.id), desc: t("desc_" + x.id), href: toolHref(x), icon: ICON[x.id] || "dot" }))];
  const upd = () => {
    const q = inp.value.trim().toLowerCase(); res.classList.toggle("hide", !q); if (!q) return;
    const r = items.filter((x) => (x.name + " " + (x.desc || "")).toLowerCase().includes(q)).slice(0, 12);
    res.replaceChildren(...(r.length ? r.map((x) => h("a", { href: x.href, onclick: () => { inp.value = ""; upd(); if (after) after(); } }, h("span", { "aria-hidden": "true" }, icon(x.icon, 18)), h("span", {}, x.name))) : [h("div", { class: "small muted" }, t("no_results"))]));
  };
  inp.addEventListener("input", upd); inp.addEventListener("keydown", (e) => { if (e.key === "Escape") { inp.value = ""; upd(); } });
  return h("div", { class: "sbox" }, inp, res);
}

// ---- Pages ----
function home() {
  const feat = REG.filter((x) => ["assistant", "write", "qr", "calc", "quiz", "todo", "resume", "story"].includes(x.id));
  const hero = h("div", { class: "land" }, h("div", { class: "land-txt" }, h("span", { class: "eyebrow" }, "LifeHub"), h("h1", {}, t("land_title")), h("p", {}, t("slogan")), h("p", { class: "dim" }, t("hero_text")),
    h("div", { class: "row" }, state.me ? h("a", { class: "btn light", href: "#/t/assistant" }, t("ask_ai")) : [h("a", { class: "btn light", href: "#/register" }, t("register")), h("a", { class: "btn ghost-l", href: "#/login" }, t("login"))], h("a", { class: "btn ghost-l", href: "#/c/tools" }, t("free_tools"))), storeButtons()), phoneArt());
  return h("div", {}, hero,
    h("h2", { class: "sec" }, t("categories")), h("div", { class: "grid" }, CATS.map(([id, cn]) => h("a", { class: "card", href: "#/c/" + id }, h("div", { class: "big" }, icon(cn, 28)), h("h3", {}, t("cat_" + id)), h("p", { class: "muted small" }, t("catdesc_" + id))))),
    h("h2", { class: "sec" }, t("popular")), h("div", { class: "grid" }, feat.map(toolCard)), partner() ? h("div", { class: "sec" }, partner()) : null);
}
function category(id) {
  const c = CATS.find((x) => x[0] === id); if (!c) return notFound();
  const items = REG.filter((x) => x.cats.includes(id));
  return h("div", {}, h("h1", {}, icon(c[1], 26), " ", t("cat_" + id)), h("p", { class: "muted" }, t("catdesc_" + id)), h("div", { class: "grid" }, items.map(toolCard)), partner() ? h("div", { class: "sec" }, partner()) : null);
}
function toolPage(id) {
  const x = REG.find((y) => y.id === id); if (!x) return notFound();
  if (x.page) { go(x.page); return h("div"); }
  const m = x.ai ? meta(id) : null; let body;
  if (x.special === "resume") body = V.resumeTool(m); else if (x.ai) body = V.aiTool(id, m); else body = x.r(); 
  return h("div", { class: "stack" }, h("div", {}, h("a", { class: "muted small", href: "#/c/" + x.cats[0] }, "← " + t("cat_" + x.cats[0])), h("h1", {}, icon(ICON[id] || "dot", 26), " ", t("tool_" + id)), h("p", { class: "muted" }, t("desc_" + id))), body, partner());
}
const notFound = () => h("div", { class: "card" }, h("h2", {}, "404"), h("a", { href: "#/" }, t("home")));
const wrapPage = (title, node) => h("div", { class: "stack" }, title ? h("h1", {}, title) : null, node);

function page(parts) {
  const [a, b] = parts;
  switch (a) {
    case undefined: case "": return home();
    case "c": return category(b);
    case "t": return toolPage(b);
    case "login": return wrapPage(null, V.authForm("login"));
    case "register": return wrapPage(null, V.authForm("register"));
    case "forgot": return wrapPage(null, V.forgot());
    case "reset": return wrapPage(null, V.resetForm(b || ""));
    case "verify": return wrapPage(null, V.verify(b || ""));
    case "dashboard": return wrapPage(null, dashboard());
    case "admin": return wrapPage(null, V.adminStats());
    case "account": return wrapPage(t("account"), V.account());
    case "pricing": return wrapPage(t("pricing"), V.pricing());
    case "enterprise": return wrapPage(null, V.enterprise());
    case "support": return wrapPage(null, V.support());
    case "community": return wrapPage(t("cat_community"), V.community(b));
    case "u": return wrapPage(null, V.profile(b || ""));
    case "leaderboard": return wrapPage(t("leaderboard"), V.leaderboard(b));
    case "daily": return wrapPage(t("daily_tasks"), V.daily());
    default: return notFound();
  }
}

function dashboard() {
  if (!state.me) return h("div", { class: "card stack" }, h("p", {}, t("dash_login")), h("a", { class: "btn", href: "#/login" }, t("login")));
  const me = state.me, u = me.usage, L = me.limits, left = Math.max(0, L.credits - u.credits_used) + u.bonus_credits;
  const kpi = (label, val, main) => h("div", { class: "kpi" + (main ? " main" : "") }, h("span", {}, label), h("b", {}, String(val)));
  const bar = h("div", { class: "bar" }, h("i")); bar.firstChild.style.width = Math.min(100, Math.round(u.credits_used / L.credits * 100)) + "%";
  const feat = REG.filter((x) => ["assistant", "write", "calc", "quiz", "todo", "resume"].includes(x.id));
  return h("div", { class: "stack" }, h("h1", {}, t("dashboard")), h("div", { class: "land mini" }, h("div", { class: "land-txt" }, h("h3", {}, t("land_title")), storeButtons()), phoneArt()), h("div", { class: "kpis" }, kpi(t("dash_credits_left"), left, true), kpi(t("dash_plan"), me.effectiveTier.toUpperCase()), kpi(t("dash_used"), u.credits_used + " / " + L.credits), kpi(t("dash_bonus"), u.bonus_credits), kpi(t("dash_points"), me.user.points || 0), kpi(t("dash_limit_input"), L.maxInput), kpi(t("dash_limit_docs"), L.maxDocs)),
    h("div", { class: "card stack" }, h("h3", {}, t("dash_usage")), bar), h("h2", { class: "sec" }, t("dash_quick")), h("div", { class: "grid" }, feat.map(toolCard)));
}
function drawer() {
  const close = () => { const d = document.querySelector("[data-d]"); if (d) d.remove(); };
  const lnk = (href, ic, label) => h("a", { href, onclick: close }, h("span", { class: "ic", "aria-hidden": "true" }, icon(ic, 22)), h("span", {}, label));
  const themeBtn = h("button", { class: "icon-btn", type: "button", "aria-label": t("theme"), onclick: () => applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark") }, icon("theme", 20));
  const langSel = h("select", { class: "icon-btn", "aria-label": t("language"), onchange: (e) => { setLang(e.target.value); close(); render(); } }, LANGS.map((l) => h("option", { value: l, selected: l === state.lang }, l.toUpperCase())));
  langSel.style.width = "auto";
  const who = state.me ? h("div", { class: "who" }, h("span", { class: "av" }, "account"), h("div", {}, h("b", {}, state.me.user.username || state.me.user.email), h("div", { class: "muted small" }, state.me.effectiveTier.toUpperCase()))) : h("div", { class: "who" }, h("span", { class: "av" }, "account"), h("a", { class: "btn sm", href: "#/login", onclick: close }, t("login")));
  const panel = h("div", { class: "panel", role: "dialog", "aria-modal": "true", "aria-label": t("menu") }, who,
    h("div", { class: "dsearch" }, searchIn(close)), h("nav", { class: "nav" }, lnk("#/", "home", t("home")), lnk("#/dashboard", "dashboard", t("dashboard")), CATS.map(([id, ic]) => lnk("#/c/" + id, ic, t("cat_" + id))), lnk("#/pricing", "pricing", t("pricing")), lnk("#/account", "account", state.me ? t("account") : t("login"))),
    h("div", { class: "links" }, h("a", { href: "/impressum.html" }, t("impressum")), h("a", { href: "/privacy.html" }, t("privacy")), h("a", { href: "/terms.html" }, t("terms")), h("a", { href: "/offer.html" }, t("offer")), h("a", { href: "/payment.html" }, t("payment_info")), h("a", { href: "#/enterprise", onclick: close }, t("enterprise")), h("a", { href: "#/support", onclick: close }, t("support"))),
    h("div", { class: "foot" }, themeBtn, langSel, h("button", { class: "icon-btn", type: "button", onclick: close, "aria-label": t("close") }, icon("close", 20))));
  const el = h("div", { class: "drawer", "data-d": "1" }, panel, h("div", { class: "shade", onclick: close }));
  el.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
  document.body.append(el);
}
function statBar() {
  if (!state.me) return h("div", { class: "stat" });
  const u = state.me.usage, left = Math.max(0, state.me.limits.credits - u.credits_used) + u.bonus_credits;
  return h("div", { class: "stat" }, h("div", {}, h("small", {}, t("dash_plan")), h("b", {}, state.me.effectiveTier.toUpperCase())), h("div", {}, h("small", {}, t("credits")), h("b", {}, String(left))));
}
function shell(parts) {
  const cur = parts[0] === "c" ? parts[1] : parts[0] === "t" ? (REG.find((x) => x.id === parts[1])?.cats[0]) : parts[0] || "home";
  const link = (href, ic, label, key) => h("a", { href, class: cur === key ? "on" : "" }, h("span", { class: "ic", "aria-hidden": "true" }, icon(ic, 22)), h("span", {}, label));
  const side = h("aside", { class: "side" }, h("a", { class: "brand", href: "#/" }, h("span", { class: "logo" }, "L"), h("span", {}, h("b", {}, "LifeHub"), h("small", {}, "One platform. Endless possibilities."))), searchIn(),
    h("nav", { class: "nav" }, link("#/", "home", t("home"), "home"), link("#/dashboard", "dashboard", t("dashboard"), "dashboard"), CATS.map(([id, ic]) => link("#/c/" + id, ic, t("cat_" + id), id)), link("#/pricing", "pricing", t("pricing"), "pricing"), link("#/account", "account", state.me ? t("account") : t("login"), "account")));
  const themeBtn = h("button", { class: "icon-btn", type: "button", "aria-label": t("theme"), onclick: () => { applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"); } }, icon("theme", 20));
  const langSel = h("select", { class: "icon-btn", "aria-label": t("language"), onchange: (e) => { setLang(e.target.value); render(); } }, LANGS.map((l) => h("option", { value: l, selected: l === state.lang }, l.toUpperCase())));
  langSel.style.width = "auto"; langSel.classList.add("dsk"); themeBtn.setAttribute("title", t("theme"));
  const sbox = search();
  const sbtn = h("button", { class: "icon-btn mob", type: "button", "aria-label": t("search_btn"), onclick: () => { sbox.classList.toggle("open"); const i = sbox.querySelector("input"); if (sbox.classList.contains("open")) i.focus(); } }, icon("search", 20));
  const prof = h("a", { class: "icon-btn mob", href: state.me ? "#/account" : "#/login", "aria-label": state.me ? t("account") : t("login") }, "account");
  const top = h("header", { class: "top" }, h("a", { class: "mbrand", href: "#/" }, h("span", { class: "logo" }, "L"), h("span", {}, "LifeHub")), sbox, statBar(), sbtn, langSel, themeBtn, state.me ? h("a", { class: "icon-btn tl", href: "#/account" }, icon("account", 16), " ", (state.me.user.username || state.me.effectiveTier.toUpperCase())) : h("a", { class: "btn tl", href: "#/login" }, t("login")));
  const menuBtn = h("button", { type: "button", onclick: drawer }, h("span", { class: "ic", "aria-hidden": "true" }, icon("menu", 22)), h("span", {}, t("menu")));
  const bottom = h("nav", { class: "bottom", "aria-label": "Primary" }, menuBtn, link("#/dashboard", "dashboard", t("dashboard"), "dashboard"), link("#/c/ai", "ai", t("nav_ai"), "ai"), link("#/c/tools", "tools", t("nav_tools"), "tools"), link("#/account", "account", state.me ? t("nav_account") : t("nav_login"), "account"));
  const footer = h("footer", { class: "footer" }, h("span", {}, "© LifeHub"), h("a", { href: "#/support" }, t("support")), h("a", { href: "/impressum.html" }, t("impressum")), h("a", { href: "/privacy.html" }, t("privacy")), h("a", { href: "/terms.html" }, t("terms")), h("a", { href: "/cancellation.html" }, t("cancellation")), h("a", { href: "/offer.html" }, t("offer")), h("a", { href: "/payment.html" }, t("payment_info")), h("a", { href: "#/enterprise" }, t("enterprise")));
  return h("div", { class: "layout" }, side, h("div", { class: "main" }, top, h("main", { class: "page" }, page(parts), footer)), bottom);
}

function render() {
  document.documentElement.lang = state.lang;
  const parts = location.hash.replace(/^#\/?/, "").split("/").map(decodeURIComponent);
  document.title = "LifeHub — " + t("slogan");
  root.replaceChildren(shell(parts)); window.scrollTo(0, 0);
}
// PayPal sends the buyer back to /app/?pp=sub|credits&... ; the server re-reads the order/subscription from PayPal, the URL is never trusted.
async function paypalReturn() {
  const q = new URLSearchParams(location.search), kind = q.get("pp");
  if (q.get("yk")) { // YooKassa return: the server re-reads the payment from YooKassa
    history.replaceState(null, "", "/app/#/account"); if (!state.me) return;
    try { const r = await api("POST", "/api/billing/yookassa/check", {}); toast(r.status === "granted" || r.status === "already" ? t("yk_paid") : t("yk_pending")); await refreshMe(); } catch (e) { toast(errText(e)); }
    return;
  }
  if (!kind) return;
  history.replaceState(null, "", "/app/#/account");
  if (!state.me) return;
  try {
    if (kind === "credits" && q.get("token")) { await api("POST", "/api/billing/paypal/capture", { order_id: q.get("token") }); toast(t("credits_added")); }
    else if (kind === "sub" && q.get("subscription_id")) { await api("POST", "/api/billing/paypal/sync", { subscription_id: q.get("subscription_id") }); toast(t("plan_change_pending")); }
    await refreshMe();
  } catch (e) { toast(errText(e)); }
}
async function boot() {
  try { state.cfg = await api("GET", "/api/config"); } catch { root.replaceChildren(h("div", { class: "page" }, h("div", { class: "notice bad" }, t("e_generic")))); return; }
  try { if (!sessionStorage.getItem("lh_v")) { sessionStorage.setItem("lh_v", "1"); api("POST", "/api/track", {}).catch(() => {}); } } catch {}
  try { await refreshMe(); } catch { state.me = null; }
  import("./notify.js").then((N) => { if (N.isOn()) N.start(); });
  if (state.me && state.me.user.lang !== state.lang && !new URLSearchParams(location.search).get("l") && !ls.get("lhLang")) setLang(state.me.user.lang);
  await paypalReturn();
  window.addEventListener("hashchange", render); render();
}
boot();
