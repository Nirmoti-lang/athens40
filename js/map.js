// מפה בתוך האפליקציה: Leaflet, אריחי OpenStreetMap, נעיצות מקובצות. הנושא מסומן באות יוונית, לא בצבע.
import { h, ub, reducedMotion, toast } from "./util.js";
import { icon } from "./icons.js";
import { state, locate } from "./state.js";
import * as G from "./group.js";
import { places, topics, topicBy, walkMinutes, byId } from "./model.js";
import { appBar } from "./views.js";
import { route } from "./nav.js";
import { nikolaLine, says } from "./nikola.js";

const CENTER = [37.9755, 23.7348];
const TILES = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const ATTRIBUTION = '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors';

const filters = { shown: new Set(topics.map((t) => t.key)), birthday: false, friend: false, walk: false, someone: false };
const withCoords = places.filter((p) => p.lat != null && p.lon != null);

let pane, map, cluster, youLayer, summary, note;
const pins = new Map();
let activeId = null;
let tilesLoaded = 0;
let tileErrors = 0;

const loadScript = (src) =>
  new Promise((resolve, reject) => {
    const s = h("script", { src });
    s.onload = resolve;
    s.onerror = () => reject(new Error(src));
    document.head.append(s);
  });

function visible(p) {
  if (!filters.shown.has(p.category)) return false;
  if (filters.birthday && p.pick !== "birthday") return false;
  if (filters.friend && !p.friend) return false;
  if (filters.walk && (walkMinutes(p) ?? 99) > 15) return false;
  if (filters.someone && !G.savesOf(p.id).length) return false;
  return true;
}

const LOCK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3"/></svg>';

function pinParts(p) {
  const mine = G.mineOf(p.id);
  const count = G.savesOf(p.id).length;
  return { mine, count, key: `${mine?.mode || ""}|${count}|${p.id === activeId}` };
}

const pinIcon = (p) => {
  const { mine, count } = pinParts(p);
  const badge = count ? `<i class="pin-who">${count}</i>` : mine?.mode === "private" ? `<i class="pin-who pin-lock">${LOCK}</i>` : "";
  return L.divIcon({
    className: "pin" + (mine ? " is-saved" : "") + (p.id === activeId ? " is-active" : ""),
    html: `<span>${topicBy[p.category]?.letter || ""}</span>${badge}`,
    iconSize: [44, 44],
    iconAnchor: [22, 22],
  });
};

function redraw() {
  if (!cluster) return;
  const list = withCoords.filter(visible);
  cluster.clearLayers();
  cluster.addLayers(list.map((p) => pins.get(p.id)));
  summary.textContent = `נושאים ${filters.shown.size}/${topics.length}`;
  pane.querySelector("#mapCount").textContent = `${list.length} נקודות במפה`;
}

const pinKeys = new Map();
function refreshPin(id, force = false) {
  const marker = pins.get(id);
  if (!marker) return;
  const { key } = pinParts(byId.get(id));
  if (!force && pinKeys.get(id) === key) return;
  pinKeys.set(id, key);
  marker.setIcon(pinIcon(byId.get(id)));
}

function showOfflineNote() {
  note.hidden = false;
}

async function build() {
  await loadScript("vendor/leaflet/leaflet.js");
  await loadScript("vendor/leaflet/leaflet.markercluster.js");

  map = L.map(pane.querySelector("#map"), { center: CENTER, zoom: 14, minZoom: 9, maxZoom: 19, zoomControl: false, attributionControl: false, zoomSnap: 0.5 });
  L.control.zoom({ position: "topleft", zoomInTitle: "הגדלה", zoomOutTitle: "הקטנה" }).addTo(map);
  L.control.attribution({ prefix: false, position: "bottomright" }).addAttribution(ATTRIBUTION).addTo(map);

  const tiles = L.tileLayer(TILES, { maxZoom: 19, crossOrigin: true, keepBuffer: 2 });
  tiles.on("tileload", () => {
    tilesLoaded++;
    if (navigator.onLine) note.hidden = true;
  });
  tiles.on("tileerror", () => {
    tileErrors++;
    if (!navigator.onLine || (tilesLoaded === 0 && tileErrors >= 3)) showOfflineNote();
  });
  tiles.addTo(map);
  addEventListener("offline", showOfflineNote);
  addEventListener("online", () => {
    note.hidden = true;
    tiles.redraw();
  });
  if (!navigator.onLine) showOfflineNote();

  cluster = L.markerClusterGroup({
    maxClusterRadius: 48,
    showCoverageOnHover: false,
    disableClusteringAtZoom: 17,
    spiderfyOnMaxZoom: true,
    iconCreateFunction: (c) =>
      L.divIcon({ className: "pin-cluster", html: `<span>${c.getChildCount()}</span>`, iconSize: [44, 44], iconAnchor: [22, 22] }),
  });
  for (const p of withCoords) {
    const marker = L.marker([p.lat, p.lon], { icon: pinIcon(p), title: p.name, alt: p.name, keyboard: true });
    pinKeys.set(p.id, pinParts(p).key);
    marker.on("click", () => (location.hash = `#/map/p/${encodeURIComponent(p.id)}`));
    pins.set(p.id, marker);
  }
  map.addLayer(cluster);
  redraw();
  mapShown();

  const Locate = L.Control.extend({
    options: { position: "bottomright" },
    onAdd() {
      const control = ub({ class: "map-locate", "aria-label": "המיקום שלי", onclick: findMe }, icon("locate"), h("span", {}, "המיקום שלי"));
      control.classList.add("map-locate-wrap");
      L.DomEvent.disableClickPropagation(control);
      return control;
    },
  });
  new Locate().addTo(map);
  document.addEventListener("saved-change", () => {
    withCoords.forEach((p) => refreshPin(p.id));
    if (filters.someone) redraw();
    paintNik();
  });
}

async function findMe() {
  try {
    const { me, accuracy } = await locate();
    youLayer?.remove();
    const dot = L.marker(me, {
      icon: L.divIcon({ className: "you", html: "<span></span>", iconSize: [28, 28], iconAnchor: [14, 14] }),
      interactive: false,
      keyboard: false,
    });
    const halo = L.circle(me, { radius: Math.min(accuracy, 400), className: "you-halo", interactive: false });
    youLayer = L.layerGroup([halo, dot]).addTo(map);
    map.setView(me, Math.max(map.getZoom(), 15), { animate: !reducedMotion() });
    paintNik();
  } catch (error) {
    toast(error.message);
  }
}

// מרים את הנעיצה אל החלק העליון, מעל הכרטיס שנפתח מלמטה
export function focusPlace(id) {
  const previous = activeId;
  activeId = id;
  if (previous) refreshPin(previous, true);
  if (!id || !map) return;
  refreshPin(id, true);
  const p = byId.get(id);
  if (p?.lat == null) return;
  const zoom = Math.max(map.getZoom(), 15);
  const target = map.project([p.lat, p.lon], zoom).add([0, map.getSize().y * 0.22]);
  map.setView(map.unproject(target, zoom), zoom, { animate: !reducedMotion() });
}

export function legendBody() {
  const group = h("ui-toggle-group", { class: "tg tg-legend", multiple: true, "aria-label": "נושאים במפה", "default-value": [...filters.shown].join(",") });
  for (const t of topics) {
    group.append(
      h(
        "ui-toggle",
        { value: t.key },
        h("button", { type: "button" }, h("span", { class: "lg-letter", "aria-hidden": "true" }, t.letter), h("span", { class: "lg-name" }, t.name), h("span", { class: "lg-n" }, withCoords.filter((p) => p.category === t.key).length))
      )
    );
  }
  group.addEventListener("valuechange", (e) => {
    filters.shown = new Set(e.detail.value);
    redraw();
  });
  const setAll = (keys) => {
    group.value = keys;
    filters.shown = new Set(keys);
    redraw();
  };
  return h(
    "div",
    { class: "legend" },
    h("div", { class: "row" }, ub({ class: "btn", onclick: () => setAll(topics.map((t) => t.key)) }, "הצגת הכול"), ub({ class: "btn", onclick: () => setAll([]) }, "הסתרת הכול")),
    group
  );
}

let shell;
const nik = h("div", { class: "nik-wrap" });
function paintNik() {
  nik.replaceChildren(...[nikolaLine("map")].filter(Boolean));
}

export function mapView() {
  if (!shell) {
    summary = h("span", {}, "");
    const legendBtn = ub({ class: "chip chip--btn", onclick: () => (location.hash = "#/map/p/~legend") }, icon("layers"), summary);
    const quick = h("ui-toggle-group", { class: "tg", multiple: true, "aria-label": "סינון במפה" });
    for (const [value, label, glyph] of [
      ["birthday", "ערב החגיגה", "star"],
      ["friend", "המלצת חברים", "diamond"],
      ["walk", "עד 15 דקות ברגל", null],
      ...(G.enabled ? [["someone", "מישהו רוצה", "heart"]] : []),
    ]) {
      quick.append(h("ui-toggle", { value }, h("button", { type: "button" }, glyph ? icon(glyph) : null, h("span", {}, label))));
    }
    quick.addEventListener("valuechange", (e) => {
      for (const key of ["birthday", "friend", "walk", "someone"]) filters[key] = e.detail.value.includes(key);
      redraw();
    });
    note = h(
      "div",
      { class: "map-note", role: "status", hidden: true },
      h("b", {}, says("offline")),
      h("span", {}, "המפה עצמה לא נטענת בלי אינטרנט. הנעיצות והמקומות עובדים."),
      h("a", { class: "btn", href: "#/" }, "לרשימת המקומות")
    );
    pane = shell = h(
      "div",
      { class: "map-pane" },
      h("div", { class: "map-tools" }, h("div", { class: "scroller" }, legendBtn, quick), h("p", { class: "status", id: "mapCount", "aria-live": "polite" }), nik),
      h("div", { class: "map-box" }, h("div", { id: "map", role: "application", "aria-label": "מפת המקומות" }), note)
    );
    paintNik();
    build().catch(() => {
      note.hidden = false;
    });
  }
  return { bar: appBar({ title: "מפה", glyph: "map" }), main: [shell], keep: true };
}

export function mapShown() {
  paintNik();
  map?.invalidateSize();
  const active = route.place && !route.place.startsWith("~") ? route.place : null;
  focusPlace(active);
}
