// המסכים: נושאים (בית), עמוד נושא או אוסף, מה קורה, שמורים.
import { h, ub, store, toast } from "./util.js";
import { icon } from "./icons.js";
import { state, locate } from "./state.js";
import * as G from "./group.js";
import { whoLine, pressHeart } from "./who.js";
import { go, goBack, placeHref, replaceQuiet } from "./nav.js";
import {
  topics, topicBy, collections, places, contactOf, isFeatured, walkMinutes, byDistanceOrRank,
  distanceText, search, eventsOn, rank, DAYS, TRIP_START, dayName, slotName, byId, tripDayNow,
} from "./model.js";
import { installCard } from "./install.js";
import { nikolaLine, says } from "./nikola.js";

const plural = (n, one, many) => (n === 1 ? one : `${n} ${many}`);

/* ---------- חלקים משותפים ---------- */

export function appBar({ back = false, title, letter, glyph, count, end }) {
  const lead = letter
    ? h("span", { class: "bar-letter", "aria-hidden": "true" }, letter)
    : glyph
      ? icon(glyph, "bar-glyph")
      : null;
  return h(
    "div",
    { class: "bar bar--app" },
    back ? ub({ class: "bar-btn", "aria-label": "חזרה", onclick: goBack }, icon("back")) : null,
    h("h1", { class: "bar-title" }, lead, h("span", { class: "bar-name" }, title), count != null ? h("span", { class: "bar-count" }, count) : null),
    end
  );
}

export function marksOf(p) {
  const closed = contactOf(p.id).closed;
  const marks = [];
  if (closed) marks.push(h("span", { class: "mark cl" }, icon("slash"), "נסגר"));
  if (p.want) marks.push(h("span", { class: "mark wn" }, icon("flag"), "רוצים להיות שם"));
  if (p.pick === "birthday") marks.push(h("span", { class: "mark bd" }, icon("star"), "ערב החגיגה"));
  if (p.friend) marks.push(h("span", { class: "mark fr" }, icon("diamond"), "המלצת חברים"));
  if (p.pick === "top") marks.push(h("span", { class: "mark tp" }, "מומלץ במיוחד"));
  return marks.length ? h("span", { class: "marks" }, ...marks) : null;
}

function metaLine(p, { topic = false, when = false } = {}) {
  const parts = [];
  if (topic) parts.push(topicBy[p.category]?.name);
  if (when && p.event_date) parts.push(p.event_date);
  else {
    parts.push(p.neighborhood);
    parts.push(distanceText(p, state.me));
  }
  return parts.filter(Boolean).join(" · ");
}

export function heartButton(p) {
  const button = h("button", {
    class: "heart",
    type: "button",
    "data-save": p.id,
    "aria-pressed": G.isSaved(p.id),
    "aria-label": `שמירה: ${p.name}`,
    onclick: () => pressHeart(p.id),
  });
  button.append(icon("heart"));
  return h("ui-button", {}, button);
}

export function placeRow(p, opts = {}) {
  return h(
    "li",
    { class: "item" },
    h(
      "a",
      { class: "row-main", href: placeHref(p.id) },
      h("span", { class: "nm", dir: "auto" }, p.name),
      h("span", { class: "mt" }, metaLine(p, opts)),
      p.brief ? h("span", { class: "ln" }, p.brief.replace(/\.\s[\s\S]*/, ".")) : null,
      marksOf(p),
      whoLine(p.id)
    ),
    heartButton(p)
  );
}

export const placeList = (items, opts) => h("ul", { class: "list" }, ...items.map((p) => placeRow(p, opts)));

function emptyState(title, text, action) {
  return h("div", { class: "empty" }, h("h2", {}, title), h("p", {}, text), action);
}

function chipGroup({ label, items, multiple = true, value = [], onchange, className = "" }) {
  const group = h("ui-toggle-group", {
    class: `tg ${className}`,
    "aria-label": label,
    ...(multiple ? { multiple: true } : { deselectable: "false" }),
    "default-value": value.join(","),
  });
  for (const item of items) {
    const button = h("button", { type: "button", "aria-label": item.aria }, item.glyph ? icon(item.glyph) : null, h("span", {}, item.label));
    group.append(h("ui-toggle", { value: item.value }, button));
  }
  group.addEventListener("valuechange", (event) => onchange(event.detail.value));
  return group;
}

/* ---------- בית: נושאים ---------- */

export function isDark() {
  const root = document.documentElement;
  const dark = root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  return dark;
}

export function setTheme(mode) {
  document.documentElement.dataset.theme = mode;
  store.set("athens40-theme", mode);
  const color = mode === "dark" ? "#0B4C8F" : "#0D5EAF";
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", color));
}

function themeButton() {
  const wrap = ub({ class: "bar-btn" });
  const button = wrap.firstChild;
  const paint = () => {
    const dark = isDark();
    button.replaceChildren(icon(dark ? "sun" : "moon"));
    button.setAttribute("aria-label", dark ? "מעבר למצב בהיר" : "מעבר למצב כהה");
  };
  button.onclick = () => {
    setTheme(isDark() ? "light" : "dark");
    paint();
  };
  paint();
  return wrap;
}

function heroBar() {
  return h(
    "div",
    { class: "bar bar--hero" },
    h(
      "div",
      { class: "hero-row" },
      h("h1", { class: "hero-title" }, "אתונה", h("span", { class: "sr" }, " 40")),
      themeButton()
    ),
    h("span", { class: "hero-gr", "aria-hidden": "true" }, "ΑΘΗΝΑ · 40"),
    h("div", { class: "key", "aria-hidden": "true" })
  );
}

function tripStrip() {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayNum = tripDayNow(now);
  const cell = (num, small, label, day, active) =>
    h(
      "a",
      { class: "date" + (active ? " is-today" : ""), href: `#/plan/${day}`, "aria-label": `${label}${active ? ", היום" : ""}` },
      h("span", { class: "date-n", dir: "ltr" }, num, small ? h("small", {}, small) : null),
      h("span", { class: "date-l" }, label),
      active ? h("span", { class: "date-now" }, "היום") : null
    );
  const strip = h(
    "nav",
    { class: "dates", "aria-label": "ימי הטיול" },
    cell("18", ".12", "שישי, נוחתים", 18, todayNum === 18),
    cell("19-21", "", "אוכלים, שותים, מתיישבים", 19, todayNum >= 19 && todayNum <= 21),
    cell("22", ".12", "שלישי, חוזרים לדיאטה", 22, todayNum === 22)
  );

  let line;
  const diff = Math.round((TRIP_START - today) / 864e5);
  if (todayNum) {
    line = nowBlock(todayNum, now);
  } else if (diff > 0) {
    line = h("p", { class: "today" }, h("b", {}, diff === 1 ? "מחר נוחתים. " : `עוד ${diff} ימים נוחתים. `), "עד אז, מותר להתווכח על המסעדות.");
  } else {
    line = h("p", { class: "today" }, h("b", {}, "חזרנו הביתה. "), "הרשימה נשארת כאן לפעם הבאה.");
  }
  const news = whatsNewLine();
  return [strip, line, news];
}

const SLOT_ORDER = ["am", "noon", "eve", "night", ""];
const slotNow = (now) => (now.getHours() < 11 ? "am" : now.getHours() < 16 ? "noon" : now.getHours() < 21 ? "eve" : "night");

// בימי הטיול: מה מתוכנן עכשיו ומה הבא, עם ניווט
function nowBlock(day, now) {
  const planned = [...G.sharedSaves().filter((e) => e.d === day).map((e) => ({ ...e })), ...G.privateSaves().filter((e) => e.d === day && !G.sharedSaves().some((x) => x.p === e.p && x.n === G.myName()))];
  const seen = new Set();
  const from = SLOT_ORDER.indexOf(slotNow(now));
  const next = planned
    .filter((e) => SLOT_ORDER.indexOf(e.s || "") >= from || !e.s)
    .sort((a, b) => (a.t || "99").localeCompare(b.t || "99") || SLOT_ORDER.indexOf(a.s) - SLOT_ORDER.indexOf(b.s))
    .filter((e) => (seen.has(e.p) ? false : seen.add(e.p) && byId.has(e.p)))
    .slice(0, 3);
  const head = h("p", { class: "today" }, h("b", {}, `היום, ${dayName(day)} ${day}.12. `), h("a", { href: `#/plan/${day}` }, next.length ? "כל התוכנית של היום" : "מה קורה היום"));
  if (!next.length) return head;
  return h(
    "div",
    { class: "nowbox" },
    head,
    h(
      "ul",
      { class: "list" },
      ...next.map((e) => {
        const p = byId.get(e.p);
        return h(
          "li",
          { class: "item item--now" },
          h("a", { class: "row-main", href: placeHref(p.id) }, h("span", { class: "nm", dir: "auto" }, p.name), h("span", { class: "mt" }, [e.s ? slotName(e.s) : "", e.t, e.b ? "הוזמן" : ""].filter(Boolean).join(" · ") || "שעה פתוחה")),
          h("a", { class: "btn pri now-go", href: p.gmaps, target: "_blank", rel: "noopener noreferrer" }, icon("nav"), "ניווט")
        );
      })
    )
  );
}

function whatsNewLine() {
  const n = G.whatsNew();
  if (!n) return null;
  const parts = [];
  if (n.saves) parts.push(`${n.who.slice(0, 2).join(" ו")} סימנו ${n.saves === 1 ? "מקום" : `${n.saves} מקומות`}`);
  if (n.messages) parts.push(`${n.messages === 1 ? "הודעה חדשה" : `${n.messages} הודעות חדשות`}`);
  return h("a", { class: "news", href: n.saves ? "#/plan/free" : "#/chat" }, icon("heart", "who-ico"), h("span", {}, "מה חדש: ", parts.join(" · ")));
}

function entryRow(key) {
  const c = collections[key];
  return h(
    "a",
    { class: `entry entry--${key}`, href: `#/c/${key}` },
    icon(c.icon, "entry-ico"),
    h("b", { class: "entry-t" }, c.name),
    h("span", { class: "entry-n", "aria-label": `${c.count} מקומות` }, c.count)
  );
}

function topicRow(t) {
  const href = t.key === "event" ? "#/plan" : `#/t/${t.key}`;
  return h(
    "li",
    {},
    h(
      "a",
      { class: "topic", href },
      h("span", { class: "topic-letter", "aria-hidden": "true" }, t.letter),
      h("span", { class: "topic-name" }, t.name),
      h("span", { class: "topic-n", "aria-label": `${t.count} מקומות` }, t.count),
      icon("chevron", "chev")
    )
  );
}

export function homeView() {
  const body = h("div", { class: "home-body" });
  const input = h("input", {
    id: "q",
    type: "search",
    placeholder: "חיפוש: קוקטייל, דגים, פסירי",
    enterkeyhint: "search",
    autocomplete: "off",
    autocapitalize: "none",
    spellcheck: "false",
    value: state.query,
  });
  input.value = state.query;
  const clear = ub({ class: "search-clear", "aria-label": "ניקוי החיפוש", onclick: () => { input.value = ""; update(); input.focus(); } }, icon("close"));
  clear.hidden = !state.query;
  const form = h(
    "form",
    { class: "search", role: "search", onsubmit: (e) => { e.preventDefault(); input.blur(); } },
    h("label", { class: "sr", for: "q" }, "חיפוש בכל המקומות"),
    icon("search", "search-ico"),
    input,
    clear
  );

  const browse = () => [
    installCard(),
    h("div", { class: "entries" }, entryRow("birthday"), entryRow("friend"), entryRow("want")),
    h("h2", { class: "sec" }, "נושאים"),
    h("ul", { class: "topics" }, ...topics.map(topicRow)),
    footer(),
  ];

  function update() {
    state.query = input.value;
    clear.hidden = !input.value;
    const q = input.value.trim();
    if (!q) return body.replaceChildren(...browse());
    const found = search(q).sort(byDistanceOrRank(state.me));
    body.replaceChildren(
      h("p", { class: "status", "aria-live": "polite" }, found.length ? plural(found.length, "מקום אחד", "מקומות") : ""),
      found.length
        ? placeList(found, { topic: true })
        : emptyState("לא מצאנו כלום", says("noresults") + " אפשר גם שם של מקום באנגלית, או נושא כמו «יין» או «גג».")
    );
  }
  input.addEventListener("input", update);
  update();

  const nik = h("div", { class: "nik-wrap" });
  const paintNik = () => nik.replaceChildren(...[nikolaLine("home")].filter(Boolean));
  paintNik();
  const onSaved = () => {
    if (nik.isConnected) paintNik();
    else document.removeEventListener("saved-change", onSaved);
  };
  document.addEventListener("saved-change", onSaved);
  return { bar: heroBar(), main: [nik, h("p", { class: "lede" }, "העיר בת 3,400 ונראית מצוין. אנחנו בני 40 ומחפשים איפה לשבת."), ...tripStrip(), form, body].filter(Boolean) };
}

function footer() {
  return h(
    "footer",
    { class: "foot" },
    h("p", {}, "הכול נאסף מהרשת ועלול להשתנות. לפני שיוצאים לדרך בגלל שעות או הזמנה, כדאי להתקשר."),
    h("p", { class: "ver" }, "גרסה ", h("span", { id: "ver", dir: "ltr" }, APP_VERSION))
  );
}

/* ---------- עמוד נושא או אוסף ---------- */

function slide(p, topicLabel) {
  return h(
    "ui-carousel-item",
    {},
    h(
      "a",
      { class: "slide" + (p.pick === "birthday" ? " slide--bd" : ""), href: placeHref(p.id) },
      h("span", { class: "nm", dir: "auto" }, p.name),
      h("span", { class: "mt" }, metaLine(p, { topic: topicLabel })),
      h("span", { class: "slide-brief" }, p.brief),
      marksOf(p),
      whoLine(p.id)
    )
  );
}

function carousel(items, topicLabel) {
  const dots = items.map((p, i) =>
    h("ui-carousel-indicator", {}, h("button", { type: "button", "aria-label": `${i + 1} מתוך ${items.length}: ${p.name}` }))
  );
  return h(
    "ui-carousel",
    { class: "car", "aria-label": "המובחרים", "slides-per-page": "1" },
    h("ui-carousel-viewport", {}, h("ui-carousel-content", {}, ...items.map((p) => slide(p, topicLabel)))),
    h(
      "div",
      { class: "car-nav" },
      h("ui-carousel-previous", {}, h("button", { type: "button", "aria-label": "הקודם" }, icon("chevron", "flip"))),
      h("ui-carousel-indicator-group", { "aria-label": "בחירת מקום" }, ...dots),
      h("ui-carousel-next", {}, h("button", { type: "button", "aria-label": "הבא" }, icon("chevron")))
    )
  );
}

const filtersByView = {};
const FEATURED_MAX = 5;

function listView({ key, title, letter, glyph, items, topicLabel = false, friendFilter = true }) {
  const f = (filtersByView[key] ||= { walk: false, friend: false, near: false });
  const status = h("p", { class: "status", "aria-live": "polite" });
  const results = h("div", { class: "results" });
  const clearBtn = ub({ class: "linklike" }, "ניקוי הסינון");
  clearBtn.hidden = true;

  function draw() {
    let list = items;
    if (f.walk) list = list.filter((p) => (walkMinutes(p) ?? 99) <= 15);
    if (f.friend) list = list.filter((p) => p.friend);
    list = [...list].sort(byDistanceOrRank(f.near ? state.me : null));
    const active = f.walk || f.friend || f.near;
    status.replaceChildren(plural(list.length, "מקום אחד", "מקומות"), active ? " " : "");
    clearBtn.hidden = !active;
    if (active) status.append(clearBtn);
    if (!list.length) return results.replaceChildren(emptyState("אין כאלה", "הסינון צר מדי. אפשר לכבות אחד מהסינונים למעלה."));
    const picks = list.filter(isFeatured).slice(0, FEATURED_MAX);
    const useCarousel = picks.length >= 3;
    const rest = useCarousel ? list.filter((p) => !picks.includes(p)) : list;
    const nodes = [];
    if (useCarousel) nodes.push(h("h2", { class: "sec" }, "המובחרים"), carousel(picks, topicLabel));
    if (rest.length) nodes.push(h("h2", { class: "sec" }, useCarousel ? `כל השאר (${rest.length})` : "הרשימה"), placeList(rest, { topic: topicLabel }));
    results.replaceChildren(...nodes);
  }

  clearBtn.firstChild.onclick = () => {
    Object.assign(f, { walk: false, friend: false, near: false });
    group.value = [];
    draw();
  };

  const toggles = [
    { value: "walk", label: "עד 15 דקות ברגל מסינטגמה" },
    friendFilter && { value: "friend", label: "המלצת חברים", glyph: "diamond" },
    { value: "near", label: "קרוב אליי", glyph: "locate" },
  ].filter(Boolean);

  const group = chipGroup({
    label: "סינון ומיון",
    items: toggles,
    value: Object.keys(f).filter((k) => f[k]),
    onchange: async (value) => {
      const wantsNear = value.includes("near") && !f.near;
      Object.assign(f, { walk: value.includes("walk"), friend: value.includes("friend"), near: value.includes("near") });
      if (wantsNear) {
        status.textContent = "מאתר אתכם...";
        try {
          await locate();
        } catch (error) {
          f.near = false;
          group.value = value.filter((v) => v !== "near");
          toast(error.message);
        }
      }
      draw();
    },
  });

  draw();
  return {
    bar: appBar({ back: true, title, letter, glyph, count: items.length }),
    main: [h("div", { class: "filters" }, h("div", { class: "scroller" }, group), status), results],
  };
}

export function topicView(key) {
  const t = topicBy[key];
  if (!t) return notFound();
  return listView({ key: `t/${key}`, title: t.name, letter: t.letter, items: places.filter((p) => p.category === key) });
}

export function collectionView(key) {
  const c = collections[key];
  if (!c) return notFound();
  return listView({
    key: `c/${key}`,
    title: c.name,
    glyph: c.icon,
    items: places.filter(c.test),
    topicLabel: true,
    friendFilter: key !== "friend",
  });
}

function notFound() {
  return {
    bar: appBar({ back: true, title: "לא נמצא" }),
    main: [emptyState("העמוד הזה לא קיים", "אולי הקישור ישן.", h("a", { class: "btn", href: "#/" }, "לנושאים"))],
  };
}

