// ملفات التطبيق فقط، ليفتح بلا إنترنت. ولا يُحفظ هنا شيء من بيانات المستخدم.
const CACHE = "custody-8";
const FILES = ["./", "index.html", "style.css", "app.js", "core.js", "store.js", "remote.js", "sheet-script.js", "telegram.js", "qr.js", "theme.js", "sound.js", "sound-library.js", "sounds/ui_water_tap.wav", "sounds/ui_water_move.wav", "sounds/ui_water_open.wav", "sounds/ui_water_close.wav", "sounds/ui_water_success.wav", "sounds/ui_water_error.wav", "mtcute.wasm", "manifest.webmanifest", "icon-180.png", "icon-192.png", "icon-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((all) => Promise.all(all.filter((k) => k.startsWith("custody-") && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const fresh = await fetch(e.request, { cache: "no-cache", signal: AbortSignal.timeout(4000) });
      if (fresh.ok) await cache.put(e.request, fresh.clone());
      return fresh;
    } catch {
      return (await cache.match(e.request, { ignoreSearch: true })) ?? (await cache.match("index.html"));
    }
  })());
});
