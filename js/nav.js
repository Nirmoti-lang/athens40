// ניתוב לפי hash. כתובת: #/<תצוגה>/<ארגומנט>/p/<מקום>. כפתור "חזרה" של הטלפון סוגר גם את הכרטיס.
export const route = { view: "home", arg: null, place: null, base: "" };

const LEGACY = { "#days": "#/days", "#places": "#/", "#saved": "#/plan", "#/saved": "#/plan" };
let listener = () => {};
let fresh = false;
const stack = [];
let onQuiet = () => {};
let sheetCanGoBack = false;
let noBack = false;

const safeDecode = (part) => {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
};

function parse(hash) {
  const parts = (LEGACY[hash] || hash).replace(/^#\/?/, "").split("/").filter(Boolean).map(safeDecode);
  const at = parts.indexOf("p");
  const place = at >= 0 ? parts[at + 1] || null : null;
  const view = at >= 0 ? parts.slice(0, at) : parts;
  if (view[0] === "days" || view[0] === "saved") view[0] = "plan";
  return { view: view[0] || "home", arg: view[1] || null, place, base: view.join("/") };
}

function handle(initial = false) {
  const prev = { ...route };
  Object.assign(route, parse(location.hash));
  if (route.place) sheetCanGoBack = !noBack && !initial && !prev.place && prev.base === route.base;
  noBack = false;
  const wasFresh = fresh;
  fresh = false;
  listener(route, { prev, fresh: wasFresh });
}

export function startRouter(onRoute) {
  listener = onRoute;
  stack.push(location.hash);
  addEventListener("hashchange", () => {
    if (stack.length > 1 && location.hash === stack.at(-2)) stack.pop();
    else stack.push(location.hash);
    handle();
  });
  handle(true);
}

export function go(path, { replace = false, fresh: isFresh = true } = {}) {
  const hash = "#/" + path.replace(/^\/+/, "");
  fresh = isFresh;
  if (replace) {
    history.replaceState(null, "", hash);
    stack[stack.length - 1] = hash;
    handle();
  } else if (location.hash === hash) {
    handle();
  } else {
    location.hash = hash;
  }
}

export const placeHref = (id) => "#/" + (route.base ? route.base + "/" : "") + "p/" + encodeURIComponent(id);

export function closePlace() {
  if (!route.place) return;
  if (sheetCanGoBack) history.back();
  else go(route.base, { replace: true, fresh: false });
}

export function goBack() {
  if (stack.length > 1) history.back();
  else go("", { replace: true });
}

// מעדכן את הכתובת והנתב בלי לצייר מחדש (בחירת יום ב"מה קורה")
export function replaceQuiet(path) {
  const hash = "#/" + path;
  history.replaceState(null, "", hash);
  stack[stack.length - 1] = hash;
  Object.assign(route, parse(hash));
  onQuiet(route);
}
export const onQuietRoute = (fn) => (onQuiet = fn);

// פתיחת כרטיס בלי להוסיף שורה בהיסטוריה (פתיחה אוטומטית בעלייה): סגירה לא תחזור אחורה אל מחוץ לאפליקציה
export function openReplace(hash) {
  history.replaceState(null, "", hash);
  stack[stack.length - 1] = hash;
  noBack = true;
  handle();
}
