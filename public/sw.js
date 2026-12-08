// GiraJob notices worker: shows push notifications and opens the right screen on tap.
// It has no fetch handler and caches nothing, so it never serves stale pages.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { body: event.data ? event.data.text() : "" }; }
  event.waitUntil(
    self.registration.showNotification(data.title || "GiraJob", {
      body: data.body || "",
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      tag: data.id,
      requireInteraction: !!data.urgent,
      data: { link: data.link || "/inicio" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  let url = new URL("/inicio", self.location.origin);
  try {
    const wanted = new URL((event.notification.data && event.notification.data.link) || "/inicio", self.location.origin);
    if (wanted.origin === self.location.origin) url = wanted;
  } catch { /* keep the default */ }
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windows) {
      if ("focus" in client) {
        await client.focus();
        if ("navigate" in client) await client.navigate(url.href).catch(() => {});
        return;
      }
    }
    await self.clients.openWindow(url.href);
  })());
});
