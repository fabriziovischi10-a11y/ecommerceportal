/* App «Portal» (2026-12-28). Solo muestra «Sin internet» cuando una página no carga.
   NO guarda copias de las apps ni datos: siempre se ve lo último publicado. */
const CACHE = "portal-sin-internet-v1", PAGINA = "/ecommerceportal/sin-internet.html";
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.add(new Request(PAGINA, { cache: "reload" })))); self.skipWaiting(); });
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("portal-sin-internet-") && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  if (e.request.mode !== "navigate" || e.request.method !== "GET") return;
  e.respondWith(fetch(e.request).catch(() => caches.match(PAGINA).then(r => r || Response.error())));
});
