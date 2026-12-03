// Service worker של אתונה 40.
// עובד בלי רשת מהפתיחה השנייה. מעלים גרסה ב-version.js ואז כל המטמונים הישנים נמחקים לבד.
importScripts("version.js");

const STATIC = `athens40-static-${APP_VERSION}`;
const TILES = "athens40-tiles";
const TILE_LIMIT = 600;

// קבצי האפליקציה. contacts.js אופציונלי, ולכן מחוץ לרשימה שחייבת להצליח.
const CORE = [
  "./",
  "index.html",
  "app.css",
  "version.js",
  "data.js",
  "nico.webp",
  "manifest.webmanifest",
  "icon-180.png",
  "icon-192.png",
  "icon-512.png",
  "icon-mask.png",
  "share.png",
  "js/app.js",
  "js/ask.js",
  "js/backend.js",
  "js/chat.js",
  "js/group.js",
  "js/harness.js",
  "js/icons.js",
  "js/install.js",
  "js/map.js",
  "js/model.js",
  "js/nav.js",
  "js/nikola.js",
  "js/place.js",
  "js/plan.js",
  "js/state.js",
  "js/util.js",
  "js/views.js",
  "js/who.js",
  "vendor/fonts/assistant-hebrew-wght-normal.woff2",
  "vendor/fonts/assistant-latin-wght-normal.woff2",
  "vendor/fonts/eb-garamond-greek-wght-normal.woff2",
  "vendor/fonts/eb-garamond-latin-ext-wght-normal.woff2",
  "vendor/fonts/eb-garamond-latin-wght-normal.woff2",
  "vendor/fonts/frank-ruhl-libre-hebrew-wght-normal.woff2",
  "vendor/fonts/frank-ruhl-libre-latin-wght-normal.woff2",
  "vendor/leaflet/leaflet.js",
  "vendor/leaflet/leaflet.css",
  "vendor/leaflet/leaflet.markercluster.js",
  "vendor/leaflet/MarkerCluster.css",
  "vendor/leaflet/images/layers.png",
  "vendor/firebase/firebase-ai.js",
  "vendor/firebase/firebase-app-check.js",
  "vendor/firebase/firebase-app.js",
  "vendor/firebase/firebase-firestore.js",
  "vendor/ui-sdk/web.js",
  "vendor/ui-sdk/web.css",
  "vendor/ui-sdk/web/accordion.js",
  "vendor/ui-sdk/web/carousel.js",
  "vendor/ui-sdk/web/chunks/0eRGibL6.js",
  "vendor/ui-sdk/web/chunks/5A9w2ULz.js",
  "vendor/ui-sdk/web/chunks/B0f2j6zz.js",
  "vendor/ui-sdk/web/chunks/B3-APaNf.js",
  "vendor/ui-sdk/web/chunks/B7EgSgjQ.js",
  "vendor/ui-sdk/web/chunks/BJj3oS29.js",
  "vendor/ui-sdk/web/chunks/BNSvTCpr.js",
  "vendor/ui-sdk/web/chunks/BQeduZqT.js",
  "vendor/ui-sdk/web/chunks/BgBB013u.js",
  "vendor/ui-sdk/web/chunks/BgsKhHDm.js",
  "vendor/ui-sdk/web/chunks/Bjiy_F2N.js",
  "vendor/ui-sdk/web/chunks/BtVkQf3z.js",
  "vendor/ui-sdk/web/chunks/By30h-7B.js",
  "vendor/ui-sdk/web/chunks/C1zqYpy2.js",
  "vendor/ui-sdk/web/chunks/C7tt0T3n.js",
  "vendor/ui-sdk/web/chunks/CFODo-m2.js",
  "vendor/ui-sdk/web/chunks/CL4wjam9.js",
  "vendor/ui-sdk/web/chunks/CMg-8UVf.js",
  "vendor/ui-sdk/web/chunks/Cg-ZmRhS.js",
  "vendor/ui-sdk/web/chunks/DC08tnkE.js",
  "vendor/ui-sdk/web/chunks/DSUI3yI-.js",
  "vendor/ui-sdk/web/chunks/DT3Hb76X.js",
  "vendor/ui-sdk/web/chunks/DY75g3-W.js",
  "vendor/ui-sdk/web/chunks/Dc1xK3Ii.js",
  "vendor/ui-sdk/web/chunks/DdaCLml8.js",
  "vendor/ui-sdk/web/chunks/Dh8MLjQO.js",
  "vendor/ui-sdk/web/chunks/DjRcw3Y0.js",
  "vendor/ui-sdk/web/chunks/Djdv-16J.js",
  "vendor/ui-sdk/web/chunks/DnFXe_lF.js",
  "vendor/ui-sdk/web/chunks/DwDilCo2.js",
  "vendor/ui-sdk/web/chunks/F37aF4-L.js",
  "vendor/ui-sdk/web/chunks/LyB6XIbN.js",
  "vendor/ui-sdk/web/chunks/Vk-rVi16.js",
  "vendor/ui-sdk/web/chunks/XsM0J1Ex.js",
  "vendor/ui-sdk/web/chunks/asSN9iEp.js",
  "vendor/ui-sdk/web/chunks/l4aQIg22.js",
  "vendor/ui-sdk/web/chunks/wHdS_QYM.js",
  "vendor/ui-sdk/web/drawer.js",
  "vendor/ui-sdk/web/toggle.js",
];
const OPTIONAL = ["contacts.js"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(STATIC);
      // כל קבצי CORE חייבים להצליח: אחרת ההתקנה נכשלת והמטמון הקודם נשאר חי. רק OPTIONAL יכול להיכשל בשקט
      await cache.addAll(CORE.map((url) => new Request(url, { cache: "reload" })));
      await Promise.all(OPTIONAL.map((url) => cache.add(new Request(url, { cache: "reload" })).catch(() => {})));
    })()
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith("athens40-") && name !== STATIC && name !== TILES) await caches.delete(name);
      }
      await self.clients.claim();
    })()
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.hostname === "tile.openstreetmap.org") return event.respondWith(tile(request));
  if (url.origin === location.origin) return event.respondWith(appFile(request, event));
});

// הגרסה החדשה מחכה עד שהמשתמש מאשר עדכון (או שכל החלונות נסגרים), כדי לא למחוק קבצים מתחת לחלון פתוח
self.addEventListener("message", (event) => {
  if (event.data === "skip") self.skipWaiting();
});

// קבצי האפליקציה: מהמטמון של הגרסה בלבד. עדכון קורה רק דרך העלאת APP_VERSION
async function appFile(request, event) {
  const cache = await caches.open(STATIC);
  const cached = await cache.match(request, { ignoreSearch: true });
  if (cached) return cached;
  try {
    const fresh = await fetch(request);
    if (fresh.ok) {
      const u = new URL(request.url);
      u.search = "";
      event.waitUntil(cache.put(u.href, fresh.clone()));
    }
    return fresh;
  } catch {
    if (request.mode === "navigate") return (await cache.match("index.html")) || (await cache.match("./"));
    return Response.error();
  }
}

// אריחי מפה שנצפו נשמרים, עם תקרה
async function tile(request) {
  const cache = await caches.open(TILES);
  const cached = await cache.match(request);
  if (cached) return cached;
  try {
    const response = await fetch(request);
    if (response.ok) {
      await cache.put(request, response.clone());
      const keys = await cache.keys();
      for (let i = 0; i < keys.length - TILE_LIMIT; i++) await cache.delete(keys[i]);
    }
    return response;
  } catch {
    return Response.error();
  }
}
