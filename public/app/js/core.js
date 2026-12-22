import { EN } from "./i18n-en.js";
import { RU } from "./i18n-ru.js";

// DOM helpers accept (nested) arrays and skip null/false, so views can pass `items.map(...)` directly.
for (const m of ["append", "replaceChildren"]) {
  const orig = Element.prototype[m];
  Element.prototype[m] = function (...a) { return orig.apply(this, a.flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false)); };
}
const DICT = { en: EN, ru: RU };
export const LANGS = ["en", "ru"];
const ls = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
export { ls };

const q = new URLSearchParams(location.search);
export const state = { me: null, cfg: null, lang: "en", route: [], rates: null };
state.lang = LANGS.includes(q.get("l")) ? q.get("l") : LANGS.includes(ls.get("lhLang")) ? ls.get("lhLang") : (navigator.language || "en").toLowerCase().startsWith("ru") ? "ru" : "en";
export const t = (k, n) => { const s = String(DICT[state.lang][k] ?? EN[k] ?? k); return n === undefined ? s : s.replace("{n}", n); };
export const hasKey = (k) => k in EN;
export function setLang(l) { state.lang = l; ls.set("lhLang", l); document.documentElement.lang = l; }

// Safe DOM builder: text goes through text nodes only, never innerHTML.
export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v === null || v === undefined) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (k === "value") el.value = v;
    else if (["checked", "disabled", "selected", "hidden", "required"].includes(k)) el[k] = !!v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat(Infinity)) if (kid !== null && kid !== undefined && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return el;
}

const SVGNS = "http://www.w3.org/2000/svg";
const IC = {
  "trash": "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6",
  "flame": "M12 3c1 4 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 1-9z",
  "plus": "M12 5v14M5 12h14",
  "close": "M6 6l12 12M18 6L6 18",
  "clock": "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v4l3 2",
  "check": "M5 12l5 5 9-10",
  "bell": "M6 17V11a6 6 0 0 1 12 0v6l2 2H4zM10 21h4",
  "camera": "M4 8h4l2-3h4l2 3h4v11H4zM12 11a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  "heart":"M12 20s-8-5-8-11a4.5 4.5 0 0 1 8-2.5A4.5 4.5 0 0 1 20 9c0 6-8 11-8 11z",
  "comment":"M5 5h14v10h-7l-5 4v-4H5z",
  "trophy":"M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3",
  "lock":"M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3",
  "dot": "M12 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2z",
  "home": "M3 11l9-8 9 8M5 10v10h14V10M10 20v-6h4v6",
  "dashboard": "M4 4h7v9H4zM13 4h7v5h-7zM13 11h7v9h-7zM4 15h7v5H4z",
  "pricing": "M12 3l8 6-8 12L4 9zM4 9h16M9 9l3 12M15 9l-3 12",
  "account": "M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 20c1-4 4-6 8-6s7 2 8 6",
  "menu": "M4 7h16M4 12h16M4 17h16",
  "search": "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4",
  "theme": "M12 3a9 9 0 1 0 0 18zM12 3a9 9 0 0 1 0 18",
  "ai": "M5 8h14v10H5zM12 8V5M12 3v2M9 13h.01M15 13h.01M9 16h6M3 12v3M21 12v3",
  "tools": "M14 6a4 4 0 0 0 5 5l-9 9a2 2 0 0 1-3-3l9-9a4 4 0 0 0-2-2zM5 5l3 3",
  "fun": "M6 8h12a3 3 0 0 1 3 3v4a3 3 0 0 1-5 2l-1-2H9l-1 2a3 3 0 0 1-5-2v-4a3 3 0 0 1 3-3zM8 11v4M6 13h4M15 12h.01M17 14h.01",
  "learn": "M3 9l9-5 9 5-9 5zM7 11v5c2 2 8 2 10 0v-5M21 9v6",
  "create": "M12 3a9 9 0 1 0 0 18c1 0 2-1 1-2-1-2 0-3 2-3h2a3 3 0 0 0 4-3c0-5-4-10-9-10zM7 12h.01M9 8h.01M14 7h.01",
  "life": "M5 6h14v14H5zM5 10h14M9 3v4M15 3v4",
  "work": "M4 8h16v11H4zM9 8V5h6v3M4 13h16",
  "community": "M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 19c0-3 3-5 6-5s6 2 6 5M16 6a3 3 0 0 1 0 5M17 14c3 0 4 2 4 5",
  "assistant": "M5 5h14v10H10l-5 4z",
  "write": "M4 20h4L19 9l-4-4L4 16zM14 6l4 4",
  "ideas": "M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10c1 1 1 2 1 3h6c0-1 0-2 1-3a6 6 0 0 0-4-10z",
  "improve": "M12 3l2 5 5 2-5 2-2 5-2-5-5-2 5-2zM19 15l1 2 2 1-2 1-1 2-1-2-2-1 2-1z",
  "recommend": "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 11.5a.5.5 0 1 0 0 1 .5.5 0 0 0 0-1z",
  "analyze": "M4 20V10M10 20V4M16 20v-7M22 20H2",
  "study": "M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11",
  "photosolve": "M4 8h4l2-3h4l2 3h4v11H4zM12 11a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  "calc": "M6 3h12v18H6zM9 7h6M9 12h.01M12 12h.01M15 12h.01M9 16h.01M12 16h.01M15 16h.01",
  "percent": "M18 6L6 18M8 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM16 13a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  "loan": "M3 10l9-6 9 6M5 10v8M9 10v8M15 10v8M19 10v8M3 20h18",
  "bmi": "M12 4v16M5 8h14M5 8l-2 6h4zM19 8l-2 6h4zM8 20h8",
  "dates": "M5 5h14v15H5zM5 9h14M9 3v4M15 3v4M8 13h2M12 13h2M8 16h2",
  "units": "M3 8h18v8H3zM7 8v4M11 8v3M15 8v4M19 8v3",
  "currency": "M4 9h14l-3-3M20 15H6l3 3",
  "qr": "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 14h2v6h-4M14 18v2",
  "password": "M8 14a4 4 0 1 1 3.5-6H21v3h-2v2h-3v-2h-4.5A4 4 0 0 1 8 14z",
  "textcheck": "M4 18l4-12 4 12M5.5 14h5M14 15l3 3 5-6",
  "proofread": "M4 12l5 5L20 6",
  "json": "M8 4c-2 0-3 1-3 3v2c0 1-1 3-2 3 1 0 2 2 2 3v2c0 2 1 3 3 3M16 4c2 0 3 1 3 3v2c0 1 1 3 2 3-1 0-2 2-2 3v2c0 2-1 3-3 3",
  "base64": "M4 9h13l-3-3M20 15H7l3 3",
  "hash": "M9 4L7 20M17 4l-2 16M4 9h16M3 15h16",
  "uuid": "M4 6h16v12H4zM8 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM13 10h5M13 14h4",
  "image": "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9h.01",
  "quiz": "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7M12 17h.01",
  "riddle": "M10 4h4v4a2 2 0 1 1 0 4v8h-4v-4a2 2 0 1 0 0-4z",
  "mathsprint": "M5 12h14M12 5v0M12 19v0M12 6.5a.5.5 0 1 0 0 1M12 16.5a.5.5 0 1 0 0 1",
  "memory": "M6 4h9a2 2 0 0 1 2 2v13H8a2 2 0 0 1-2-2zM9 8h5M9 12h5",
  "tictactoe": "M9 4v16M15 4v16M4 9h16M4 15h16",
  "slider": "M4 8h16M4 16h16M9 6v4M15 14v4",
  "dailytasks": "M5 5h14v15H5zM9 3v4M15 3v4M8 14l3 3 5-6",
  "leaderboard": "M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3",
  "flashcards": "M5 7h12v10H5zM8 4h12v10",
  "digits": "M9 3a3 3 0 0 0-3 3 3 3 0 0 0-2 4 3 3 0 0 0 2 5 3 3 0 0 0 3 3h1V3zM15 3a3 3 0 0 1 3 3 3 3 0 0 1 2 4 3 3 0 0 1-2 5 3 3 0 0 1-3 3h-1V3z",
  "mathpractice": "M5 12h14M12 5v14M4 20l16-16",
  "studyplan": "M3 9l9-5 9 5-9 5zM7 11v5c2 2 8 2 10 0v-5",
  "story": "M12 6c-2-2-5-2-8-1v14c3-1 6-1 8 1 2-2 5-2 8-1V5c-3-1-6-1-8 1zM12 6v14",
  "greeting": "M5 20l4-12 7 7zM14 5l1 2M18 8l2-1M17 3v2M20 12h2",
  "script": "M4 6h16v12H4zM4 10h16M8 6l-2 4M13 6l-2 4M18 6l-2 4",
  "videoideas": "M4 6h11v12H4zM15 10l6-3v10l-6-3",
  "post": "M4 11v3l11 4V7zM15 9a3 3 0 0 1 0 6M7 15l1 5h3l-1-4",
  "titles": "M4 4h8l8 8-8 8-8-8zM8 8h.01",
  "hashtags": "M9 4L7 20M17 4l-2 16M4 9h16M3 15h16",
  "contentplan": "M5 4h14v17H5zM9 9h6M9 13h6M9 17h3",
  "todo": "M5 5h14v14H5zM9 12l2 2 4-4",
  "shopping": "M3 4h3l2 12h10l2-8H7M10 20h.01M17 20h.01",
  "habit": "M12 3c1 4 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 1-9z",
  "goal": "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 11.5a.5.5 0 1 0 0 1",
  "event": "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v4l3 2",
  "resume": "M6 3h9l4 4v14H6zM14 3v5h5M9 13h6M9 17h6",
  "cover": "M3 6h18v12H3zM3 7l9 7 9-7",
  "projectplan": "M4 20V5M4 8h8v4H4M4 14h12v4H4zM14 8h6",
  "interview": "M3 12l5-1 3 3 3-3 3 1M8 11l-3-4M16 11l3-4M7 17l3 3M17 17l-3 3",
  "saved": "M6 3h12v18l-6-4-6 4z",
  "feed": "M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 19c0-3 3-5 6-5s6 2 6 5M16 6a3 3 0 0 1 0 5M17 14c3 0 4 2 4 5",
  "apple": "M16 12c0-2 1-3 2-4-1-1-2-2-3-2s-2 1-3 1-2-1-3-1c-2 0-4 2-4 5 0 4 3 8 5 8 1 0 2-1 3-1s2 1 3 1c1 0 3-2 4-5-2-1-2-3-2-2zM14 4c0 1-1 2-2 2 0-1 1-2 2-2z",
  "android": "M6 10h12v8a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1zM6 10a6 6 0 0 1 12 0M9 6L8 4M15 6l1-2M9 8h.01M15 8h.01M3 11v5M21 11v5",
};
export const hasIcon = (n) => Object.prototype.hasOwnProperty.call(IC, n);
export function icon(name, size = 20) {
  const s = document.createElementNS(SVGNS, "svg");
  s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("width", size); s.setAttribute("height", size);
  s.setAttribute("fill", "none"); s.setAttribute("stroke", "currentColor"); s.setAttribute("stroke-width", "1.8");
  s.setAttribute("stroke-linecap", "round"); s.setAttribute("stroke-linejoin", "round"); s.setAttribute("aria-hidden", "true");
  const p = document.createElementNS(SVGNS, "path"); p.setAttribute("d", IC[name] || IC.check); s.append(p);
  return s;
}
export const $ = (s, r = document) => r.querySelector(s);

export async function api(method, path, body) {
  const opts = { method, credentials: "same-origin", headers: {} };
  if (body !== undefined) { opts.headers["Content-Type"] = "application/json"; opts.body = JSON.stringify(body); }
  let r;
  try { r = await fetch(path, opts); } catch { throw { code: "generic", status: 0 }; }
  let j = null; try { j = await r.json(); } catch {}
  if (!r.ok) {
    if (r.status === 401 && state.me && !path.startsWith("/api/auth/")) { state.me = null; go("/login"); }
    throw { code: (j && j.error) || "generic", status: r.status };
  }
  return j;
}
export const errText = (e) => (e && hasKey("e_" + e.code) ? t("e_" + e.code) : t("e_generic"));

let toastTimer;
export function toast(msg) {
  document.querySelectorAll(".toast").forEach((x) => x.remove());
  const el = h("div", { class: "toast", role: "status" }, msg); document.body.append(el);
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.remove(), 3500);
}
export async function copy(text) { try { await navigator.clipboard.writeText(text); toast(t("copied")); } catch { toast(t("copy_failed")); } }
export function download(name, text, type = "text/plain;charset=utf-8") {
  const a = h("a", { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
export const fmtDate = (ts) => (ts ? new Date(ts * 1000).toLocaleDateString(state.lang === "ru" ? "ru-RU" : "en-GB") : "—");
export const tier = () => (state.me ? state.me.effectiveTier : "free");
export const TIER_ORDER = ["free", "plus", "pro"];
export const tierOk = (need) => TIER_ORDER.indexOf(tier()) >= TIER_ORDER.indexOf(need);

export function go(path) { location.hash = "#" + path; }
export async function refreshMe() { state.me = await api("GET", "/api/me"); return state.me; }

// Reusable UI atoms
export const btn = (label, onclick, cls = "btn", attrs = {}) => h("button", { type: "button", class: cls, onclick, ...attrs }, label);
export function field(label, input, hint) { return h("label", { class: "field" }, h("span", { class: "flabel" }, label), input, hint ? h("span", { class: "hint" }, hint) : null); }
export const select = (opts, val, labelFn = (o) => o) => { const s = h("select", {}, opts.map((o) => h("option", { value: o, selected: o === val }, labelFn(o)))); return s; };
export function busy(button, fn) {
  return async (...a) => { button.disabled = true; try { await fn(...a); } finally { button.disabled = false; } };
}
