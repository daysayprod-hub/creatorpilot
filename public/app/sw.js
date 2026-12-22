// Shows local reminders requested by the page. No push, no network.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window" }).then((l) => (l[0] ? l[0].focus() : self.clients.openWindow("/app/#/t/todo"))));
});
self.addEventListener("push", (e) => {
  let d = {}; try { d = e.data.json(); } catch {}
  const m = Math.round(Math.abs(d.left || 0) / 60), body = d.left >= 0 ? (m >= 60 ? Math.floor(m / 60) + " h " + (m % 60) + " min" : m + " min") : "overdue";
  e.waitUntil(self.registration.showNotification(d.title || "LifeHub", { body, tag: "lh-" + (d.title || "") }));
});
