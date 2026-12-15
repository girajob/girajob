// GiraJob notices worker: shows push notifications and opens the right screen on tap.
// It caches the offline page and the face-reading models (immutable files): pages always come from the network, and the offline page shows
// only when a page cannot load at all (no connection). It never serves stale pages.
const OFFLINE = "gj-offline-v1";
const MODELS = "gj-face-models-v1";
self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(caches.open(OFFLINE).then((c) => c.addAll(["/offline.html", "/icon-192.png"])).catch(() => {}));
});
self.addEventListener("activate", (event) => event.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith("gj-offline-") && k !== OFFLINE) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  if (req.mode === "navigate") {
    // no-cache: always ask the server (a quick 304 when nothing changed), so a published update shows on the next open.
    event.respondWith(fetch(req, { cache: "no-cache" }).catch(() => fetch(req)).catch(async () => (await caches.match("/offline.html")) || Response.error()));
    return;
  }
  // Face reading models never change: keep them after the first download so the next selfie/gate opens fast.
  if (new URL(req.url).pathname.startsWith("/models/face/")) {
    event.respondWith((async () => {
      const cache = await caches.open(MODELS);
      const hit = await cache.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone()).catch(() => {});
      return res;
    })());
    return;
  }
  if (new URL(req.url).pathname === "/icon-192.png") {
    event.respondWith(fetch(req).catch(async () => (await caches.match("/icon-192.png")) || Response.error()));
  }
});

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
