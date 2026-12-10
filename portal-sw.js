/* CPA360 — member portal service worker (scope ./portal). Makes the portal installable as an app,
   keeps the app shell available offline (network first, cached copy when there's no signal) and shows
   notifications sent by the member-push Edge Function. Member data itself is never cached here — the
   page keeps the member's last-seen details on their own phone (src/portal.js). Staff pages are outside
   this worker's scope and are never touched. */
const CACHE = "cpa360-portal-v3";
const SHELL = ["portal.html", "src/portal.js", "config.js", "portal.webmanifest",
  "assets/site/logo.svg", "assets/site/logo-reverse.svg", "assets/site/icons/android-chrome-192x192.png", "assets/site/icons/favicon.svg"];
const base = new URL("./", self.location).href;
const shellUrls = SHELL.map((p) => base + p);

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(shellUrls.map((u) => c.add(u).catch(() => null)))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("cpa360-portal-") && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

function cacheable(req) {
  if (req.method !== "GET") return false;
  const u = new URL(req.url);
  if (u.origin === self.location.origin) return shellUrls.includes(u.origin + u.pathname);
  return u.hostname === "fonts.googleapis.com" || u.hostname === "fonts.gstatic.com";
}
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (!cacheable(req)) return;                       // API calls and everything else go straight to the network
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await Promise.race([fetch(req), new Promise((_, rej) => setTimeout(() => rej(new Error("slow")), 6000))]);
      if (res && (res.ok || res.type === "opaque")) cache.put(req, res.clone()).catch(() => {});
      return res;
    } catch (err) {
      const hit = await cache.match(req, { ignoreSearch: true });
      if (hit) return hit;
      throw err;
    }
  })());
});

self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { title: "Member portal", body: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(d.title || "Member portal", {
    body: d.body || "", tag: d.tag || undefined, renotify: !!d.tag,
    icon: base + "assets/site/icons/android-chrome-192x192.png", badge: base + "assets/site/icons/favicon-32x32.png",
    data: { url: d.url || base + "portal.html" },
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || base + "portal.html";
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const w of wins) {
      if (w.url.startsWith(base + "portal.html")) { try { await w.navigate(url); } catch (x) {} return w.focus(); }
    }
    return self.clients.openWindow(url);
  })());
});
