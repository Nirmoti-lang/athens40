// ניקולה (ניקולאוס): הבטלר של הטיול. פונקציה אחת, tasks(now), מחשבת משימות פתוחות מהנתונים שבטלפון,
// וכל מסך מציג את הראשונה הרלוונטית לו, שורה אחת. בלי ג'מיני, בלי חלון קופץ, בלי הטיות מגדר.
// משימה נסגרת כשהתנאי שלה נעלם (סימנו "הוזמן"), לא כשניקולה אמר. כל משפט נגמר בלחיצה אחת.
import { h, ub, store, toast } from "./util.js";
import { icon } from "./icons.js";
import * as G from "./group.js";
import { byId, places, dayName, tripDayNow, TRIP_START, DAYS, collections, whenLabel } from "./model.js";
import { state } from "./state.js";
import { openAsk } from "./ask.js";
import { placeHref, go } from "./nav.js";

const MODE_KEY = "athens40-nikola-mode";
const MEM_KEY = "athens40-nikola-mem";
export const MODES = [["many", "הרבה"], ["some", "קצת"], ["ask", "רק כששואלים"]];
export const getMode = () => store.get(MODE_KEY, "some");
export const setMode = (mode) => store.set(MODE_KEY, mode);

const FOOD = new Set(["taverna_classic", "taverna_modern", "seafood", "chef", "casual", "coffee_am", "brunch", "cocktail", "wine"]);
const NEEDS_BOOKING = /מראש|שבוע|אינה אופציונלית/;
const NO_BOOKING = /לא צריך|בלי הזמנה|אין צורך/;
const UNVERIFIED = /לא מאומת|לא ידוע|סותרים/;
const DAY_NAMES = DAYS.map(([d, n]) => [d, n]);

const dateKey = (now) => `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
const minutes = (t) => (/^(\d\d):(\d\d)$/.test(t || "") ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) : null);
const plural = (n, one, two, many) => (n === 1 ? one : n === 2 ? two : `${n} ${many}`);

/* ---------- נתונים: חיים מהטלפון, או מוזרקים (למבחנים) ---------- */

export function liveData() {
  const me = G.myName();
  return {
    mode: getMode(),
    me,
    people: G.people(),
    saves: G.sharedSaves(),
    priv: Object.fromEntries(G.privateSaves().map((s) => [s.p, s])),
    nick: G.nicknames(),
    flights: G.flights(),
    hasProfile: G.hasProfile(),
    profileSkipped: Boolean(store.get("athens40-profile-skip")),
    mem: store.get(MEM_KEY, {}) || {},
    near: state.me,
    joinedDaysAgo: joinedDays(),
  };
}

function joinedDays() {
  const first = store.get("athens40-first-seen");
  if (!first) {
    if (G.joined()) store.set("athens40-first-seen", Date.now());
    return 0;
  }
  return Math.floor((Date.now() - first) / 864e5);
}

const saveMem = (mem) => store.set(MEM_KEY, mem);

/* ---------- עזרים על מקומות וימים ---------- */

const dayOfName = (word) => DAY_NAMES.find(([, n]) => n === word)?.[0] ?? null;

const WEEK = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];
const DAY_WORD = "(שישי|שבת|ראשון|שני|שלישי|רביעי|חמישי)";
const tripDate = (word) => dayOfName(word);

// קבוצת ימי הטיול שמופיעים בקטע טקסט, כולל טווחים ("שלישי-שבת")
function daySet(segment) {
  const set = new Set();
  for (const m of segment.matchAll(new RegExp(`${DAY_WORD}(?:\\s*(?:-|עד)\\s*${DAY_WORD})?`, "g"))) {
    if (m[2]) {
      for (let i = WEEK.indexOf(m[1]); ; i = (i + 1) % 7) {
        const d = tripDate(WEEK[i]);
        if (d != null) set.add(d);
        if (WEEK[i] === m[2]) break;
      }
    } else if (tripDate(m[1]) != null) set.add(tripDate(m[1]));
  }
  return set;
}

// ימי הפתיחה כשכתוב "... בלבד": "שבת וראשון 10:00-18:00 בלבד", "שלישי-שבת בלבד", "ראשון בלבד"
function openDays(text) {
  for (const clause of clausesOf(text)) {
    const at = clause.indexOf("בלבד");
    if (at < 0) continue;
    const segment = clause.slice(0, at).split(/,|:\s/).pop();
    if (/(?:צהריים|בוקר|ערב|לילה)\s*\(?\s*$/.test(segment) || /\(\s*[^)]*$/.test(clause.slice(0, at))) continue;
    const set = daySet(segment);
    if (set.size) return set;
  }
  return null;
}

// האם המקום סגור ביום הזה, לפי הטקסט בכרטיס. מחזיר "closed", "unverified" או ""
const clausesOf = (text) => text.split(/[.;](?!\d)/);

export function closedOn(p, day) {
  const text = p.dec_days || "";
  const name = dayName(day);
  if (!text || !name) return "";
  const open = openDays(text);
  if (open && !open.has(day)) return "closed";
  const conflicting = /פתוח כל יום/.test(text);
  if (new RegExp(`חוץ מ${name}`).test(text)) return "closed";
  for (const clause of clausesOf(text)) {
    if (!clause.includes(name)) continue;
    if (new RegExp(`${name}[^,]*סגור|סגור[^,]*${name}`).test(clause)) return conflicting || /ברוב|מקורות|סותרים|לא ברור|לא אומת|לא מאומת/.test(clause) ? "unverified" : "closed";
    if (/לא מאומת|סותרים|לא ידוע/.test(clause)) return "unverified";
  }
  return "";
}

const needsBooking = (p) => Boolean(p.booking) && !NO_BOOKING.test(p.booking) && NEEDS_BOOKING.test(p.booking);
const isFood = (p) => FOOD.has(p.category);
const km = (a, b) => (a?.lat == null || b?.lat == null ? 0 : Math.hypot((a.lat - b.lat) * 111, (a.lon - b.lon) * 88));

function who(data, n) {
  return (data.nick[n] || n || "").trim();
}

/* ---------- tasks(now): כל המשימות הפתוחות, ממוינות ---------- */

export function tasks(now = new Date(), data = liveData()) {
  const out = [];
  const day = tripDayNow(now);
  const hour = now.getHours();
  const date = dateKey(now);
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const daysLeft = Math.round((TRIP_START - todayStart) / 864e5);
  const saves = data.saves.filter((s) => byId.has(s.p));
  const byPlaceDay = (p, d) => saves.filter((s) => s.p === p && s.d === d);
  const booked = (p, d) => saves.some((s) => s.p === p && (d == null || s.d === d || s.d === 0) && s.b);
  const add = (t) => out.push({ day: null, place: null, ...t });

  // דרגה 1: להיום
  if (day) {
    const stops = new Map();
    for (const s of saves.filter((x) => x.d === day)) {
      const cur = stops.get(s.p);
      stops.set(s.p, cur ? { ...cur, s: cur.s === "eve" || s.s === "eve" ? "eve" : cur.s || s.s, t: cur.t || s.t, b: cur.b || s.b } : { ...s });
    }
    for (const [pid, s] of stops) {
      const p = byId.get(pid);
      const evening = s.s === "eve" || (minutes(s.t) ?? 0) >= 18 * 60;
      if (isFood(p) && evening && !booked(pid, day) && p.booking && !NO_BOOKING.test(p.booking)) {
        const when = s.t ? `ב-${s.t}` : "הערב";
        add({ id: `1a:${pid}`, tier: 1, place: pid, day, action: { type: "place", id: pid }, variants: [`להיום: ${p.name} ${when}, והשולחן עוד לא הוזמן.`, `${p.name} הערב, ועדיין בלי שולחן. שתי דקות ונסגור את זה.`, `להערב ב-${p.name} אין עוד הזמנה. הטלפון כאן.`] });
      }
      const closed = closedOn(p, day);
      if (closed) {
        add({
          id: `1b:${pid}`,
          tier: 1,
          place: pid,
          day,
          action: { type: "plan", day, mark: pid },
          variants: closed === "closed" ? [`להיום: ${p.name} סגור ב${dayName(day)}, והוא בתוכנית.`, `${p.name} לא פתוח היום. מעבירים או מחליפים?`] : [`${p.name} בתוכנית להיום, והימים שלו לא מאומתים. להתקשר לפני.`],
        });
      }
    }
    const timed = [...stops.values()].filter((s) => minutes(s.t) != null).sort((a, b) => minutes(a.t) - minutes(b.t));
    for (let i = 0; i < timed.length; i++) {
      for (let j = i + 1; j < timed.length; j++) {
        const A = byId.get(timed[i].p);
        const B = byId.get(timed[j].p);
        if (minutes(timed[j].t) - minutes(timed[i].t) < 60 && km(A, B) > 1.5) {
          add({ id: `1c:${A.id}:${B.id}`, tier: 1, day, action: { type: "plan", day }, variants: [`${A.name} ב-${timed[i].t} ו-${B.name} ב-${timed[j].t}: רחוק מדי בשביל שעה אחת.`, "שתי תחנות כמעט באותה שעה, ולא באותו אזור. כדאי להזיז אחת."] });
        }
      }
    }
    if (day === 22) {
      const off = minutes(data.flights.off);
      if (off != null) {
        const leave = (((off - 210) % 1440) + 1440) % 1440;
        const hh = String(Math.floor(leave / 60)).padStart(2, "0");
        add({ id: "1d", tier: 1, day, action: { type: "chat", q: "מתי יוצאים לשדה, ואיך? מונית לשישה היא שתיים." }, variants: [`להיום: יציאה לשדה עד ${hh}:${String(leave % 60).padStart(2, "0")}. מונית לשישה היא שתיים.`] });
      } else {
        add({ id: "1d", tier: 1, day, action: { type: "chat", q: "הטיסה שלנו חוזרת היום. מתי יוצאים לשדה ואיך? אכתוב לך את השעה." }, variants: ["היום חוזרים. מתי הטיסה? תכתבו לי ואחשב מתי יוצאים."] });
      }
    }
  }

  // דרגה 2: לפני שזה נהיה בעיה
  const lastDay = daysLeft > 0 || day;
  if (lastDay) {
    const people = new Map();
    for (const s of saves) (people.get(s.p) || people.set(s.p, new Set()).get(s.p)).add(s.n);
    for (const [pid, who_] of people) {
      const p = byId.get(pid);
      const d = saves.find((s) => s.p === pid && s.d)?.d || 0;
      if (d > 0 && who_.size >= 2 && needsBooking(p) && !booked(pid) && !(day && saves.some((s) => s.p === pid && s.d === day && isFood(p)))) {
        add({ id: `2a:${pid}`, tier: 2, place: pid, day: d || null, action: { type: "place", id: pid }, variants: [`${p.name}${d ? ` ל${dayName(d)}` : ""}: כאן מזמינים מראש, ועוד לא הוזמן.`, `${plural(who_.size, "אחד", "שניים", "אנשים")} כבר רוצים את ${p.name}. חסר רק שולחן.`, `${p.name} מתמלא מוקדם. מי מתקשר?`] });
      }
    }
    const birthday = places.filter((p) => p.pick === "birthday");
    if (daysLeft <= 10 && daysLeft > 0 && !saves.some((s) => byId.get(s.p)?.pick === "birthday")) {
      add({ id: "2b", tier: 2, action: { type: "collection", key: "birthday" }, variants: [`ערב החגיגה עוד פתוח. ${birthday.length} מקומות מחכים להכרעה.`, `עוד ${daysLeft} ימים, ולערב הגדול אין מקום.`] });
    }
    if ((daysLeft > 0 || day === 18) && daysLeft <= 16 && !saves.some((s) => s.d === 19 && isFood(byId.get(s.p)) && (s.s === "eve" || (minutes(s.t) ?? 0) >= 18 * 60))) {
      add({ id: "2c", tier: 2, day: 19, action: { type: "chat", q: "איפה אוכלים בשבת בערב? זה הערב שהכול מלא." }, variants: ["לשבת בערב עוד אין שולחן, וזה הערב שהכול מלא."] });
    }
    const acropolis = places.find((p) => p.id === "acropolis");
    if (acropolis && saves.some((s) => s.p === "acropolis" && s.d === 20)) {
      add({ id: "2d", tier: 2, place: "acropolis", day: 20, action: { type: "place", id: "acropolis" }, variants: ["האקרופוליס בראשון: כניסה חינם, ולכן עמוס מאוד. שני בבוקר רגוע יותר."] });
    }
    if (daysLeft === 1 || (day === 18 && hour < 18)) {
      const land = data.flights.land;
      if (!land) add({ id: "2e", tier: 2, action: { type: "chat", q: "נוחתים באתונה. מה כדאי לערב הראשון, קרוב ובלי לחץ?" }, variants: ["מחר נוחתים. כשתדעו שעה, אסדר ערב קרוב."] });
      else if (!saves.some((s) => s.d === 18 && (s.s === "eve" || (minutes(s.t) ?? 0) >= 18 * 60))) add({ id: "2e", tier: 2, action: { type: "chat", q: "איפה אוכלים בשישי בערב, קרוב ובלי לחץ?" }, variants: [`נוחתים ב-${land}. לערב הראשון כדאי משהו קרוב ובלי שעה קשיחה.`] });
    }
  }
  if (day && day < 22 && hour >= 21) {
    const next = saves.filter((s) => s.d === day + 1).sort((a, b) => (minutes(a.t) ?? 9999) - (minutes(b.t) ?? 9999));
    const first = next.find((s) => (minutes(s.t) ?? 9999) < 600);
    if (first) add({ id: "2f", tier: 2, day: day + 1, action: { type: "plan", day: day + 1 }, variants: [`מחר מתחילים ב-${first.t} ב-${byId.get(first.p).name}.`] });
    else if (!next.length) add({ id: "2f", tier: 2, day: day + 1, action: { type: "plan", day: day + 1 }, variants: ["למחר עוד אין כלום. לישון על זה, או לסדר עכשיו?"] });
  }
  if (day && hour >= 11 && hour < 21) {
    const nowMin = hour * 60 + now.getMinutes();
    const inStop = saves.some((s) => s.d === day && minutes(s.t) != null && nowMin >= minutes(s.t) && nowMin < minutes(s.t) + 90);
    const upcoming = inStop ? null : saves.filter((s) => s.d === day && minutes(s.t) != null && minutes(s.t) >= nowMin).sort((a, b) => minutes(a.t) - minutes(b.t))[0];
    if (upcoming) {
      const p = byId.get(upcoming.p);
      add({ id: `2n:${p.id}`, tier: 2, place: p.id, day, action: { type: "nav", id: p.id }, variants: [`הבא: ${p.name} ב-${upcoming.t}.`] });
    }
  }
  if (day && (hour < 4 || hour >= 22) && hour < 4) {
    add({ id: "2z", tier: 2, action: null, variants: [day === 19 ? "המטרו עובד כל הלילה, קווים 2 ו-3." : "המטרו כבר סגור. מוניות."] });
  }

  // דרגה 3: נעים לדעת
  const me = data.me;
  if (me) {
    const mine = saves.filter((s) => s.n === me).length;
    if (!mine && data.joinedDaysAgo >= 2) add({ id: "3a:me", tier: 3, action: { type: "home" }, variants: ["עוד לא סימנת כלום. דבר אחד שחייבים בטיול הזה?"] });
    if (!data.hasProfile && !data.profileSkipped) add({ id: "3b", tier: 3, once: true, action: { type: "me" }, variants: ["שתי שורות עליך, ואדע מה להציע."] });
  }
  const without = data.people.filter((p) => !saves.some((s) => s.n === p));
  if (without.length && data.people.length > 1) add({ id: "3a:all", tier: 3, planOnly: true, action: { type: "home" }, variants: ["לא כולם סימנו עדיין. שווה לשאול בקבוצה."] });

  // ברכת היום: פעם אחת, כשאין משימה חשובה יותר
  if (!out.some((t) => t.tier <= 2) && data.mem.greeted !== date) {
    const nick = who(data, me);
    const plan = day ? [...new Set(saves.filter((s) => s.d === day).map((s) => s.p))].length : 0;
    const first = day ? saves.filter((s) => s.d === day && minutes(s.t) != null).sort((a, b) => minutes(a.t) - minutes(b.t))[0] : null;
    let text = null;
    if (day && hour >= 5 && hour < 11) text = plan ? `קלימרה${nick ? `, ${nick}` : ""}. היום ${plural(plan, "תחנה אחת", "שתי תחנות", "תחנות")}${first ? `, והראשונה ב-${first.t}` : ""}.` : "קלימרה. היום פתוח לגמרי. רעיון?";
    else if (!day && daysLeft > 0) text = `עוד ${daysLeft} ${daysLeft === 1 ? "יום" : "ימים"}. ${saves.length ? `${new Set(saves.map((s) => s.p)).size} מקומות כבר בתוכנית.` : "עוד אין תוכנית."}`;
    if (text) add({ id: "3e", tier: 3, greet: true, action: day && !plan ? { type: "chat", q: "היום עוד פתוח לגמרי. מה כדאי?" } : { type: "home" }, variants: [text] });
  }

  // סינון לפי מצב, דחיות וסגירה
  const rank = { many: 3, some: 2, ask: 0 }[data.mode] ?? 2;
  const visible = out.filter((t) => {
    if (t.tier === 1) return true; // על דרגה 1 לא שותקים, גם ב"רק כששואלים"
    if (t.tier > rank) return false;
    const rec = data.mem.dismissed?.[t.id];
    if (rec?.date === date) return false;
    if (rec?.count >= 3 || (t.once && rec)) return false;
    return true;
  });
  const dismissedToday = (t) => data.mem.dismissed?.[t.id]?.date === date;
  return visible
    .filter((t) => t.tier > 1 || !dismissedToday(t))
    .sort((a, b) => a.tier - b.tier);
}

/* ---------- נוסח לפי יום, בלי לחזור על אותו משפט יומיים ברצף ---------- */

function textOf(task, now) {
  const mem = store.get(MEM_KEY, {}) || {};
  const date = dateKey(now);
  const picks = mem.picks?.date === date ? mem.picks : { date, idx: {}, prev: mem.picks?.idx || {} };
  if (picks.idx[task.id] == null) {
    const prev = picks.prev[task.id];
    picks.idx[task.id] = task.variants.length > 1 && prev != null ? (prev + 1) % task.variants.length : 0;
    saveMem({ ...mem, picks });
  }
  return task.variants[picks.idx[task.id]] || task.variants[0];
}

/* ---------- סגירה, פעולות והחזרה משיחה ---------- */

function dismiss(task, now) {
  const mem = store.get(MEM_KEY, {}) || {};
  const date = dateKey(now);
  const dismissed = { ...(mem.dismissed || {}) };
  const rec = dismissed[task.id] || { count: 0, date: "" };
  dismissed[task.id] = { count: rec.date === date ? rec.count : rec.count + 1, date };
  saveMem({ ...mem, dismissed });
}

export function act(task) {
  const a = task.action;
  if (!a) return;
  G.warmAI?.();
  if (a.type === "place") location.hash = placeHref(a.id);
  else if (a.type === "nav") window.open(byId.get(a.id).gmaps, "_blank", "noopener,noreferrer");
  else if (a.type === "plan") go(`plan/${a.day}`);
  else if (a.type === "collection") go(`c/${a.key}`);
  else if (a.type === "me") location.hash = placeHref("~me");
  else if (a.type === "chat") openAsk({ day: task.day ?? null, place: "", question: a.q });
  else go("");
}

// אחרי לחיצה על טלפון, אתר או העתקה: בחזרה לאפליקציה שואלים פעם אחת אם הצליח
export function noteContact(placeId) {
  store.set("athens40-nikola-call", { p: placeId, at: Date.now() });
}

export function markBooked(placeId, now = new Date()) {
  const was = G.mineOf(placeId);
  const shared = G.sharedSaves().find((s) => s.p === placeId && s.d) || G.sharedSaves().find((s) => s.p === placeId);
  G.saveShared(placeId, { d: was?.d || shared?.d || 0, s: was?.s || shared?.s || "", t: was?.t || shared?.t || "", b: true });
  const name = (G.nicknames()[G.myName()] || G.myName() || "").trim();
  toast(`סגור${name ? `, ${name}` : ""}. ${byId.get(placeId)?.name}.`);
}

export function pendingCall(now = Date.now()) {
  const rec = store.get("athens40-nikola-call");
  if (!rec || now - rec.at > 30 * 60e3 || now - rec.at < 3000) return null;
  return rec;
}
export const clearCall = () => store.set("athens40-nikola-call", null);

/* ---------- מה מוצג איפה ---------- */

export const urgent = (now = new Date(), data) => tasks(now, data).some((t) => t.tier === 1);

const hiddenByMem = (task, data, now) => {
  const rec = data.mem.dismissed?.[task.id];
  return Boolean(rec && (rec.date === dateKey(now) || rec.count >= 3));
};

function pickFor(slot, ctx, now, data) {
  const list = tasks(now, data);
  if (slot === "home") return list.find((t) => !t.planOnly);
  if (slot === "plan") return list.find((t) => t.tier === 1 || (ctx.day && t.day === ctx.day) || t.planOnly) || null;
  if (slot === "place") return list.find((t) => t.place === ctx.place) || null;
  return null;
}

// כרטיס מקום: מה שנוגע למקום הזה, גם כשאין משימה (סגור ביום שנבחר, אחרים סימנו, להזמין מראש)
function placeLine(ctx, data, now) {
  const p = byId.get(ctx.place);
  if (!p) return null;
  const saves = data.saves.filter((s) => s.p === p.id);
  for (const d of [...new Set(saves.map((s) => s.d).filter(Boolean))]) {
    const c = closedOn(p, d);
    if (c) return { id: `pc:${p.id}`, tier: 2, variants: c === "closed" ? [`סגור ב${dayName(d)}, והתוכנית שלכם ל${dayName(d)}.`, `ב${dayName(d)} המקום סגור, וזה היום שרשום בתוכנית.`] : [`הימים של ${p.name} לא מאומתים. להתקשר לפני.`], action: null };
  }
  const others = [...new Set(saves.map((s) => s.n).filter((n) => n !== data.me))].map((n) => who(data, n));
  if (others.length && data.mode === "many") return { id: `po:${p.id}`, tier: 3, variants: [`זה גם ברשימה של ${others.slice(0, 2).join(" ו")}.`, `${others.slice(0, 2).join(" ו")} כבר סימנו את זה.`], action: null };
  if (needsBooking(p) && !saves.some((s) => s.b)) return { id: `pb:${p.id}`, tier: 2, variants: ["צריך להזמין מראש.", "כדאי להזמין מראש."], action: null };
  return null;
}

function mapLine(data) {
  if (!data.near || data.mode !== "many") return null;
  let best = null;
  for (const s of data.saves.filter((x) => x.n === data.me)) {
    const p = byId.get(s.p);
    if (p?.lat == null) continue;
    const d = Math.hypot((p.lat - data.near[0]) * 111, (p.lon - data.near[1]) * 88);
    if (!best || d < best.d) best = { p, d };
  }
  return best && best.d <= 0.6 ? { id: `map:${best.p.id}`, tier: 3, variants: [`${best.p.name} מהתוכנית קרוב אליכם עכשיו.`], action: { type: "place", id: best.p.id } } : null;
}

const FIXED = {
  join: { id: "join", tier: 3, variants: ["ניקולאוס, ניקו לחברים. מי את/ה מהשישה?"], action: null },
  install: { id: "install", tier: 3, variants: ["קודם מתקינים, ואז אני מצטרף."], action: null },
};

const SAYS = {
  noresults: "לא מצאתי. אפשר לנסות מילה קצרה יותר.",
  empty: "עוד אין כאן כלום. לוחצים על הלב ליד מקום, ואני אזכור.",
  offline: "אין רשת. מה שכבר נטען נשאר, והשאר יישלח כשתחזור.",
  error: "לא הצלחתי לענות. לנסות שוב?",
};
export const says = (kind) => SAYS[kind] || SAYS.error;

export function nikolaLine(slot, ctx = {}, now = new Date()) {
  const data = liveData();
  if (data.mode === "ask" && !(slot === "join" || slot === "install")) {
    const urgentTask = tasks(now, data).find((t) => t.tier === 1);
    if (!urgentTask) return null;
    return render(urgentTask, now, data, slot);
  }
  let task = null;
  if (slot === "join" || slot === "install") task = FIXED[slot];
  else if (slot === "map") task = tasks(now, data).find((t) => t.tier === 1) || mapLine(data);
  else if (slot === "place") {
    task = pickFor("place", ctx, now, data) || placeLine(ctx, data, now);
    if (task && hiddenByMem(task, data, now) && task.tier > 1) task = null;
  }
  else task = pickFor(slot, ctx, now, data);
  if (task && slot === "map" && task.tier > 1 && hiddenByMem(task, data, now)) task = null;
  if (!task) return null;
  return render(task, now, data, slot);
}

function render(task, now, data, slot) {
  const text = textOf(task, now);
  const markGreeted = () => {
    if (!task.greet) return;
    const mem = store.get(MEM_KEY, {}) || {};
    saveMem({ ...mem, greeted: dateKey(now) });
  };
  if (task.greet) setTimeout(() => box.isConnected && markGreeted(), 4000);
  const box = h("div", { class: "nik" + (task.tier === 1 ? " nik--now" : ""), role: "note" });
  const clickable = task.action && slot !== "join" && slot !== "install";
  const body = clickable ? ub({ class: "nik-t", onclick: () => act(task) }, h("span", {}, text)) : h("span", { class: "nik-t nik-t--plain" }, text);
  box.append(...(task.tier === 1 ? [icon("bell", "nik-ico")] : [icon("nico", "nik-ico")]), body);
  box.append(
    ub({
      class: "nik-x",
      "aria-label": task.tier === 1 ? "לא עכשיו" : "לסגור",
      onclick: () => {
        dismiss(task, now);
        markGreeted();
        box.remove();
      },
    }, icon("close"))
  );
  return box;
}

// ההצעות בראש הצ'אט: אותן משימות, עד שלוש
export function suggestions(now = new Date()) {
  return tasks(now).slice(0, 3).map((t) => ({ text: textOf(t, now), run: () => act(t) }));
}
