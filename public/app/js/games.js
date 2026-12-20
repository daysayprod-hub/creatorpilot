import { h, t, state, api, toast, errText, btn, ls, refreshMe, go } from "./core.js";

const box = (...k) => h("div", { class: "card stack" }, ...k);
const shuffle = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const needLogin = () => h("div", { class: "notice warn" }, t("login_required"), " ", h("a", { href: "#/login" }, t("login")));

// ---------- Server-verified games (quiz / riddle / math) ----------
export function serverGame(game) {
  if (!state.me) return needLogin();
  if (!state.cfg.features.games) return h("div", { class: "notice warn" }, t("unavailable"));
  const root = h("div", { class: "stack" });
  const start = async () => {
    root.replaceChildren(h("p", {}, t("loading")));
    let s; try { s = await api("POST", "/api/games/start", { game, language: state.lang }); } catch (e) { return root.replaceChildren(h("div", { class: "notice bad" }, errText(e))); }
    const answers = []; let i = 0;
    const ask = () => {
      const q = s.questions[i]; const prog = h("p", { class: "muted small" }, `${i + 1} / ${s.questions.length}`);
      const next = (a) => { answers.push(a); i++; i < s.questions.length ? ask() : finish(); };
      let body;
      if (game === "quiz") body = q.options.map((o, k) => h("button", { type: "button", class: "opt", onclick: () => next(k) }, o));
      else { const inp = h("input", { autocomplete: "off", inputmode: game === "math" ? "numeric" : "text", "aria-label": t("answer") }); inp.addEventListener("keydown", (e) => e.key === "Enter" && next(inp.value)); body = [inp, btn(t("next"), () => next(inp.value))]; setTimeout(() => inp.focus(), 0); }
      root.replaceChildren(h("div", { class: "card stack" }, prog, h("h2", {}, q.q), body));
    };
    const finish = async () => {
      root.replaceChildren(h("p", {}, t("loading")));
      try {
        const r = await api("POST", "/api/games/finish", { token: s.token, answers, language: state.lang });
        await refreshMe().catch(() => {});
        root.replaceChildren(h("div", { class: "card stack" }, h("h2", {}, `${r.correct} / ${r.total}`), h("p", {}, `${t("score")}: ${r.score}${r.dailyBonus ? ` (+${r.dailyBonus} ${t("daily_bonus")})` : ""}`),
          (r.achievements || []).map((a) => h("div", { class: "notice ok" }, "🏆 " + (state.cfg.achievements[a] ? state.cfg.achievements[a][state.lang] : a))), btn(t("play_again"), start), h("a", { class: "btn ghost", href: "#/leaderboard" }, t("leaderboard"))));
      } catch (e) { root.replaceChildren(h("div", { class: "notice bad" }, errText(e)), btn(t("play_again"), start)); }
    };
    ask();
  };
  root.append(h("p", { class: "muted" }, t("game_" + game + "_intro")), btn(t("start"), start));
  return root;
}

// ---------- Local games (unranked, no points: nothing to verify server-side) ----------
export function memory() {
  const sym = ["🍎", "🚀", "🎧", "🐱", "🌵", "⚡", "🎲", "🍕"]; let cards, open, matched, moves;
  const grid = h("div", { class: "mem" }), info = h("p", { class: "muted" });
  const reset = () => { cards = shuffle([...sym, ...sym]); open = []; matched = new Set(); moves = 0; draw(); };
  const draw = () => {
    grid.replaceChildren(...cards.map((c, i) => h("button", { type: "button", "aria-label": `${i + 1}`, onclick: () => click(i) }, open.includes(i) || matched.has(i) ? c : "?")));
    info.textContent = matched.size === 16 ? t("mem_win").replace("{n}", moves) : `${t("moves")}: ${moves}`;
  };
  const click = (i) => {
    if (open.includes(i) || matched.has(i) || open.length >= 2) return; open.push(i); draw();
    if (open.length === 2) { moves++; const [a, b] = open; if (cards[a] === cards[b]) { matched.add(a); matched.add(b); open = []; draw(); } else setTimeout(() => { open = []; draw(); }, 700); }
  };
  reset(); return box(h("p", { class: "muted small" }, t("local_game_note")), grid, info, btn(t("restart"), reset, "btn ghost"));
}
export function tictactoe() {
  let b, over; const L = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
  const win = (x) => L.find(([a, c, d]) => x[a] && x[a] === x[c] && x[a] === x[d]);
  const grid = h("div", { class: "ttt" }), info = h("p", { class: "muted" });
  const minimax = (x, isO) => { const w = win(x); if (w) return x[w[0]] === "O" ? 1 : -1; if (x.every(Boolean)) return 0; let bs = isO ? -2 : 2; x.forEach((v, i) => { if (v) return; x[i] = isO ? "O" : "X"; const s = minimax(x, !isO); x[i] = null; bs = isO ? Math.max(bs, s) : Math.min(bs, s); }); return bs; };
  const aiMove = () => { let bi = -1, bs = -2; b.forEach((v, i) => { if (v) return; b[i] = "O"; const s = minimax(b, false); b[i] = null; if (s > bs) { bs = s; bi = i; } }); if (bi >= 0) b[bi] = "O"; };
  const draw = () => { grid.replaceChildren(...b.map((v, i) => h("button", { type: "button", "aria-label": `${i + 1}`, onclick: () => play(i) }, v || ""))); const w = win(b); info.textContent = w ? (b[w[0]] === "X" ? t("ttt_win") : t("ttt_lose")) : b.every(Boolean) ? t("ttt_draw") : t("ttt_turn"); over = !!w || b.every(Boolean); };
  const play = (i) => { if (over || b[i]) return; b[i] = "X"; if (!win(b) && !b.every(Boolean)) aiMove(); draw(); };
  const reset = () => { b = Array(9).fill(null); draw(); }; reset();
  return box(h("p", { class: "muted small" }, t("local_game_note")), grid, info, btn(t("restart"), reset, "btn ghost"));
}
export function slider() {
  let tiles; const grid = h("div", { class: "slide" }), info = h("p", { class: "muted" });
  const solved = () => tiles.every((v, i) => v === (i + 1) % 16);
  const draw = () => { grid.replaceChildren(...tiles.map((v, i) => h("button", { type: "button", class: v === 0 ? "empty" : "", "aria-label": String(v), onclick: () => move(i) }, v || ""))); info.textContent = solved() ? t("slide_win") : t("slide_hint"); };
  const move = (i) => { const z = tiles.indexOf(0), r = Math.floor(i / 4), c = i % 4, zr = Math.floor(z / 4), zc = z % 4; if (Math.abs(r - zr) + Math.abs(c - zc) === 1) { [tiles[i], tiles[z]] = [tiles[z], tiles[i]]; draw(); } };
  const reset = () => { tiles = [...Array(16).keys()].map((i) => (i + 1) % 16); let z = 15; for (let k = 0; k < 200; k++) { const n = [z - 4, z + 4, z % 4 ? z - 1 : -1, z % 4 < 3 ? z + 1 : -1].filter((x) => x >= 0 && x < 16); const m = n[crypto.getRandomValues(new Uint32Array(1))[0] % n.length]; [tiles[z], tiles[m]] = [tiles[m], tiles[z]]; z = m; } draw(); }; // random walk keeps it solvable
  reset(); return box(h("p", { class: "muted small" }, t("local_game_note")), grid, info, btn(t("restart"), reset, "btn ghost"));
}

// ---------- Learning ----------
const WORDS = [["apple","яблоко"],["house","дом"],["water","вода"],["book","книга"],["friend","друг"],["city","город"],["time","время"],["work","работа"],["family","семья"],["food","еда"],["morning","утро"],["night","ночь"],["street","улица"],["window","окно"],["door","дверь"],["table","стол"],["chair","стул"],["school","школа"],["teacher","учитель"],["student","студент"],["market","рынок"],["money","деньги"],["train","поезд"],["ticket","билет"],["weather","погода"],["summer","лето"],["winter","зима"],["happy","счастливый"],["small","маленький"],["big","большой"],["fast","быстрый"],["slow","медленный"],["to eat","есть"],["to sleep","спать"],["to read","читать"],["to write","писать"],["to learn","учить"],["to travel","путешествовать"],["to buy","покупать"],["to help","помогать"]];
export function flashcards() {
  const dir = h("select", {}, h("option", { value: "en" }, "EN → RU"), h("option", { value: "ru" }, "RU → EN"));
  let deck = shuffle(WORDS), i = 0, shown = false, known = 0; const card = h("div", { class: "card stack" }), info = h("p", { class: "muted small" });
  const draw = () => {
    if (i >= deck.length) { card.replaceChildren(h("h2", {}, `${t("cards_done")}: ${known} / ${deck.length}`), btn(t("restart"), () => { deck = shuffle(WORDS); i = 0; known = 0; shown = false; draw(); })); return; }
    const [en, ru] = deck[i], front = dir.value === "en" ? en : ru, back = dir.value === "en" ? ru : en;
    info.textContent = `${i + 1} / ${deck.length}`;
    card.replaceChildren(h("h2", {}, front), shown ? h("h2", { class: "muted" }, back) : null, shown ? h("div", { class: "row" }, btn(t("know"), () => { known++; i++; shown = false; draw(); }), btn(t("dont_know"), () => { i++; shown = false; draw(); }, "btn ghost")) : btn(t("show_answer"), () => { shown = true; draw(); }));
  };
  dir.addEventListener("change", () => { shown = false; draw(); }); draw();
  return box(h("label", { class: "field" }, h("span", { class: "flabel" }, t("direction")), dir), info, card);
}
export function digits() {
  let n = 3; const root = h("div", { class: "stack" });
  const round = () => {
    const seq = Array.from({ length: n }, () => crypto.getRandomValues(new Uint32Array(1))[0] % 10).join("");
    const shownEl = h("div", { class: "card" }, h("h1", {}, seq)); root.replaceChildren(h("p", { class: "muted" }, `${t("mem_level")} ${n - 2}`), shownEl);
    setTimeout(() => { const inp = h("input", { inputmode: "numeric", autocomplete: "off", "aria-label": t("answer") }); const chk = () => { if (inp.value.trim() === seq) { n++; toast(t("correct")); round(); } else { root.replaceChildren(h("div", { class: "notice bad" }, `${t("wrong")} ${seq}`), h("p", {}, `${t("mem_best")}: ${n - 3}`), btn(t("play_again"), () => { n = 3; round(); })); } }; inp.addEventListener("keydown", (e) => e.key === "Enter" && chk()); root.replaceChildren(h("p", { class: "muted" }, t("mem_recall")), inp, btn(t("check"), chk)); inp.focus(); }, 1000 + n * 450);
  };
  root.append(h("p", { class: "muted" }, t("mem_digits_intro")), btn(t("start"), round)); return box(root);
}
export function mathPractice() {
  const lvl = h("select", {}, [1, 2, 3].map((l) => h("option", { value: l }, t("level") + " " + l)));
  const root = h("div", { class: "stack" }); let score = 0, total = 0;
  const r = (a, b) => a + (crypto.getRandomValues(new Uint32Array(1))[0] % (b - a + 1));
  const next = () => {
    const L = Number(lvl.value), op = ["+", "−", "×"][r(0, L > 1 ? 2 : 1)], a = r(2, 10 ** L), b = r(2, op === "×" ? 9 + L : 10 ** L), ans = op === "+" ? a + b : op === "−" ? a - b : a * b;
    const inp = h("input", { inputmode: "numeric", "aria-label": t("answer") }); const chk = () => { total++; if (Number(inp.value) === ans) { score++; toast(t("correct")); } else toast(`${t("wrong")} ${ans}`); next(); }; inp.addEventListener("keydown", (e) => e.key === "Enter" && chk());
    root.replaceChildren(h("h2", {}, `${a} ${op} ${b} = ?`), inp, h("div", { class: "row" }, btn(t("check"), chk), h("span", { class: "muted" }, `${score} / ${total}`))); inp.focus();
  };
  lvl.addEventListener("change", () => { score = total = 0; next(); }); next();
  return box(h("label", { class: "field" }, h("span", { class: "flabel" }, t("level")), lvl), root, h("p", { class: "muted small" }, t("local_game_note")));
}
