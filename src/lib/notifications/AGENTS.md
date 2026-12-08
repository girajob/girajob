# src/lib/notifications
- Web push uses Web Crypto (src/lib/notifications/webpush.server.ts), not the web-push package, because the server runtime is not Node. The VAPID pair is derived from the single VAPID_PRIVATE_KEY secret; the browser gets the public half from getPushPublicKey. public/sw.js is a push-only worker (no fetch handler, no caching) — never add caching to it.
