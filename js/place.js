// כרטיס מקום: מגירה מלמטה, עם כפתורי פעולה לאגודל.
import { $, h, ub, copyText, toast } from "./util.js";
import { icon } from "./icons.js";
import { state } from "./state.js";
import * as G from "./group.js";
import { mySaveSection, peopleSection, pressHeart } from "./who.js";
import { chatCountFor } from "./chat.js";
import { askButton } from "./ask.js";
import { nikolaLine, noteContact } from "./nikola.js";
import { byId, contactOf, topicBy, distanceText, whatsappLink } from "./model.js";
import { marksOf } from "./views.js";
import { closePlace, route, placeHref } from "./nav.js";

const FOOD = new Set(["taverna_classic", "taverna_modern", "seafood", "chef", "casual", "coffee_am", "brunch", "cocktail", "wine"]);
const sheet = () => $("#sheet");
const ready = customElements.whenDefined("ui-drawer");

export function initSheet() {
  sheet().addEventListener("openchange", (event) => {
    if (!event.detail.value) closePlace();
  });
}

function bookLabel(p) {
  if (p.category === "event") return "כרטיסים";
  return FOOD.has(p.category) ? "הזמנת שולחן" : "הזמנה";
}

function detailRows(p) {
  const rows = [
    ["להזמין", p.must_try],
    ["מחיר", p.price],
    ["מתי", p.event_date || p.dec_days],
    ["הזמנה", p.booking],
  ];
  const dl = h("dl", {});
  for (const [label, value] of rows) if (value) dl.append(h("dt", {}, label), h("dd", { dir: "auto" }, value));
  if (p.address) {
    const copy = ub(
      {
        class: "copy",
        "aria-label": "העתקת הכתובת",
        onclick: async () => toast((await copyText(p.address)) ? "הכתובת הועתקה" : "לא הצלחנו להעתיק"),
      },
      icon("copy")
    );
    const big = ub({ class: "copy", "aria-label": "הצגת הכתובת בגדול, להראות לנהג", onclick: () => ((bigPlace = p), (location.hash = placeHref("~big"))) }, icon("pinplace"));
    dl.append(h("dt", {}, "כתובת"), h("dd", { class: "adr" }, h("span", { dir: "auto" }, p.address), h("span", { class: "adr-btns" }, big, copy)));
  }
  return dl;
}

function sourceAccordion(p) {
  if (!p.source_label && !p.source_url) return null;
  return h(
    "ui-accordion",
    { class: "acc acc--quiet" },
    h(
      "ui-accordion-item",
      { value: "src" },
      h("ui-accordion-header", {}, h("h3", {}, h("ui-accordion-trigger", {}, h("button", { type: "button" }, "מאיפה זה")))),
      h(
        "ui-accordion-panel",
        { hidden: true },
        h("p", { dir: "auto" }, p.source_label || ""),
        p.source_url ? h("a", { class: "btn", href: p.source_url, target: "_blank", rel: "noopener noreferrer" }, "פתיחת המקור") : null
      )
    )
  );
}

const hasPlace = (p) => p.lat != null || (p.address && !/אין כתובת|לא ידוע/.test(p.address));

function actionBar(p) {
  const c = contactOf(p.id);
  const open = !c.closed;
  const text = [p.name, p.event_date, p.gmaps].filter(Boolean).join("\n");
  const items = [
    hasPlace(p) && { href: p.gmaps, glyph: "nav", label: "ניווט", pri: true, blank: true },
    open && c.phone && { href: `tel:${c.phone}`, glyph: "phone", label: "התקשרות", contact: true },
    open && c.book && { href: c.book, glyph: p.category === "event" ? "ticket" : "table", label: bookLabel(p), blank: true, contact: true },
    c.web && c.web !== c.book && { href: c.web, glyph: "globe", label: "אתר", blank: true },
    c.ig && { href: c.ig, glyph: "insta", label: "אינסטגרם", blank: true },
    { href: whatsappLink(text), glyph: "chat", label: "שליחה בוואטסאפ", blank: true },
  ].filter(Boolean);
  const bar = h("div", { class: "acts" });
  for (const it of items) {
    bar.append(
      h("a", { class: "act" + (it.pri ? " act--pri" : ""), href: it.href, target: it.blank ? "_blank" : null, rel: it.blank ? "noopener noreferrer" : null, onclick: it.contact ? () => noteContact(p.id) : null }, icon(it.glyph), h("span", {}, it.label))
    );
  }
  const save = h("button", { class: "act act--save", type: "button", "data-save": p.id, "aria-pressed": G.isSaved(p.id), onclick: () => (G.isSaved(p.id) ? pressHeart(p.id, { inSheet: true }) : $("#sScroll .mine")?.scrollIntoView({ block: "center" })) }, icon("heart"), h("span", {}, "שמירה"));
  bar.append(h("ui-button", {}, save));
  return bar;
}

function chatLink(p) {
  if (!G.enabled) return null;
  const n = chatCountFor(p.id);
  return h("a", { class: "btn", href: `#/chat/${encodeURIComponent(p.id)}` }, icon("chat"), "לדבר על זה", n ? h("span", { class: "count" }, `${n} הודעות`) : null);
}

function fill(p) {
  const c = contactOf(p.id);
  const title = $("#sTitle");
  title.textContent = p.name;
  title.setAttribute("dir", "auto");
  $("#sSub").textContent = [p.name_gr, topicBy[p.category]?.name, p.neighborhood, distanceText(p, state.me)].filter(Boolean).join(" · ");
  const scroll = $("#sScroll");
  scroll.replaceChildren(
    ...[
    nikolaLine("place", { place: p.id }),
    marksOf(p),
    c.closed ? h("p", { class: "note note--stop" }, icon("slash"), h("span", {}, `נסגר לצמיתות. ${c.closed}`)) : null,
    h("p", { class: "brief" }, p.brief),
    mySaveSection(p.id),
    peopleSection(p.id),
    chatLink(p),
    askButton({ place: p.id }, "btn"),
    p.friend_note ? h("p", { class: "quote" }, p.friend_note) : null,
    detailRows(p),
    p.caveat ? h("p", { class: "note" }, icon("info"), h("span", {}, p.caveat)) : null,
    sourceAccordion(p)
    ].filter(Boolean)
  );
  scroll.scrollTop = 0;
  $("#sActions").replaceChildren(actionBar(p));
}

document.addEventListener("saved-change", () => {
  document.querySelector("#sScroll .mine")?.refresh?.();
  const open = route.place && byId.get(route.place);
  if (!open || !sheet().open) return;
  const people = $("#sScroll .people");
  if (people) people.replaceWith(peopleSection(open.id));
});

export async function showPlace(id) {
  const p = byId.get(id);
  if (!p) return false;
  await ready;
  fill(p);
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  if (route.place !== id) return true;
  sheet().open = true;
  return true;
}

export async function hidePlace() {
  await ready;
  if (sheet().open) sheet().open = false;
}

let bigPlace = null;

// הצגה בגדול: שם וכתובת במסך מלא, להראות לנהג מונית
export function bigBody() {
  const p = bigPlace;
  if (!p) return h("div");
  return h("div", { class: "big" }, h("p", { class: "big-n", dir: "auto" }, p.name), p.name_gr ? h("p", { class: "big-g", dir: "auto" }, p.name_gr) : null, h("p", { class: "big-a", dir: "auto" }, p.address));
}
