// Nico (ניקולאוס): הבטלר של הטיול, בתוך האפליקציה (מופעל על ידי ג'מיני). שום דבר לא קורה לבד: כל פעולה היא כפתור שהמשתמש לוחץ.
// כש-canAsk() הוא false: בונים טקסט, מעתיקים ללוח ופותחים את ג'מיני (בלי API).
import { h, ub, toast, store, copyText, shrink } from "./util.js";
import { icon } from "./icons.js";
import * as G from "./group.js";
import { byId, places, topicBy, contactOf, dayName, slotName, tripDayNow, whenLabel, DAYS, TRIP_START } from "./model.js";
import { placeHref, route } from "./nav.js";
import { choiceButtons, requestJoin, whoLine } from "./who.js";
import { says, suggestions as nikolaSuggestions, urgent } from "./nikola.js";
import { state } from "./state.js";

const GEMINI = "https://gemini.google.com/app";
const LIMIT = 6000;
const CENTER = [37.9755, 23.7348];
const FOOD = new Set(["taverna_classic", "taverna_modern", "seafood", "chef", "casual", "coffee_am", "brunch", "cocktail", "wine"]);
const HIST_KEY = "athens40-ask-hist";
let ctx = { day: null, place: "" };
let pendingQuestion = "";
let liveAsk = null;
let liveList = null;

// קבצים לניקו: בזיכרון בלבד. אחרי תשובה הם מצורפים גם לשתי שאלות המשך, עד 10 דקות
const MAX_FILES = 3;
const MAX_TOTAL = 10e6;
const MAX_TEXT = 1e5;
const KEEP_MS = 10 * 60e3;
const NO_CARRY = { files: [], left: 0, at: 0 };
let attached = [];
let carry = NO_CARRY;
const carried = () => (carry.left > 0 && Date.now() - carry.at < KEEP_MS ? carry.files : []);
const dropUrl = (f) => f.url && (URL.revokeObjectURL(f.url), (f.url = ""));

async function readFile(file) {
  if (!file.size) throw new Error("type");
  let out;
  if (file.type.startsWith("image/")) {
    const { blob } = await shrink(file);
    out = { name: file.name || "תמונה", type: "image/jpeg", blob, url: "" };
  } else {
    const type = file.type === "application/pdf" || /\.pdf$/i.test(file.name) ? "application/pdf" : file.type === "text/plain" || /\.txt$/i.test(file.name) ? "text/plain" : "";
    if (!type) throw new Error("type");
    if (type === "text/plain" && file.size > MAX_TEXT) throw new Error("big");
    out = { name: file.name, type, blob: file, url: "" };
  }
  if (attached.reduce((sum, f) => sum + f.blob.size, out.blob.size) > MAX_TOTAL) throw new Error("big");
  if (out.type === "image/jpeg") out.url = URL.createObjectURL(out.blob);
  return out;
}

const fileNames = (names) => h("p", { class: "ask-files" }, ...names.map((n) => h("span", {}, icon("clip", "inl"), h("bdi", {}, n))));
let history = store.get(HIST_KEY, []) || [];

// פותח את המגירה. בלי ארגומנטים: ההקשר נקבע לפי המסך הנוכחי (יום בתוכנית או מקום פתוח)
export function openAsk(input) {
  useCopy = false;
  G.warmAI?.();
  const given = typeof input === "function" ? input() : input;
  pendingQuestion = given?.question || "";
  if (given) carry = NO_CARRY;
  if (given) ctx = { day: given.day ?? null, place: given.place || "" };
  else {
    const open = route.place && byId.has(route.place) ? route.place : "";
    const arg = route.view === "plan" ? (route.arg === "free" ? 0 : Number(route.arg) || null) : null;
    ctx = { day: arg ?? tripDayNow(), place: open };
  }
  // המגירה כבר פתוחה: השינוי בכתובת לא יורה אירוע, לכן שולחים את השאלה ישירות
  if (route.place === "~ask" && pendingQuestion && liveAsk && liveList?.isConnected) {
    liveAsk(pendingQuestion);
    pendingQuestion = "";
    return;
  }
  location.hash = placeHref("~ask");
}

const first = (text) => (text || "").replace(/\.\s[\s\S]*/, ".");

function placeLine(p) {
  const c = contactOf(p.id);
  const bits = [
    `${p.name}${p.name_gr ? ` (${p.name_gr})` : ""}`,
    [topicBy[p.category]?.name, p.neighborhood].filter(Boolean).join(", "),
    p.address && `כתובת: ${p.address}`,
    (p.event_date || p.dec_days) && `מתי: ${p.event_date || p.dec_days}`,
    p.price && `מחיר: ${p.price}`,
    c.phone && !c.closed && `טלפון: ${c.phone}`,
    c.closed && "נסגר לצמיתות",
    first(p.brief),
  ].filter(Boolean);
  return `- ${bits.join(". ")}`;
}

// מה שבתוכנית ליום: רק סימונים משותפים, בלי שמות (רק כמה רוצים)
function planLines(day) {
  const groups = new Map();
  for (const s of G.sharedSaves().filter((e) => e.d === day)) {
    const key = `${s.p}|${s.s}`;
    const g = groups.get(key) || { p: s.p, s: s.s, t: s.t, b: s.b, n: 0 };
    g.n++;
    groups.set(key, g);
  }
  return [...groups.values()].map((g) => `- ${byId.get(g.p)?.name || g.p}${g.s ? `, ${slotName(g.s)}` : ""}${g.t ? `, ${g.t}` : ""}${g.b ? ", שולחן הוזמן" : ""} (${g.n} ${g.n === 1 ? "רוצה" : "רוצים"})`);
}

// הקשר מהמסך, לשני המסלולים. בלי שמות, הודעות, "רק לי", קוד או כתובת הדירה
function contextText() {
  const lines = ["שישה חברים בני 40 (שלושה זוגות), אתונה 18-22.12.2026."];
  if (ctx.day) lines.push(`היום שנבחר: ${dayName(ctx.day)} ${ctx.day}.12.`);
  const open = byId.get(ctx.place);
  if (open) lines.push("המקום הפתוח עכשיו:", placeLine(open));
  const plan = ctx.day ? planLines(ctx.day) : [];
  if (plan.length) lines.push("מה שכבר בתוכנית ליום הזה:", ...plan);
  return lines.join("\n");
}

// הקשר לבטלר: מי שואל, מי הם האנשים, מה כל אחד סימן לכולם. "רק לי" של אחרים לא נכנס, וגם לא הודעות או קוד
function butlerContext() {
  const me = G.myName();
  const lines = [`מי שואל: ${me || "לא ידוע"}.`, contextText()];
  if (state.me) lines.push(`מיקום: ${state.me[0].toFixed(4)},${state.me[1].toFixed(4)}`);
  const about = Object.entries(G.profiles()).filter(([, t]) => t);
  if (about.length) lines.push("מה כל אחד כתב על עצמו:", ...about.map(([n, t]) => `- ${n}: ${t.replace(/\n/g, "; ")}`));
  const shared = G.sharedSaves().filter((s) => byId.has(s.p));
  if (shared.length) lines.push("מה כל אחד סימן שהוא רוצה:", ...shared.map((s) => `- ${s.n}: ${byId.get(s.p).name}, ${whenLabel(s.d, s.s)}${s.t ? ` ${s.t}` : ""}${s.b ? ", הוזמן" : ""}`));
  const mine = G.privateSaves().filter((s) => byId.has(s.p));
  if (mine.length) lines.push("פרטי של השואל (לא להזכיר בתשובה שמיועדת לשיתוף):", ...mine.map((s) => `- ${byId.get(s.p).name}${s.d ? `, ${whenLabel(s.d, s.s)}` : ""}`));
  return lines.join("\n");
}

function relevant(kind) {
  const anchor = byId.get(ctx.place);
  const from = anchor?.lat != null ? [anchor.lat, anchor.lon] : CENTER;
  const dist = (p) => (p.lat == null ? 99 : Math.hypot((p.lat - from[0]) * 111, (p.lon - from[1]) * 88));
  let pool = places.filter((p) => p.category !== "event");
  if (kind === "eat") pool = pool.filter((p) => FOOD.has(p.category));
  if (!anchor && ctx.day) {
    const planned = new Set(G.sharedSaves().filter((e) => e.d === ctx.day).map((e) => e.p));
    return [...pool.filter((p) => planned.has(p.id)), ...pool.filter((p) => !planned.has(p.id) && (p.pick || p.friend)).slice(0, 14)];
  }
  const near = pool.filter((p) => p.id !== ctx.place).sort((a, b) => dist(a) - dist(b)).slice(0, 10);
  return anchor ? [anchor, ...near] : near;
}

export function buildPrompt(question, kind = "") {
  let text = [
    "אנחנו שישה חברים בני 40 (שלושה זוגות), בטיול באתונה בין 18 ל-22.12.2026.",
    ctx.day ? `היום שאני שואל עליו: ${dayName(ctx.day)} ${ctx.day}.12.` : "",
    `השאלה: ${question}`,
    "כללים: תעדיף את הרשימה שלנו למטה. אם אתה לא בטוח במשהו (שעות פתיחה, הזמנות, מחירים), תגיד את זה במפורש ולא תמציא. תענה בעברית, בקצרה ובצורה מסודרת.",
  ].filter(Boolean).join("\n\n");
  const plan = ctx.day ? planLines(ctx.day) : [];
  if (plan.length) text += `\n\nמה שכבר בתוכנית ליום הזה:\n${plan.join("\n")}`;
  text += "\n\nהמקומות מהרשימה שלנו:";
  for (const p of relevant(kind)) {
    const line = `\n${placeLine(p)}`;
    if (text.length + line.length > LIMIT) break;
    text += line;
  }
  return text.slice(0, LIMIT);
}

const PRESETS = () => {
  const day = ctx.day ? `${dayName(ctx.day)} ${ctx.day}.12` : "אחד הימים בטיול";
  const place = byId.get(ctx.place);
  const eat = { label: "איפה לאכול קרוב לכאן", kind: "eat", q: place ? `איפה כדאי לאכול קרוב ל-${place.name}? תציע שלוש אפשרויות ותסביר למה.` : "איפה כדאי לאכול ליד כיכר סינטגמה? תציע שלוש אפשרויות ותסביר למה." };
  const plan = { label: "לסדר לנו את היום הזה", kind: "", q: `תסדר לנו תוכנית ליום ${day}: בוקר, צהריים, ערב ולילה, עם מרחקים הגיוניים בין המקומות.` };
  const rain = { label: "חלופה ליום גשום", kind: "", q: `יורד גשם ב${day}. מה כדאי לעשות במקום התוכנית? תציע חלופות מקורות.` };
  const book = { label: "לנסח הודעה להזמנת שולחן לשישה (באנגלית)", kind: "", q: `תנסח הודעה להזמנת שולחן לשישה${place ? ` ב-${place.name}` : ""} ל${day}.` };
  if (place) return [book, eat, { label: "מה עוד לעשות באזור", kind: "", q: `מה עוד כדאי לעשות ליד ${place.name}?` }];
  if (ctx.day) return [plan, rain, { label: "מה חסר בתוכנית?", kind: "", q: `תסתכל על מה שכבר בתוכנית ל${day}. מה חסר או לא הגיוני?` }];
  return [eat, { label: "מה כדאי לעשות הערב", kind: "", q: "מה כדאי לעשות הערב? תציע שלוש אפשרויות." }, plan];
};

/* ---------- מסלול חלופי: העתקה ופתיחת ג'מיני ---------- */

function copyBody(offline = false) {
  const note = h("div", { class: "ask-done", role: "status", hidden: true });
  const free = h("input", { id: "ask-free", type: "text", class: "ask-in", placeholder: "שאלה חופשית, למשל: מקום שקט לשיחה" });
  async function go(question, kind) {
    const text = buildPrompt(question, kind);
    const copying = navigator.clipboard?.writeText(text);
    window.open(GEMINI, "_blank", "noopener,noreferrer");
    let ok = false;
    try {
      await copying;
      ok = true;
    } catch {}
    note.hidden = false;
    note.replaceChildren(
      ok
        ? h("p", {}, icon("check", "inl"), h("b", {}, "הטקסט הועתק. מדביקים אותו בג'מיני."))
        : h("div", {}, h("p", {}, h("b", {}, "לא הצלחנו להעתיק. מסמנים את הטקסט ומעתיקים ידנית.")), h("textarea", { class: "ask-text", readonly: true, rows: "8", "aria-label": "הטקסט לג'מיני" }, text))
    );
    note.querySelector("textarea")?.select();
  }
  return h(
    "div",
    { class: "ask" },
    offline ? h("p", { class: "note" }, icon("cloudoff", "inl"), "העוזר צריך אינטרנט.") : null,
    h("p", {}, "בוחרים שאלה, והאפליקציה מעתיקה לג'מיני טקסט שלם עם מה שאנחנו יודעים. שמות, הודעות ושמירות פרטיות לא נכנסים."),
    note,
    h("ul", { class: "asks" }, ...PRESETS().map((p) => h("li", {}, ub({ class: "ask-b", onclick: () => go(p.q, p.kind) }, icon("send"), p.label)))),
    h("form", { class: "join-form", onsubmit: (e) => (e.preventDefault(), free.value.trim() && go(free.value.trim(), "")) }, h("label", { for: "ask-free" }, "או שאלה משלכם"), free, ub({ class: "btn pri big", type: "submit" }, "העתקה ופתיחת ג'מיני"))
  );
}

/* ---------- עוזר בתוך האפליקציה ---------- */

function placeCard(id) {
  const p = byId.get(id);
  if (!p) return null;
  return h("a", { class: "pcard", href: placeHref(p.id) }, h("span", { class: "nm", dir: "auto" }, p.name), h("span", { class: "mt" }, [topicBy[p.category]?.name, p.neighborhood].filter(Boolean).join(" · ")), whoLine(p.id));
}

function actionEl(a) {
  const p = byId.get(a.p);
  if (!p) return null;
  const done = h("p", { class: "muted", role: "status", hidden: true });
  if (a.type === "open") return ub({ class: "btn", onclick: () => (location.hash = placeHref(p.id)) }, icon("pinplace"), `לפתוח את ${p.name}`);
  if (a.type === "save") {
    const when = { d: Number(a.d) || 0, s: a.s || "", t: a.t || "" };
    const label = `להוסיף לתוכנית: ${whenLabel(when.d, when.s)}${when.t ? ` ${when.t}` : ""}`;
    const box = h("div", { class: "act-save" });
    const ask = () =>
      box.replaceChildren(
        h("p", {}, h("b", { dir: "auto" }, p.name), " · ", label.replace("להוסיף לתוכנית: ", "")),
        choiceButtons(
          () => {
            const run = () => (G.saveShared(p.id, when), box.replaceChildren(h("p", { role: "status" }, icon("check", "inl"), "נוסף לתוכנית, וכולם רואים.")));
            G.joined() ? run() : requestJoin(run);
          },
          () => (G.savePrivate(p.id, when), box.replaceChildren(h("p", { role: "status" }, icon("check", "inl"), "נוסף לתוכנית, רק לי.")))
        )
      );
    box.append(ub({ class: "btn", onclick: ask }, icon("heart"), label));
    return box;
  }
  if (a.type === "message") {
    const c = contactOf(p.id);
    const box = h("div", { class: "draft" });
    box.append(
      h("p", {}, h("b", {}, `טיוטת הודעה ל-${p.name}`)),
      h("p", { class: "draft-t", dir: "ltr" }, a.text),
      h(
        "div",
        { class: "row" },
        ub({ class: "btn pri", onclick: async () => toast((await copyText(a.text)) ? "ההודעה הועתקה" : "לא הצלחנו להעתיק") }, icon("copy"), "העתקת ההודעה למסעדה"),
        c.phone && !c.closed ? h("a", { class: "btn", href: `tel:${c.phone}` }, icon("phone"), "להתקשר") : null,
        c.book && !c.closed ? h("a", { class: "btn", href: c.book, target: "_blank", rel: "noopener noreferrer" }, icon("table"), "לדף ההזמנה") : null
      ),
      h("p", { class: "muted" }, "זו רק טיוטה, ושום שולחן לא הוזמן. אחרי שהזמנתם בפועל, מסמנים «הוזמן» בכרטיס המקום."),
      ub({ class: "linklike", onclick: () => (location.hash = placeHref(p.id)) }, "לכרטיס המקום")
    );
    return box;
  }
  return done;
}

function bubble(role, text) {
  return h("li", { class: `ab ab--${role}` }, h("div", { class: "bubble" }, h("p", { class: "msg-n" }, role === "user" ? "אני" : "Nico"), h("p", { class: "msg-t", dir: "rtl" }, text)));
}

function extras(entry, shareText) {
  const nodes = [];
  for (const id of entry.places || []) nodes.push(placeCard(id));
  for (const a of entry.actions || []) nodes.push(actionEl(a));
  if (G.enabled) {
    const box = h("div", { class: "share-box" });
    const send = () => {
      G.sendMessage({ id: crypto.randomUUID(), n: G.myName(), kind: "text", text: `ניקו: ${shareText}`.slice(0, 2000), p: "", reply: "" });
      box.replaceChildren(h("p", { class: "muted", role: "status" }, icon("check", "inl"), "נשלח לקבוצה"));
      toast("נשלח להודעות הקבוצה");
    };
    const go = () => (G.joined() ? send() : requestJoin(send));
    const share = ub({
      class: "linklike",
      onclick: () => {
        if (!G.privateSaves().length) return go();
        // אישור בתוך הבועה, כי הרצועה התחתונה נפתחת מאחורי המגירה
        box.replaceChildren(
          h("p", { role: "alert" }, h("b", {}, "ניקו ידע גם מה שסימנתם רק לעצמכם. לשלוח את התשובה לקבוצה?")),
          h("div", { class: "strip-btns" }, ub({ class: "btn big pri", onclick: go }, icon("send"), "לשלוח"), ub({ class: "btn big", onclick: () => box.replaceChildren(share) }, "ביטול"))
        );
      },
    }, icon("chat", "inl"), "שליחה להודעות הקבוצה");
    box.append(share);
    nodes.push(box);
  }
  return nodes.filter(Boolean);
}

function chatBody() {
  const list = h("ol", { class: "atalk", "aria-live": "polite" });
  const input = h("textarea", { class: "ta", rows: "1", maxlength: "500", placeholder: "שאלה חופשית", "aria-label": "שאלה לבטלר" });
  const presets = h("div", { class: "scroller" }, ...PRESETS().map((p) => ub({ class: "chip", onclick: () => ask(p.q) }, p.label)));
  const save = () => store.set(HIST_KEY, history.slice(-20));
  let busy = false;

  const picker = h("input", { type: "file", accept: "image/*,application/pdf,text/plain,.pdf,.txt", multiple: true, hidden: true });
  const chips = h("div", { class: "chips" });
  const fileNote = h("p", { class: "join-err", role: "alert" });
  let loading = false;
  function paintFiles() {
    const kept = attached.length ? [] : carried();
    chips.replaceChildren(
      ...attached.map((f) =>
        h("div", { class: "photo-chip" }, f.url ? h("img", { src: f.url, alt: "" }) : icon("clip"), h("span", { dir: "auto" }, f.name), ub({ class: "x", "aria-label": `הסרה: ${f.name}`, onclick: () => (dropUrl(f), (attached = attached.filter((x) => x !== f)), paintFiles()) }, icon("close")))
      ),
      ...(kept.length ? [h("div", { class: "photo-chip" }, icon("clip"), h("span", {}, "ניקו עוד זוכר את הקובץ"), ub({ class: "linklike", onclick: () => ((carry = NO_CARRY), paintFiles()) }, "להפסיק"))] : [])
    );
    chips.hidden = !chips.childElementCount;
    input.placeholder = attached.length ? "מה לבדוק כאן?" : "שאלה חופשית";
  }
  picker.onchange = async () => {
    const chosen = [...picker.files];
    picker.value = "";
    fileNote.textContent = "";
    loading = true;
    for (const file of chosen) {
      if (attached.length >= MAX_FILES) {
        fileNote.textContent = `עד ${MAX_FILES} קבצים בפעם אחת.`;
        break;
      }
      try {
        attached.push(await readFile(file));
        paintFiles();
      } catch (error) {
        fileNote.textContent = error.message === "big" ? "הקובץ גדול מדי בשביל ניקו." : "ניקו קורא תמונות, PDF וקובצי טקסט.";
      }
    }
    loading = false;
    paintFiles();
  };
  paintFiles();

  function paintExtras(li, entry) {
    li.querySelector(".bubble").append(...extras(entry, entry.text));
  }
  function render() {
    list.replaceChildren(
      ...history.flatMap((m) => {
        const li = bubble(m.role === "user" ? "user" : "model", m.text);
        if (m.role === "model") paintExtras(li, m);
        else if (m.files?.length) li.querySelector(".bubble").append(fileNames(m.files));
        return [li];
      })
    );
    list.lastElementChild?.scrollIntoView({ block: "end" });
  }

  async function ask(text) {
    const sent = attached;
    if (!text.trim() && sent.length) text = "מה יש כאן, ומה חשוב לנו לדעת?";
    if (busy || loading || !text.trim()) return;
    busy = true;
    fileNote.textContent = "";
    attached = [];
    const files = sent.length ? sent : carried();
    chips.hidden = true;
    const names = sent.map((f) => f.name);
    input.value = "";
    const prior = history.slice(-12).map((m) => ({ role: m.role, text: m.files?.length ? `${m.text} (צורף: ${m.files.join(", ")})` : m.text }));
    history.push({ role: "user", text, files: names });
    const mine = bubble("user", text);
    if (names.length) mine.querySelector(".bubble").append(fileNames(names));
    list.append(mine);
    const li = bubble("model", sent.length ? "רגע, קורא" : "רגע, בודק ברשימה שלכם");
    list.append(li);
    li.scrollIntoView({ block: "end" });
    const out = li.querySelector(".msg-t");
    try {
      const res = await G.askAI({ history: prior, text, files, context: butlerContext(), onText: (t) => ((out.textContent = t), li.scrollIntoView({ block: "end" })) });
      if (sent.length) {
        sent.forEach(dropUrl);
        carry = { files: sent, left: 2, at: Date.now() };
      } else if (files.length && carry.left > 1) carry = { ...carry, left: carry.left - 1 };
      else carry = NO_CARRY;
      const entry = { role: "model", text: res.text, places: res.places || [], actions: res.actions || [] };
      history.push(entry);
      out.textContent = res.text;
      paintExtras(li, entry);
    } catch (error) {
      history.pop();
      attached = [...sent, ...attached].slice(0, MAX_FILES);
      const reasons = {
        budget: "ניקו נח עד תחילת החודש. אפשר להמשיך דרך העתקה לג'מיני.",
        daily: "מספיק להיום, חוזרים מחר.",
      };
      out.textContent = reasons[error.message] || says("error");
      if (error.message === "budget") li.querySelector(".bubble").append(ub({ class: "btn", onclick: () => ((useCopy = true), mount()) }, icon("copy"), "העתקה לג'מיני"));
      else if (error.message !== "daily") input.value = text;
    } finally {
      save();
      busy = false;
      paintFiles();
    }
  }

  const sugs = nikolaSuggestions();
  const sugBox = sugs.length ? h("div", { class: "sugs" }, h("p", { class: "sugs-t" }, icon("nico", "inl"), "ניקו מציע"), ...sugs.map((x) => ub({ class: "ask-b", onclick: x.run }, x.text))) : null;
  liveAsk = ask;
  liveList = list;
  render();
  if (pendingQuestion) {
    const q = pendingQuestion;
    pendingQuestion = "";
    setTimeout(() => ask(q), 0);
  }
  const intro = history.length ? null : h("div", { class: "intro" }, icon("nico", "intro-ico"), h("p", {}, h("b", {}, "ניקולאוס, הבטלר שלכם באתונה. ניקו לחברים.")));
  return h(
    "div",
    { class: "ask" },
    intro,
    h("p", { class: "muted" }, "השיחה פרטית ונשמרת רק בטלפון הזה. ניקו לא שולח ולא מזמין שום דבר: כל פעולה היא כפתור שאתם לוחצים."),
    sugBox,
    list,
    presets,
    fileNote,
    chips,
    picker,
    h("form", { class: "ask-form", onsubmit: (e) => (e.preventDefault(), ask(input.value)) }, ub({ class: "round", "aria-label": "צירוף תמונה או קובץ", onclick: () => !busy && !loading && picker.click() }, icon("clip")), input, ub({ class: "round round--pri", type: "submit", "aria-label": "שליחה" }, icon("send"))),
    h("p", { class: "muted pow" }, "מופעל על ידי ג'מיני"),
    history.length ? ub({ class: "linklike", onclick: () => ((history = []), (carry = NO_CARRY), save(), render(), paintFiles()) }, icon("trash", "inl"), "ניקוי השיחה") : null
  );
}

let useCopy = false;
let mount = () => {};

export function askBody() {
  const box = h("div");
  const emergency = h("a", { class: "linklike emergency", href: "tel:112" }, icon("phone", "inl"), "חירום: 112");
  mount = () => box.replaceChildren(!useCopy && G.canAsk() ? chatBody() : copyBody(...(navigator.onLine ? [] : [true])), emergency);
  mount();
  return box;
}

// כפתור קבוע בסרגל העליון: לא מכסה את המפה ואת הניווט
export function butlerButton() {
  return ub({ class: "butler-b", "aria-label": "ניקו, הבטלר", onclick: () => openAsk() }, icon("nico"), h("span", { class: "nico-w" }, "Nico"), h("span", { class: "urgent-mark", hidden: true }, icon("bell", "inl")));
}

// סימן קטן (צורה, לא צבע) כשיש לניקו משהו דחוף להיום
export function refreshUrgent(wrap) {
  const on = urgent();
  const btn = wrap.firstChild;
  btn.querySelector(".urgent-mark").hidden = !on;
  on ? btn.setAttribute("aria-label", "ניקו, הבטלר: יש לו משהו להיום") : btn.setAttribute("aria-label", "ניקו, הבטלר");
}

export const askButton = (next, cls = "btn") => ub({ class: cls, onclick: () => openAsk(next) }, icon("nico"), "לשאול את Nico");
