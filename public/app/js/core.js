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
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6",
  flame: "M12 3c1 4 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 1-9z",
  home: "M3 11l9-8 9 8M5 10v10h14V10",
  plus: "M12 5v14M5 12h14",
  close: "M6 6l12 12M18 6L6 18",
  clock: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v4l3 2",
  check: "M5 12l5 5 9-10",
  bell: "M6 17V11a6 6 0 0 1 12 0v6l2 2H4zM10 21h4",
  camera: "M4 8h4l2-3h4l2 3h4v11H4zM12 11a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
};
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
