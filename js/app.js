// אתחול: ניתוב בין המסכים, כרטיס המקום, גלילה שנשמרת ורישום ה-service worker.
import { $, $$, toast } from "./util.js";
import { startRouter, route, go, closePlace, onQuietRoute } from "./nav.js";
import { homeView, topicView, collectionView } from "./views.js";
import { planView } from "./plan.js";
import { chatView, viewerBody } from "./chat.js";
import { bigBody } from "./place.js";
import { joinBody, groupBody, requestJoin, meBody, askIfBooked } from "./who.js";
import * as G from "./group.js";
import { mapView, mapShown, legendBody } from "./map.js";
import { initSheet, showPlace, hidePlace } from "./place.js";
import { askBody, butlerButton, refreshUrgent } from "./ask.js";
import { initInstall, installGate, isIos, isInstalled } from "./install.js";
import { icon } from "./icons.js";
import { h } from "./util.js";

const VIEWS = {
  home: homeView,
  t: (r) => topicView(r.arg),
  c: (r) => collectionView(r.arg),
  plan: (r) => planView(r.arg),
  saved: (r) => planView(r.arg),
  chat: (r) => chatView(r.arg),
  map: mapView,
};
const TAB_OF = { home: "home", t: "home", c: "home", map: "map", saved: "plan", plan: "plan", chat: "chat" };
const TITLES = { map: "מפה", plan: "התוכנית", saved: "התוכנית", chat: "הודעות" };

const bar = $("#bar");
const view = $("#view");
const legend = $("#legend");
const OVERLAYS = {
  "~legend": [legend, "#legendMount", legendBody],
  "~join": [$("#join"), "#joinMount", joinBody],
  "~img": [$("#photo"), "#photoMount", viewerBody],
  "~group": [$("#group"), "#groupMount", groupBody],
  "~ask": [$("#ask"), "#askMount", askBody],
  "~me": [$("#me"), "#meMount", meBody],
  "~big": [$("#photo"), "#photoMount", bigBody],
};
const scrolls = new Map();
let currentKey = null;
let currentRoute = route;

history.scrollRestoration = "manual";

const butler = butlerButton();
const net = h("span", { class: "net", role: "status" });
function paintNet() {
  const off = G.enabled && !G.isOnline();
  const text = !G.enabled ? "" : off ? "בלי רשת" : G.quotaHit() ? "הסנכרון נח עד הבוקר" : G.pendingCount() ? `ממתין לרשת (${G.pendingCount()})` : "";
  net.replaceChildren(...(text ? [icon(off ? "cloudoff" : "clock", "inl"), text] : []));
  net.hidden = !text;
}

function draw(r) {
  const out = (VIEWS[r.view] || VIEWS.home)(r);
  bar.replaceChildren(out.bar);
  refreshUrgent(butler);
  const hero = out.bar.querySelector(".hero-row");
  if (hero) hero.insertBefore(butler, hero.lastElementChild);
  else out.bar.append(butler);
  out.bar.append(net);
  view.replaceChildren(...out.main);
  document.body.dataset.view = VIEWS[r.view] ? r.view : "home";
  $("#ver")?.replaceChildren(APP_VERSION);
  document.title = ["אתונה 40", TITLES[r.view]].filter(Boolean).join(" · ");
}

function syncTabs(r) {
  const current = TAB_OF[r.view] || "home";
  $$("nav.tabs a").forEach((a) => (a.dataset.tab === current ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  syncBadges();
}

async function syncOverlays(r) {
  await customElements.whenDefined("ui-drawer");
  const overlay = OVERLAYS[r.place];
  for (const [key, [drawer]] of Object.entries(OVERLAYS)) if (key !== r.place && drawer.open) drawer.open = false;
  if (overlay) {
    await hidePlace();
    $(overlay[1]).replaceChildren(overlay[2]());
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    if (route.place !== r.place) return;
    overlay[0].open = true;
    if (r.view === "map") mapShown();
    return;
  }
  if (!r.place) {
    await hidePlace();
    if (r.view === "map") mapShown();
    return;
  }
  if ((await showPlace(r.place)) === false) return go(r.base, { replace: true, fresh: false });
  if (r.view === "map") mapShown();
}

function syncBadges() {
  const unread = G.enabled && G.joined() ? G.unreadCount() : 0;
  const chat = $("#chatBadge");
  chat.textContent = unread > 9 ? "9+" : unread || "";
  chat.hidden = !unread;
  const plan = $("#savedBadge");
  const mine = G.mineCount();
  plan.textContent = mine || "";
  plan.hidden = !mine;
}

function onRoute(r, { fresh }) {
  currentRoute = r;
  if (r.view === "t" && r.arg === "event") return go("days", { replace: true });
  const key = `${r.view}/${r.arg || ""}`;
  if (key !== currentKey) {
    if (currentKey) scrolls.set(currentKey, scrollY);
    document.body.classList.remove("kb");
    draw(r);
    currentKey = key;
    scrollTo(0, fresh ? 0 : scrolls.get(key) || 0);
    if (r.view === "map") requestAnimationFrame(mapShown);
    if (!fresh) view.focus({ preventScroll: true });
  }
  syncTabs(r);
  syncOverlays(r);
}

document.addEventListener("saved-change", () => {
  syncTabs(currentRoute);
  if (currentRoute.view === "saved" || currentRoute.view === "plan") {
    const y = scrollY;
    draw(currentRoute);
    scrollTo(0, y);
  }
});

$$("nav.tabs a").forEach((a) =>
  a.addEventListener("click", (event) => {
    if (a.getAttribute("aria-current") === "page" && !route.place) {
      event.preventDefault();
      const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (scrollY > 0) scrollTo({ top: 0, behavior: smooth ? "smooth" : "auto" });
      else if (route.view !== "home" && a.dataset.tab === "home") go("");
    }
  })
);

for (const [key, [drawer]] of Object.entries(OVERLAYS)) {
  drawer.addEventListener("openchange", (event) => {
    if (!event.detail.value && route.place === key) closePlace();
  });
}
document.addEventListener("chat-change", syncBadges);
document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && askIfBooked());
document.addEventListener("net-change", paintNet);
document.addEventListener("saved-change", () => refreshUrgent(butler));
document.addEventListener("group-change", syncBadges);

function boot() {
  initSheet();
  initInstall();
  startRouter(onRoute);
  G.startGroup();
  paintNet();
  if (G.enabled && !G.joined() && (arrived || (isInstalled() && !G.hasCode()))) setTimeout(() => requestJoin(null, { replace: true }), 50);
}

// הקוד מגיע בכתובת (?g=). באייפון בדפדפן משאירים אותו בכתובת, כדי שהאייקון במסך הבית ישמור אותו
const arrived = G.adoptCodeFromUrl(isIos && !isInstalled());
if (!isIos) {
  document.head.append(h("link", { rel: "manifest", href: "manifest.webmanifest" }));
}
const gate = G.enabled ? installGate(() => (gate?.remove(), document.body.classList.remove("gated"), boot())) : null;
if (gate) {
  document.body.classList.add("gated");
  document.body.prepend(gate);
  history.scrollRestoration = "manual";
} else boot();

onQuietRoute((r) => {
  currentRoute = r;
  currentKey = `${r.view}/${r.arg || ""}`;
});

if ("serviceWorker" in navigator) {
  let reloading = false;
  let hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    // התקנה ראשונה: ה-SW תופס את הדף, ואין מה לרענן
    if (!hadController) return void (hadController = true);
    if (reloading) return;
    reloading = true;
    location.reload();
  });
  const offer = (worker) =>
    toast("יש גרסה חדשה של האפליקציה", { label: "עדכון", run: () => worker.postMessage("skip") });
  addEventListener("load", async () => {
    try {
      const reg = await navigator.serviceWorker.register("sw.js", { updateViaCache: "none" });
      if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
      reg.addEventListener("updatefound", () => {
        const next = reg.installing;
        next?.addEventListener("statechange", () => next.state === "installed" && navigator.serviceWorker.controller && offer(next));
      });
      document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && reg.update().catch(() => {}));
    } catch {}
  });
}
