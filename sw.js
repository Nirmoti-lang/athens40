// רשת קודם (כדי לקבל עדכונים), ובלי רשת: העותק השמור
const C = "athens40-v1";
const CORE = ["./", "data.js", "manifest.webmanifest", "icon-192.png", "icon-180.png"];
self.addEventListener("install", e => e.waitUntil(caches.open(C).then(c => c.addAll(CORE)).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith("athens40-") && x !== C).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  const r = e.request, u = new URL(r.url);
  const font = /fonts\.(googleapis|gstatic)\.com$/.test(u.hostname);
  if (r.method !== "GET" || (u.origin !== location.origin && !font)) return;
  const save = res => { if (res.ok || res.type === "opaque") { const k = res.clone(); caches.open(C).then(c => c.put(r, k)); } return res; };
  if (font) { e.respondWith(caches.match(r).then(m => m || fetch(r).then(save))); return; }
  const net = fetch(r, { cache: "no-cache" }).then(save);
  const slow = new Promise(ok => setTimeout(ok, 3000)).then(() => caches.match(r, { ignoreSearch: true })).then(m => m || net);
  e.respondWith(Promise.race([net, slow]).catch(() => caches.match(r, { ignoreSearch: true }).then(m => m || caches.match("./"))));
});
