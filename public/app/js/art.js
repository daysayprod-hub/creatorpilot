import { h, t, toast, icon } from "./core.js";
const NS = "http://www.w3.org/2000/svg";
const el = (tag, attrs = {}, ...kids) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); kids.forEach((k) => e.append(k)); return e; };

// Original illustration: a phone with app cards and floating feature chips.
export function phoneArt() {
  const row = (y, w, c) => el("rect", { x: 34, y, width: w, height: 14, rx: 7, fill: c });
  const card = (x, y, c) => el("rect", { x, y, width: 62, height: 62, rx: 16, fill: c });
  const svg = el("svg", { viewBox: "0 0 200 380", class: "phone", role: "img", "aria-label": "LifeHub" },
    el("rect", { x: 8, y: 8, width: 184, height: 364, rx: 34, fill: "#0f172a", stroke: "#334155", "stroke-width": 3 }),
    el("rect", { x: 18, y: 18, width: 164, height: 344, rx: 26, fill: "#1a7bff" }),
    el("rect", { x: 72, y: 24, width: 56, height: 10, rx: 5, fill: "#0f172a" }),
    row(56, 90, "#ffffff"), row(80, 56, "#ffffff55"),
    card(34, 112, "#ffffff"), card(104, 112, "#ffffff33"), card(34, 182, "#ffffff33"), card(104, 182, "#ffffff"),
    el("rect", { x: 34, y: 262, width: 132, height: 44, rx: 14, fill: "#ffffff33" }), row(278, 80, "#ffffff"),
    el("circle", { cx: 100, cy: 336, r: 6, fill: "#ffffff" }));
  const chip = (cls, ic, key) => h("div", { class: "chip " + cls }, icon(ic, 18), h("span", {}, t(key)));
  return h("div", { class: "art", "aria-hidden": "true" }, svg, chip("c1", "ai", "chip_ai"), chip("c2", "tools", "chip_tools"), chip("c3", "fun", "chip_games"), chip("c4", "life", "chip_plan"));
}
export function storeButtons() {
  const b = (ic, label, key) => h("button", { type: "button", class: "store", onclick: () => toast(t("app_soon")) }, icon(ic, 26), h("span", {}, h("small", {}, t("app_soon_tag")), h("b", {}, label)));
  return h("div", { class: "stores" }, b("apple", "App Store", "dl_ios"), b("android", "Google Play", "dl_android"));
}
