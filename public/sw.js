/* RDH Coaching service worker: notifications only. It doesn't cache pages or data. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (e) => {
  let m = {};
  try { m = e.data ? e.data.json() : {}; } catch { m = {}; }
  const title = typeof m.title === "string" && m.title ? m.title.slice(0, 60) : "RDH Coaching";
  const body = typeof m.body === "string" ? m.body.slice(0, 200) : "";
  const url = typeof m.url === "string" && m.url.startsWith("/") && !m.url.startsWith("//") ? m.url : "/app";
  e.waitUntil(self.registration.showNotification(title, {
    body, tag: typeof m.tag === "string" ? m.tag : undefined, renotify: m.renotify === true && typeof m.tag === "string" && m.tag !== "", data: { url },
    icon: "/icons/royal/icon-192.png?v=2", badge: "/icons/royal/icon-192.png?v=2",
  }));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || "/app", self.location.origin).href;
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of all) {
      if (new URL(c.url).origin === self.location.origin && "focus" in c) { await c.focus(); if ("navigate" in c) await c.navigate(url).catch(() => {}); return; }
    }
    await self.clients.openWindow(url);
  })());
});
