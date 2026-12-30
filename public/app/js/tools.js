import { h, t, state, api, toast, copy, download, field, select, btn, errText, refreshMe } from "./core.js";
import { mdLite } from "./views.js";

const num = (v) => { const n = Number(String(v).replace(",", ".")); return Number.isFinite(n) ? n : NaN; };
const fmt = (n, d = 6) => (Number.isFinite(n) ? String(Math.round(n * 10 ** d) / 10 ** d) : "—");
const out = (txt) => h("div", { class: "notice ok", role: "status" }, txt);
const box = (...k) => h("div", { class: "card stack" }, ...k);

// ---- Calculator: own parser, no eval ----
export function evalExpr(src) {
  const s = src.replace(/\s+/g, "").replace(/×/g, "*").replace(/÷/g, "/").replace(/,/g, ".");
  if (!s || s.length > 200 || /[^0-9+\-*/().%^]/.test(s)) throw new Error("bad");
  let i = 0;
  const peek = () => s[i];
  function primary() {
    if (peek() === "(") { i++; const v = add(); if (s[i++] !== ")") throw new Error("bad"); return postfix(v); }
    if (peek() === "-") { i++; return -pow(); }
    if (peek() === "+") { i++; return pow(); }
    const m = /^\d*\.?\d+/.exec(s.slice(i)); if (!m) throw new Error("bad"); i += m[0].length; return postfix(Number(m[0]));
  }
  function postfix(v) { while (peek() === "%") { i++; v /= 100; } return v; }
  function pow() { let v = primary(); if (peek() === "^") { i++; v = Math.pow(v, pow()); } return v; }
  function mul() { let v = pow(); while (peek() === "*" || peek() === "/") { const o = s[i++]; const r = pow(); v = o === "*" ? v * r : v / r; } return v; }
  function add() { let v = mul(); while (peek() === "+" || peek() === "-") { const o = s[i++]; const r = mul(); v = o === "+" ? v + r : v - r; } return v; }
  const v = add(); if (i !== s.length || !Number.isFinite(v)) throw new Error("bad"); return v;
}
export function calc() {
  const inp = h("input", { placeholder: "12*(3+4)/2", inputmode: "text", autocomplete: "off" }); const res = h("div");
  const run = () => { res.replaceChildren(); try { res.append(out("= " + fmt(evalExpr(inp.value), 10))); } catch { res.append(h("div", { class: "notice bad" }, t("calc_bad"))); } };
  inp.addEventListener("keydown", (e) => e.key === "Enter" && run());
  return h("div", { class: "stack" }, photoSolve(), box(field(t("calc_expr"), inp, t("calc_hint")), btn("=", run), res));
}
// Photo of an example -> rotate / crop -> resized JPEG (<=1600px) -> /api/ai/photosolve
function photoSolve() {
  const cam = h("input", { type: "file", accept: "image/*", capture: "environment", hidden: true });
  const gal = h("input", { type: "file", accept: "image/*", hidden: true });
  const cv = h("canvas", { class: "crop", hidden: true }), note = h("input", { maxlength: "300", placeholder: t("photo_note_ph") });
  const res = h("div", { class: "stack" });
  let src = null, sel = null, start = null; // src: rotated source canvas, sel: crop area in source pixels
  const bad = (msg) => res.replaceChildren(h("div", { class: "notice bad" }, msg));
  const paint = () => {
    const c = cv.getContext("2d"); c.drawImage(src, 0, 0);
    if (!sel) return;
    c.fillStyle = "rgba(0,0,0,.55)"; c.fillRect(0, 0, cv.width, cv.height);
    c.drawImage(src, sel.x, sel.y, sel.w, sel.h, sel.x, sel.y, sel.w, sel.h);
    c.strokeStyle = "#8b6cff"; c.lineWidth = Math.max(2, cv.width / 200); c.strokeRect(sel.x, sel.y, sel.w, sel.h);
  };
  const show = () => { cv.width = src.width; cv.height = src.height; sel = null; paint(); };
  const point = (e) => { const r = cv.getBoundingClientRect(); const cl = (v, m) => Math.round(Math.min(m, Math.max(0, v))); return { x: cl((e.clientX - r.left) * cv.width / r.width, cv.width), y: cl((e.clientY - r.top) * cv.height / r.height, cv.height) }; };
  cv.addEventListener("pointerdown", (e) => { start = point(e); sel = null; cv.setPointerCapture(e.pointerId); paint(); });
  cv.addEventListener("pointermove", (e) => { if (!start) return; const p = point(e); sel = { x: Math.min(start.x, p.x), y: Math.min(start.y, p.y), w: Math.abs(p.x - start.x), h: Math.abs(p.y - start.y) }; paint(); });
  const end = () => { start = null; if (sel && (sel.w < 40 || sel.h < 20)) { sel = null; paint(); } };
  cv.addEventListener("pointerup", end); cv.addEventListener("pointercancel", end);
  const rotate = btn(t("photo_rotate"), () => {
    const n = document.createElement("canvas"); n.width = src.height; n.height = src.width;
    const c = n.getContext("2d"); c.translate(n.width, 0); c.rotate(Math.PI / 2); c.drawImage(src, 0, 0); src = n; show();
  }, "btn ghost");
  const reset = btn(t("photo_reset"), () => { sel = null; paint(); }, "btn ghost");
  const encode = () => {
    const a = sel || { x: 0, y: 0, w: src.width, h: src.height }, n = document.createElement("canvas");
    n.width = a.w; n.height = a.h; n.getContext("2d").drawImage(src, a.x, a.y, a.w, a.h, 0, 0, a.w, a.h);
    let q = 0.88, data = n.toDataURL("image/jpeg", q).split(",")[1];
    while (data.length > 850000 && q > 0.4) { q -= 0.12; data = n.toDataURL("image/jpeg", q).split(",")[1]; }
    return data;
  };
  const answer = (text) => {
    const m = /^[\s*#>]*(?:Answer|Ответ)[\s*]*:[\s*]*/im.exec(text);
    const final = m ? text.slice(m.index + m[0].length).replace(/\*\*/g, "").trim() : "";
    const steps = final ? text.slice(0, m.index).trim() : text;
    return [final ? h("div", { class: "notice ok answer" }, h("span", { class: "muted small" }, t("photo_answer")), h("div", { class: "solve" }, final)) : null,
      mdLite(steps), h("button", { type: "button", class: "btn ghost", onclick: () => copy(text) }, t("copy"))];
  };
  const solve = btn(t("photo_solve"), async () => {
    if (!src) return;
    if (!state.me) return res.replaceChildren(h("a", { class: "btn", href: "#/login" }, t("login_required")));
    solve.disabled = true; res.replaceChildren(h("p", { class: "muted" }, t("generating")));
    try { const r = await api("POST", "/api/ai/photosolve", { topic: note.value.trim() || "photo", image: encode(), language: state.lang }); await refreshMe(); res.replaceChildren(...answer(r.text).filter(Boolean)); }
    catch (e) { bad(errText(e)); }
    finally { solve.disabled = false; }
  });
  const editor = h("div", { class: "stack", hidden: true }, h("p", { class: "muted small" }, t("photo_crop_hint")), cv, h("div", { class: "row" }, rotate, reset), field(t("photo_note"), note), solve);
  const load = (input) => {
    const f = input.files[0]; if (!f) return; input.value = "";
    res.replaceChildren();
    const fr = new FileReader();
    fr.onerror = () => bad(t("photo_bad"));
    fr.onload = () => {
      const img = new Image();
      img.onerror = () => bad(t("photo_bad"));
      img.onload = () => {
        const k = Math.min(1, 1600 / Math.max(img.width, img.height));
        src = document.createElement("canvas"); src.width = Math.round(img.width * k); src.height = Math.round(img.height * k);
        const c = src.getContext("2d"); c.fillStyle = "#fff"; c.fillRect(0, 0, src.width, src.height); c.drawImage(img, 0, 0, src.width, src.height);
        editor.hidden = false; cv.hidden = false; show();
      };
      img.src = fr.result;
    };
    fr.readAsDataURL(f);
  };
  cam.addEventListener("change", () => load(cam)); gal.addEventListener("change", () => load(gal));
  return box(h("h2", {}, t("photo_title")), h("p", { class: "muted small" }, t("photo_hint")), cam, gal,
    h("div", { class: "row" }, btn(t("photo_camera"), () => cam.click()), btn(t("photo_gallery"), () => gal.click(), "btn ghost")), editor, res);
}
export function percent() {
  const a = h("input", { type: "number", step: "any" }), b = h("input", { type: "number", step: "any" }), res = h("div");
  const run = () => { const x = num(a.value), y = num(b.value); res.replaceChildren(Number.isNaN(x) || Number.isNaN(y) ? h("div", { class: "notice bad" }, t("need_numbers")) : h("div", { class: "stack" }, out(`${fmt(x)}% × ${fmt(y)} = ${fmt(x * y / 100)}`), out(`${fmt(x)} / ${fmt(y)} = ${fmt(y ? x / y * 100 : NaN)}%`), out(`${fmt(y)} + ${fmt(x)}% = ${fmt(y * (1 + x / 100))}`), out(`${fmt(y)} − ${fmt(x)}% = ${fmt(y * (1 - x / 100))}`))); };
  return box(field(t("pc_a"), a), field(t("pc_b"), b), btn(t("calculate"), run), res);
}
// Reference rates, December 2026, taken from the sravni.ru "cash loans" table (banki.ru could not be read). Minimum rates, not offers.
const BANKS = [["Совкомбанк", 14.9, 3000000, 60], ["Ренессанс Банк", 14.5, 2000000, 84], ["Азиатско-Тихоокеанский Банк", 15, 5000000, 84], ["Сбербанк", 17.4, 5000000, 60], ["Альфа-Банк", 17.99, 7500000, 60], ["ОТП Банк", 18.9, 3000000, 60], ["Т-Банк", 19.9, 5000000, 60], ["ВТБ", 20.5, 999999, 60], ["Русский стандарт", 24.9, 3000000, 60], ["Банк Санкт-Петербург", 26.5, 750000, 60]];
export function loan() {
  const p = h("input", { type: "number", step: "any" }), r = h("input", { type: "number", step: "any" }), y = h("input", { type: "number", step: "any" }), res = h("div");
  const run = () => { const P = num(p.value), R = num(r.value) / 100 / 12, N = num(y.value) * 12; if (!(P > 0) || !(N > 0) || !(R >= 0)) return res.replaceChildren(h("div", { class: "notice bad" }, t("need_numbers"))); const m = R === 0 ? P / N : P * R / (1 - Math.pow(1 + R, -N)); res.replaceChildren(h("div", { class: "stack" }, out(`${t("loan_month")}: ${fmt(m, 2)}`), out(`${t("loan_total")}: ${fmt(m * N, 2)}`), out(`${t("loan_interest")}: ${fmt(m * N - P, 2)}`))); };
  const bankCards = BANKS.map(([name, rate, max, months]) => h("div", { class: "bank" }, h("div", { class: "bn" }, h("b", {}, name), h("span", { class: "muted small" }, `${t("bank_up_to")} ${max.toLocaleString(state.lang === "ru" ? "ru-RU" : "en-GB")} ₽, ${t("bank_up_to")} ${months} ${t("bank_mo")}`)), h("div", { class: "br" }, h("b", {}, t("bank_from", String(rate).replace(".", state.lang === "ru" ? "," : "."))), btn(t("bank_use"), () => { r.value = rate; if (!y.value) y.value = Math.min(5, months / 12); run(); }, "btn sm"))));
  return h("div", { class: "stack" }, box(field(t("loan_amount"), p), field(t("loan_rate"), r), field(t("loan_years"), y), btn(t("calculate"), run), res, h("p", { class: "muted small" }, t("loan_note"))),
    box(h("h2", {}, t("banks_title")), h("div", { class: "banks" }, bankCards), h("p", { class: "muted small" }, t("banks_note"))));
}
export function bmi() {
  const w = h("input", { type: "number", step: "any" }), hh = h("input", { type: "number", step: "any" }), res = h("div");
  const run = () => { const W = num(w.value), H = num(hh.value) / 100; if (!(W > 20 && W < 400 && H > 0.5 && H < 2.6)) return res.replaceChildren(h("div", { class: "notice bad" }, t("need_numbers"))); const v = W / (H * H); const cat = v < 18.5 ? "bmi_low" : v < 25 ? "bmi_norm" : v < 30 ? "bmi_over" : "bmi_obese"; res.replaceChildren(out(`BMI ${fmt(v, 1)} — ${t(cat)}`), h("p", { class: "muted small" }, t("bmi_note"))); };
  return box(field(t("bmi_w"), w), field(t("bmi_h"), hh), btn(t("calculate"), run), res);
}
export function dates() {
  const a = h("input", { type: "date" }), b = h("input", { type: "date" }), res = h("div");
  const run = () => { if (!a.value || !b.value) return; const d = Math.round((new Date(b.value) - new Date(a.value)) / 864e5); res.replaceChildren(out(`${Math.abs(d)} ${t("days")} (≈ ${fmt(Math.abs(d) / 7, 1)} ${t("weeks")})`)); };
  return box(field(t("date_from"), a), field(t("date_to"), b), btn(t("calculate"), run), res);
}

// ---- Unit converter ----
const UNITS = {
  length: { m: 1, km: 1000, cm: 0.01, mm: 0.001, mi: 1609.344, yd: 0.9144, ft: 0.3048, in: 0.0254 },
  weight: { kg: 1, g: 0.001, mg: 1e-6, t: 1000, lb: 0.45359237, oz: 0.028349523125 },
  volume: { l: 1, ml: 0.001, m3: 1000, gal: 3.785411784, qt: 0.946352946, cup: 0.2365882365, floz: 0.0295735295625 },
  speed: { "m/s": 1, "km/h": 1 / 3.6, mph: 0.44704, kn: 0.514444 },
  area: { m2: 1, km2: 1e6, ha: 1e4, ft2: 0.09290304, ac: 4046.8564224 },
};
export function convertUnit(cat, v, from, to) {
  if (cat === "temp") { const c = from === "C" ? v : from === "F" ? (v - 32) * 5 / 9 : v - 273.15; return to === "C" ? c : to === "F" ? c * 9 / 5 + 32 : c + 273.15; }
  return v * UNITS[cat][from] / UNITS[cat][to];
}
export function units() {
  const cats = [...Object.keys(UNITS), "temp"];
  const catSel = select(cats, "length", (c) => t("u_" + c));
  const val = h("input", { type: "number", step: "any", value: "1" }), from = h("select"), to = h("select"), res = h("div");
  const fill = () => { const list = catSel.value === "temp" ? ["C", "F", "K"] : Object.keys(UNITS[catSel.value]); for (const s of [from, to]) s.replaceChildren(...list.map((u) => h("option", { value: u }, u))); to.selectedIndex = Math.min(1, list.length - 1); run(); };
  const run = () => { const v = num(val.value); res.replaceChildren(Number.isNaN(v) ? h("div", { class: "notice bad" }, t("need_numbers")) : out(`${fmt(v)} ${from.value} = ${fmt(convertUnit(catSel.value, v, from.value, to.value))} ${to.value}`)); };
  catSel.addEventListener("change", fill); [val, from, to].forEach((e) => e.addEventListener("input", run)); fill();
  return box(field(t("category"), catSel), field(t("value"), val), h("div", { class: "row" }, field(t("from"), from), field(t("to"), to)), res);
}
export function currency() {
  const list = ["EUR", "USD", "GBP", "RUB", "CHF", "PLN", "CZK", "TRY", "UAH", "KZT", "CNY", "JPY", "INR", "CAD", "AUD"];
  const amt = h("input", { type: "number", step: "any", value: "100" }), from = select(list, "EUR"), to = select(list, "USD"), res = h("div"), info = h("p", { class: "muted small" });
  const run = async () => {
    const a = num(amt.value); if (Number.isNaN(a)) return res.replaceChildren(h("div", { class: "notice bad" }, t("need_numbers")));
    try { const r = await api("GET", "/api/rates?base=" + from.value); res.replaceChildren(out(`${fmt(a, 2)} ${from.value} ≈ ${fmt(a * r.rates[to.value], 2)} ${to.value}`)); info.textContent = t("rates_info").replace("{d}", new Date(r.fetched_at * 1000).toLocaleString(state.lang)); }
    catch (e) { res.replaceChildren(h("div", { class: "notice bad" }, t("rates_unavailable"))); }
  };
  return box(field(t("amount"), amt), h("div", { class: "row" }, field(t("from"), from), field(t("to"), to)), btn(t("convert"), run), res, info);
}

// ---- QR, passwords ----
export function qr() {
  const txt = h("textarea", { placeholder: "https://example.com" }), size = h("input", { type: "range", min: "4", max: "12", value: "8" });
  const cv = h("canvas", { width: "1", height: "1" }), msg = h("div");
  const draw = () => {
    msg.replaceChildren(); const v = txt.value.trim(); if (!v) { cv.width = cv.height = 1; return; }
    try {
      const q = window.qrcode(0, "M"); q.addData(v); q.make();
      const n = q.getModuleCount(), px = Number(size.value), pad = 4 * px; cv.width = cv.height = n * px + pad * 2;
      const c = cv.getContext("2d"); c.fillStyle = "#fff"; c.fillRect(0, 0, cv.width, cv.height); c.fillStyle = "#000";
      for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (q.isDark(r, k)) c.fillRect(pad + k * px, pad + r * px, px, px);
    } catch { cv.width = cv.height = 1; msg.append(h("div", { class: "notice bad" }, t("qr_too_long"))); }
  };
  txt.addEventListener("input", draw); size.addEventListener("input", draw);
  const dl = btn(t("download_png"), () => { if (cv.width > 1) cv.toBlob((b) => { const a = h("a", { href: URL.createObjectURL(b), download: "lifehub-qr.png" }); document.body.append(a); a.click(); a.remove(); }); });
  return box(field(t("qr_text"), txt), field(t("qr_size"), size), msg, cv, dl);
}
export function password() {
  const len = h("input", { type: "number", min: "8", max: "64", value: "16" });
  const opts = { lower: true, upper: true, digits: true, symbols: true }; const checks = Object.keys(opts).map((k) => h("label", { class: "row" }, h("input", { type: "checkbox", checked: true, onchange: (e) => { opts[k] = e.target.checked; } }), t("pw_" + k)));
  const outEl = h("div", { class: "out" }, ""), meter = h("p", { class: "muted small" });
  const SETS = { lower: "abcdefghijklmnopqrstuvwxyz", upper: "ABCDEFGHIJKLMNOPQRSTUVWXYZ", digits: "0123456789", symbols: "!@#$%^&*()-_=+[]{};:,.?" };
  const rnd = (n) => { const a = new Uint32Array(1), lim = 4294967296 - (4294967296 % n); let x; do { crypto.getRandomValues(a); x = a[0]; } while (x >= lim); return x % n; };
  const gen = () => {
    const sets = Object.keys(opts).filter((k) => opts[k]).map((k) => SETS[k]); const L = Math.min(64, Math.max(8, Number(len.value) || 16));
    if (!sets.length) return toast(t("pw_pick"));
    const all = sets.join(""); const chars = sets.map((s) => s[rnd(s.length)]); while (chars.length < L) chars.push(all[rnd(all.length)]);
    for (let i = chars.length - 1; i > 0; i--) { const j = rnd(i + 1); [chars[i], chars[j]] = [chars[j], chars[i]]; }
    outEl.textContent = chars.join(""); meter.textContent = `${t("pw_entropy")}: ≈ ${Math.round(L * Math.log2(all.length))} bit`;
  };
  gen();
  return box(field(t("pw_len"), len), h("div", { class: "stack" }, checks), btn(t("generate"), gen), outEl, meter, btn(t("copy"), () => copy(outEl.textContent), "btn ghost"));
}

// ---- Text & file tools ----
export function textcheck() {
  const ta = h("textarea"), res = h("div", { class: "stack" });
  const run = () => {
    const s = ta.value, words = (s.match(/[\p{L}\p{N}'’-]+/gu) || []), sentences = (s.match(/[.!?…]+(\s|$)/g) || []).length || (s.trim() ? 1 : 0);
    const dupe = [...s.matchAll(/\b([\p{L}]{2,})\s+\1\b/giu)].map((m) => m[1]);
    const issues = [];
    if (/ {2,}/.test(s)) issues.push(t("tc_spaces")); if (/\s+[,.;:!?]/.test(s)) issues.push(t("tc_space_before")); if (/[,.;:!?][^\s\d"')\]}»]/.test(s.replace(/\.\w{2,}/g, ""))) issues.push(t("tc_space_after"));
    if (/(^|[.!?]\s+)[a-zа-яё]/u.test(s)) issues.push(t("tc_capital")); if (dupe.length) issues.push(t("tc_dupes") + ": " + [...new Set(dupe)].join(", "));
    res.replaceChildren(h("table", { class: "tbl" }, [["tc_chars", s.length], ["tc_chars_ns", s.replace(/\s/g, "").length], ["tc_words", words.length], ["tc_sent", sentences], ["tc_read", Math.max(words.length ? 1 : 0, Math.round(words.length / 200))]].map(([k, v]) => h("tr", {}, h("td", {}, t(k)), h("td", {}, String(v))))), issues.length ? h("div", { class: "notice warn" }, h("b", {}, t("tc_issues")), h("ul", {}, issues.map((i) => h("li", {}, i)))) : (s.trim() ? h("div", { class: "notice ok" }, t("tc_ok")) : null), h("p", { class: "muted small" }, t("tc_ai_hint")));
  };
  ta.addEventListener("input", run); run();
  const cases = h("div", { class: "row" }, [["UPPER", (s) => s.toUpperCase()], ["lower", (s) => s.toLowerCase()], [t("tc_trim"), (s) => s.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim()]].map(([l, f]) => btn(l, () => { ta.value = f(ta.value); run(); }, "btn ghost sm")));
  return box(field(t("text"), ta), cases, res);
}
export function jsontool() {
  const ta = h("textarea"), res = h("div");
  const act = (min) => () => { try { const v = JSON.parse(ta.value); ta.value = JSON.stringify(v, null, min ? 0 : 2); res.replaceChildren(h("div", { class: "notice ok" }, t("json_ok"))); } catch (e) { res.replaceChildren(h("div", { class: "notice bad" }, t("json_bad") + ": " + String(e.message).slice(0, 120))); } };
  return box(field("JSON", ta), h("div", { class: "row" }, btn(t("json_pretty"), act(false)), btn(t("json_min"), act(true), "btn ghost")), res);
}
const b64enc = (s) => { const b = new TextEncoder().encode(s); let x = ""; b.forEach((c) => (x += String.fromCharCode(c))); return btoa(x); };
const b64dec = (s) => new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(atob(s.trim()), (c) => c.charCodeAt(0)));
export function base64() {
  const ta = h("textarea"), res = h("div");
  const run = (f) => () => { try { ta.value = f(ta.value); res.replaceChildren(); } catch { res.replaceChildren(h("div", { class: "notice bad" }, t("b64_bad"))); } };
  return box(field(t("text"), ta), h("div", { class: "row" }, btn(t("encode"), run(b64enc)), btn(t("decode"), run(b64dec), "btn ghost")), res);
}
export function hashtool() {
  const ta = h("textarea"), fileIn = h("input", { type: "file" }), res = h("div", { class: "out" });
  const hex = async (buf) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", buf))].map((x) => x.toString(16).padStart(2, "0")).join("");
  fileIn.addEventListener("change", async () => { const f = fileIn.files[0]; if (!f) return; if (f.size > 50 * 1024 * 1024) return toast(t("file_too_big")); res.textContent = `${f.name}\nSHA-256: ${await hex(await f.arrayBuffer())}`; });
  return box(field(t("text"), ta), btn("SHA-256", async () => { res.textContent = "SHA-256: " + await hex(new TextEncoder().encode(ta.value)); }), field(t("hash_file"), fileIn, t("local_only")), res);
}
export function uuidtool() {
  const outEl = h("div", { class: "out" }); const gen = () => { outEl.textContent = Array.from({ length: 5 }, () => crypto.randomUUID()).join("\n"); }; gen();
  return box(btn(t("generate"), gen), outEl, btn(t("copy"), () => copy(outEl.textContent), "btn ghost"));
}
const IMG_OK = ["image/png", "image/jpeg", "image/webp"];
export function imagetool() {
  const f = h("input", { type: "file", accept: "image/png,image/jpeg,image/webp" }), w = h("input", { type: "number", min: "16", max: "4096", placeholder: t("img_width") });
  const fmtSel = select(["image/jpeg", "image/png", "image/webp"], "image/jpeg", (x) => x.split("/")[1].toUpperCase()), q = h("input", { type: "range", min: "30", max: "100", value: "85" });
  const info = h("p", { class: "muted small" }), cv = h("canvas", { width: "1", height: "1" });
  let bmp = null;
  f.addEventListener("change", async () => {
    const file = f.files[0]; if (!file) return;
    if (!IMG_OK.includes(file.type)) return toast(t("img_type"));
    if (file.size > 10 * 1024 * 1024) return toast(t("file_too_big"));
    try { bmp = await createImageBitmap(file); info.textContent = `${bmp.width}×${bmp.height}, ${(file.size / 1024).toFixed(0)} KB — ${t("local_only")}`; w.value = Math.min(bmp.width, 4096); } catch { bmp = null; toast(t("img_bad")); }
  });
  const run = () => {
    if (!bmp) return toast(t("img_pick")); const W = Math.min(4096, Math.max(16, Number(w.value) || bmp.width)), H = Math.round(bmp.height * W / bmp.width);
    cv.width = W; cv.height = H; const c = cv.getContext("2d"); if (fmtSel.value === "image/jpeg") { c.fillStyle = "#fff"; c.fillRect(0, 0, W, H); } c.drawImage(bmp, 0, 0, W, H);
    cv.toBlob((b) => { if (!b) return toast(t("img_bad")); const ext = fmtSel.value.split("/")[1]; const a = h("a", { href: URL.createObjectURL(b), download: `lifehub-image.${ext}` }); document.body.append(a); a.click(); a.remove(); info.textContent = `${W}×${H}, ${(b.size / 1024).toFixed(0)} KB`; }, fmtSel.value, Number(q.value) / 100);
  };
  return box(field(t("img_file"), f, t("img_hint")), h("div", { class: "row" }, field(t("img_width"), w), field(t("img_format"), fmtSel)), field(t("img_quality"), q), btn(t("img_convert"), run), info, cv);
}
