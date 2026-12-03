// "התוכנית": יום אחד, מסך אחד. מה שסימנו לפי חלק ביום, ומתחתיו מה שקורה בעיר באותו יום.
import { h, ub } from "./util.js";
import { icon } from "./icons.js";
import * as G from "./group.js";
import { byId, topicBy, DAYS, dayName, slotName, whatsappLink, eventsOn, rank, tripDayNow } from "./model.js";
import { placeHref, replaceQuiet } from "./nav.js";
import { appBar, heartButton, placeList } from "./views.js";
import { requestJoin, openGroup } from "./who.js";
import { nikolaLine, says } from "./nikola.js";

let filter = "";
let filterTouched = false;
let dayView = null;

function entriesFor(mode) {
  const me = G.myName();
  const shared = G.sharedSaves();
  if (mode === "me") {
    const mine = shared.filter((s) => s.n === me).map((s) => ({ ...s, priv: false }));
    const taken = new Set(mine.map((s) => s.p));
    return [...mine, ...G.privateSaves().filter((s) => !taken.has(s.p)).map((s) => ({ n: me || "אני", p: s.p, d: s.d, s: s.s, t: s.t, b: s.b, priv: true }))];
  }
  if (mode === "all") return shared.map((s) => ({ ...s, priv: false }));
  return shared.filter((s) => s.n === mode).map((s) => ({ ...s, priv: false }));
}

const namesText = (list) => {
  const me = G.myName();
  const names = list.filter((e) => !e.priv).map((e) => (e.n === me ? "אני" : e.n));
  return [...names.filter((n) => n === "אני"), ...names.filter((n) => n !== "אני")].join(", ");
};

function planRow(id, list, extra) {
  const p = byId.get(id);
  if (!p) return null;
  const names = namesText(list);
  const priv = list.some((e) => e.priv);
  const timed = list.find((e) => e.t || e.b);
  const imIn = list.some((e) => e.n === G.myName());
  const first = list[0];
  const row = h(
    "li",
    { class: "item" },
    h(
      "a",
      { class: "row-main", href: placeHref(id) },
      h("span", { class: "nm", dir: "auto" }, p.name),
      h("span", { class: "mt" }, [topicBy[p.category]?.name, p.neighborhood].filter(Boolean).join(" · ")),
      h(
        "span",
        { class: "who" },
        names ? h("span", { class: "who-part" }, icon("heart", "who-ico"), `סימנו: ${names}`) : null,
        priv ? h("span", { class: "who-part" }, icon("lock", "who-ico"), "רק לי") : null,
        timed ? h("span", { class: "who-part" }, timed.b ? icon("check", "who-ico") : icon("clock", "who-ico"), [timed.t, timed.b ? "הוזמן" : ""].filter(Boolean).join(" · ")) : null,
        extra ? h("span", { class: "who-part" }, extra) : null
      )
    ),
    heartButton(p)
  );
  if (G.joined() && !imIn && !first.priv) row.querySelector(".row-main").append(ub({ class: "btn also", onclick: (e) => (e.preventDefault(), G.saveShared(id, { d: first.d, s: first.s })) }, "גם אני"));
  return row;
}

function group(entries) {
  const bySlot = new Map();
  for (const e of entries) {
    const key = e.s || "";
    if (!bySlot.has(key)) bySlot.set(key, new Map());
    const places = bySlot.get(key);
    if (!places.has(e.p)) places.set(e.p, []);
    places.get(e.p).push(e);
  }
  return bySlot;
}

const sortByCount = (a, b) => b[1].length - a[1].length || Math.min(...a[1].map((e) => e.at || 0)) - Math.min(...b[1].map((e) => e.at || 0));

function summary() {
  const all = entriesFor("all");
  const lines = ["התוכנית שלנו לאתונה:"];
  for (const d of [...DAYS.map(([x]) => x), 0]) {
    const block = [];
    const slots = group(all.filter((e) => e.d === d));
    for (const s of ["am", "noon", "eve", "night", ""]) {
      for (const [id, list] of slots.get(s) || []) {
        const timed = list.find((e) => e.t);
        block.push(`  ${s ? slotName(s) + ": " : ""}${byId.get(id)?.name} (${namesText(list)})${timed ? ` ${timed.t}` : ""}${list.some((e) => e.b) ? " הוזמן" : ""}`);
      }
    }
    if (block.length) lines.push("", d ? `${dayName(d)} ${d}.12` : "עוד בלי יום", ...block);
  }
  return lines.join("\n");
}

function cityEvents(day) {
  const events = eventsOn(day).sort((a, b) => rank(a) - rank(b));
  const only = events.filter((p) => p.days.length < 3);
  const long = events.filter((p) => p.days.length >= 3);
  if (!events.length) return [];
  const nodes = [h("h2", { class: "sec" }, "קורה בעיר ביום הזה")];
  if (only.length) nodes.push(placeList(only, { when: true, topic: true }));
  if (long.length) {
    nodes.push(
      h(
        "ui-accordion",
        { class: "acc" },
        h(
          "ui-accordion-item",
          { value: "long" },
          h("ui-accordion-header", {}, h("h3", {}, h("ui-accordion-trigger", {}, h("button", { type: "button" }, `ממשיכים כמה ימים (${long.length})`)))),
          h("ui-accordion-panel", { hidden: true }, placeList(long, { when: true, topic: true }))
        )
      )
    );
  }
  return nodes;
}

export function planView(arg) {
  const me = G.myName();
  const others = G.people().filter((n) => n !== me);
  const today = tripDayNow();
  if (arg === "free") dayView = 0;
  else if (DAYS.some(([d]) => d === Number(arg))) dayView = Number(arg);
  else if (dayView === null) dayView = today || 18;
  if (!G.enabled) filter = "me";
  else if (!filterTouched || (filter !== "me" && filter !== "all" && !others.includes(filter))) filter = G.joined() ? "all" : "me";
  const results = h("div", { class: "results" });
  const nik = h("div", { class: "nik-wrap" });

  function draw() {
    nik.replaceChildren(...[nikolaLine("plan", { day: dayView })].filter(Boolean));
    const mine = entriesFor(filter).filter((e) => e.d === dayView);
    const nodes = [];
    if (dayView === 0 && filter === "all") {
      const counts = new Map();
      for (const e of mine) counts.set(e.p, (counts.get(e.p) || new Set()).add(e.n));
      const top = [...counts].filter(([, s]) => s.size >= 2).sort((a, b) => b[1].size - a[1].size).slice(0, 3);
      if (top.length) nodes.push(h("h2", { class: "sec" }, "הכי הרבה רוצים"), h("ul", { class: "list" }, ...top.map(([id, s]) => planRow(id, mine.filter((e) => e.p === id), `${s.size} רוצים`))));
    }
    if (!mine.length) {
      nodes.push(h("div", { class: "empty" }, h("h2", {}, dayView ? "עוד אין תוכנית ליום הזה" : "אין כאן כלום"), h("p", {}, says("empty")), h("a", { class: "btn pri", href: "#/" }, "לנושאים")));
    } else {
      const slots = group(mine);
      const keys = ["am", "noon", "eve", "night", ""].filter((s) => slots.has(s));
      if (dayView) nodes.push(h("h2", { class: "sec" }, `${dayName(dayView)} ${dayView}.12`));
      for (const s of keys) {
        if (s || keys.length > 1) nodes.push(h("h3", { class: "sub" }, s ? slotName(s) : "שעה פתוחה"));
        nodes.push(h("ul", { class: "list" }, ...[...slots.get(s)].sort(sortByCount).map(([id, list]) => planRow(id, list))));
      }
    }
    if (dayView) nodes.push(...cityEvents(dayView));
    results.replaceChildren(...nodes);
  }

  const head = [];
  if (G.enabled) {
    if (G.joined()) head.push(h("p", { class: "status" }, "אני: ", ub({ class: "linklike", onclick: openGroup }, h("b", { dir: "auto" }, me), " · הקבוצה")));
    else head.push(h("div", { class: "joinbar" }, h("p", {}, G.isBadCode() ? "הקישור לקבוצה כבר לא פעיל. בקשו ממוטי קישור חדש." : "כדי לשתף עם הקבוצה צריך להיכנס אליה."), ub({ class: "btn pri", onclick: () => requestJoin() }, "כניסה לקבוצה")));
    if (G.sharedSaves().length) head.push(h("a", { class: "btn pri", href: whatsappLink(summary()), target: "_blank", rel: "noopener noreferrer" }, icon("chat"), "שליחת התוכנית בוואטסאפ"));
    if (!G.isOnline() && G.lastSynced()) head.push(h("p", { class: "muted quiet" }, icon("clock", "inl"), `עודכן לאחרונה ב-${new Date(G.lastSynced()).toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit" })}`));
  }

  const dayGroup = h("ui-toggle-group", { class: "tg tg-days tg-days6", "aria-label": "בחירת יום", deselectable: "false", "default-value": dayView ? String(dayView) : "free" });
  for (const [d, name] of [...DAYS, [0, "בלי"]]) {
    dayGroup.append(
      h(
        "ui-toggle",
        { value: d ? String(d) : "free" },
        h("button", { type: "button", "aria-label": d ? `${name} ${d}.12${d === today ? ", היום" : ""}` : "בלי יום" }, h("span", { class: "dn" }, name), h("span", { class: d ? "dd" : "dn" }, d || "יום"), h("span", { class: "dnow" }, d && d === today ? "היום" : ""))
      )
    );
  }
  dayGroup.addEventListener("valuechange", (e) => {
    const v = e.detail.value[0];
    if (!v) return;
    dayView = v === "free" ? 0 : Number(v);
    replaceQuiet(`plan/${v}`);
    draw();
  });
  const bits = [h("div", { class: "filters filters--days" }, dayGroup)];

  if (G.enabled) {
    const values = new Map([["me", "שלי"], ["all", "של כולם"], ...others.map((n) => [n, n])]);
    const toggles = h("ui-toggle-group", { class: "tg", "aria-label": "מה להציג", deselectable: "false", "default-value": `v${[...values.keys()].indexOf(filter)}` });
    [...values].forEach(([key, label], i) => toggles.append(h("ui-toggle", { value: `v${i}` }, h("button", { type: "button" }, key === "me" ? icon("lock") : null, h("span", { dir: "auto" }, label)))));
    toggles.addEventListener("valuechange", (e) => {
      const i = Number(String(e.detail.value[0] || "").slice(1));
      if (Number.isNaN(i)) return;
      filter = [...values.keys()][i];
      filterTouched = true;
      draw();
    });
    bits.push(h("div", { class: "scroller who-filter" }, toggles));
  }
  bits.push(h("div", { class: "planhead" }, ...head));
  draw();
  G.markSeen();
  return { bar: appBar({ title: "התוכנית", glyph: "plan" }), main: [...bits, nik, results] };
}
