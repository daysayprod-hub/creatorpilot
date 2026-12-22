import { api, state, ls, t } from "./core.js";
import { dueMs } from "./views.js";
const KEY = "lh_notify", LAST = "lh_notified";
const HR = 3600e3;
export const supported = () => "Notification" in window && "serviceWorker" in navigator;
export const isOn = () => supported() && ls.get(KEY) === "1" && Notification.permission === "granted";
export async function setOn(on) {
  if (!on) { ls.set(KEY, "0"); await unsubscribe(); return false; }
  if (!supported()) return false;
  const p = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
  if (p !== "granted") { ls.set(KEY, "0"); return false; }
  ls.set(KEY, "1"); start(); await subscribe(); return true;
}
const b64 = (u) => Uint8Array.from(atob(u.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
let pushOn = false;
export async function subscribe() {
  try {
    if (!("PushManager" in window)) return false;
    const { key } = await api("GET", "/api/push/key"); if (!key) return false;
    const reg = await navigator.serviceWorker.register("/app/sw.js", { scope: "/app/" }); await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(key) }));
    const j = sub.toJSON(); await api("POST", "/api/push/subscribe", { endpoint: j.endpoint, keys: j.keys }); pushOn = true; return true;
  } catch { return false; }
}
export async function unsubscribe() {
  try { const reg = await navigator.serviceWorker.getRegistration("/app/"); const sub = await reg?.pushManager.getSubscription(); if (sub) { await api("POST", "/api/push/unsubscribe", { endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe(); } } catch {}
  pushOn = false;
}
// reminder interval: 2h, or 1h when under 8h remain
export const intervalFor = (left) => (left < 8 * HR ? HR : 2 * HR);
export function due(it, now, last) {
  const ms = dueMs(it); if (ms === null || it.done) return false;
  const left = ms - now; if (left < 0 && now - ms > 24 * HR) return false;
  return !last || now - last >= intervalFor(Math.max(left, 0));
}
let items = [], timer = 0, fetched = 0;
async function refresh() {
  const all = await Promise.all(["todo", "goal", "event"].map((k) => api("GET", "/api/items?kind=" + k).then((r) => r.items).catch(() => [])));
  items = all.flat(); fetched = Date.now();
}
async function tick() {
  if (!isOn() || !state.me || pushOn) return;
  if (Date.now() - fetched > 5 * 60e3) await refresh();
  let seen = {}; try { seen = JSON.parse(ls.get(LAST) || "{}"); } catch {}
  const now = Date.now(), reg = await navigator.serviceWorker.getRegistration("/app/");
  if (!reg) return;
  for (const it of items) {
    if (!due(it, now, seen[it.id])) continue;
    seen[it.id] = now;
    const left = dueMs(it) - now;
    reg.showNotification(it.title, { body: left >= 0 ? t("time_left") + ": " + Math.max(1, Math.round(left / 60e3)) + " " + t("u_m") : t("overdue"), tag: it.id });
  }
  ls.set(LAST, JSON.stringify(seen));
}
export function start() {
  if (!supported() || timer) return;
  navigator.serviceWorker.register("/app/sw.js", { scope: "/app/" }).catch(() => {});
  timer = setInterval(tick, 60e3); setTimeout(tick, 3000); subscribe();
}
