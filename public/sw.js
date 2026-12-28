const CACHE_NAME = "mt-club-offline-v2";
const PRECACHE_URLS = ["/en/offline", "/ar/offline", "/robot-error.png", "/mt-logo.png", "/icon-192.png", "/icon-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const p = url.pathname;
  const isAdmin = p.startsWith("/admin") || /^\/(en|ar)\/admin(\/|$)/.test(p);
  const isApi = p.startsWith("/api/");
  const isNextInternal = p.startsWith("/_next/");
  const isAuth = /^\/(en|ar)\/(login|forgot-password|reset-password|change-password|account-linking)(\/|$)/.test(p) || p === "/login";
  if (isApi || isAdmin || isNextInternal || isAuth || p === "/sw.js" || p === "/manifest.json") return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request, { cache: "no-store" }).catch(async () => {
        const cache = await caches.open(CACHE_NAME);
        const locale = (request.headers.get("accept-language") || "").toLowerCase().startsWith("ar") ? "ar" : "en";
        return (await cache.match("/" + locale + "/offline")) || (await cache.match("/en/offline")) || new Response("Offline", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } });
      })
    );
    return;
  }

  const isStaticAsset = /\.(?:png|jpg|jpeg|webp|svg|ico|css|js|woff2?|ttf|map)$/i.test(p);
  if (isStaticAsset) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request);
        const network = fetch(request).then((res) => {
          if (res && res.ok && res.type === "basic") cache.put(request, res.clone());
          return res;
        }).catch(() => undefined);
        return cached || (await network) || Response.error();
      })
    );
  }
});

self.addEventListener("push", (event) => {
  if (!event.data) return;
  let payload = {};
  try { payload = event.data.json(); } catch { payload = { body: event.data.text() }; }
  const title = payload.title || "MT Club";
  const options = {
    body: payload.body || "You have a new update.",
    icon: "/icon-192.png",
    badge: "/icon-192.png",
    tag: payload.tag,
    data: { url: typeof payload.url === "string" && payload.url ? payload.url : "/notifications" },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const rawUrl = event.notification && event.notification.data ? event.notification.data.url : null;
  const target = new URL(typeof rawUrl === "string" && rawUrl ? rawUrl : "/notifications", self.location.origin);
  if (target.origin !== self.location.origin) return;
  const url = target.href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if (client.url === url && "focus" in client) return client.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow(url);
      return undefined;
    })
  );
});
