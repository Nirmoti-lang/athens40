// סנכרון הקבוצה דרך Firestore: מי רוצה מה, והודעות. הכול יושב תחת קוד הקבוצה, שאינו בקוד הזה.
import { initializeApp } from "../vendor/firebase/firebase-app.js";
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager, collection, doc, getDoc, getDocFromServer,
  setDoc, deleteDoc, writeBatch, onSnapshot, query, orderBy, limitToLast, endBefore, getDocs, serverTimestamp, Bytes,
} from "../vendor/firebase/firebase-firestore.js";

import { harness, nowLine, select, cardLines } from "./harness.js";

// מזהים פומביים של הפרויקט (לא סוד). ההגנה היא כללי Firestore וקוד הקבוצה
const CONFIG = {
  apiKey: "AIzaSyDHyP0TlUY9w4sqVuHGDxw8lKtkc3W3Ogc",
  authDomain: "athens-40.firebaseapp.com",
  projectId: "athens-40",
  appId: "1:992719668222:web:8f574737c867cb240276af",
};
export const enabled = Boolean(CONFIG);

const app = enabled ? initializeApp(CONFIG) : null;
const db = enabled ? initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) }) : null;
const OK_KEY = "athens40-code-ok";
const MEDIA_CACHE = "athens40media";
const PAGE = 100;
const MAX_BLOB = 900000;
let code = "";
let group = {}; // מסמך הקבוצה: brief, models
const subs = new Set();
let stops = [];
let now, waiting, past, oldest, failed, quota, badCode, fromCache;
function reset() {
  now = { people: [], saves: [], messages: [] };
  waiting = { people: 0, saves: 0, messages: 0 };
  past = []; oldest = null; failed = new Map(); quota = false; badCode = false; fromCache = true; group = {};
}
reset();

const at = (...path) => doc(db, "g", code, ...path);
const col = (name) => collection(db, "g", code, name);
const saveId = (n, p) => `${encodeURIComponent(n)}~${p}`;
const ms = (t) => (t?.toMillis ? t.toMillis() : Date.now());
const remembered = (value) => {
  try {
    if (value === undefined) return localStorage.getItem(OK_KEY);
    if (value) localStorage.setItem(OK_KEY, value);
    else localStorage.removeItem(OK_KEY);
  } catch {}
  return null;
};

// שורת "כינויי חיבה: שם - כינוי, שם - כינוי" מתוך התדריך הפרטי
function nicknames() {
  const part = String(group.brief || "").split("כינויי חיבה:")[1]?.split("\n")[0] || "";
  return Object.fromEntries([...part.matchAll(/([\u05d0-\u05ea']+)\s*-\s*([\u05d0-\u05ea']+)/g)].map((m) => [m[1], m[2]]));
}

// תיקון איות של שם: "ישן > חדש" בתדריך הפרטי. כל מה שנרשם בשם הישן מוצג בשם החדש
function renames() {
  return Object.fromEntries([...String(group.brief || "").matchAll(/([א-ת']+)\s*>\s*([א-ת']+)/g)].map((m) => [m[1], m[2]]));
}

// מיקום הדירה, מתוך התדריך הפרטי בלבד
function homeAt() {
  const m = /מיקום הדירה: (\d+\.\d+), (\d+\.\d+)/.exec(String(group.brief || ""));
  return m && [Number(m[1]), Number(m[2])];
}

// שעות הנחיתה וההמראה באתונה, מתוך התדריך הפרטי
function flights() {
  const brief = String(group.brief || "");
  return { land: /נחיתה באתונה (\d\d:\d\d)/.exec(brief)?.[1] || "", off: /המראה מאתונה (\d\d:\d\d)/.exec(brief)?.[1] || "" };
}

function snapshotNow() {
  // הודעה שנדחתה בשרת נעלמת מ-Firestore, ולכן נשמרת כאן עד שמנסים שוב או מוחקים
  const all = [...past, ...now.messages];
  const ids = new Set(all.map((m) => m.id));
  const lost = [...failed.values()].filter((m) => !ids.has(m.id));
  const fixed = renames();
  const name = (n) => fixed[n] || n;
  const named = (list) => list.map((x) => (fixed[x.n] ? { ...x, n: fixed[x.n] } : x));
  const profiles = {};
  // כרטיס מלא גובר על ריק, וכרטיס בשם החדש גובר על הישן
  for (const x of [...now.people].sort((x, y) => Boolean(fixed[y.n]) - Boolean(fixed[x.n]))) profiles[name(x.n)] = x.about || profiles[name(x.n)] || "";
  return {
    people: Object.keys(profiles).sort((a, b) => a.localeCompare(b, "he")), renames: fixed, profiles,
    nicknames: nicknames(), flights: flights(),
    saves: named(now.saves),
    messages: named([...all.filter((m, i) => all.findIndex((x) => x.id === m.id) === i), ...lost]).sort((a, b) => a.at - b.at),
    pending: waiting.people + waiting.saves + waiting.messages,
    online: navigator.onLine && (!code || !fromCache),
    failed: [...failed.keys()], quota, badCode,
  };
}
const emit = () => { const state = snapshotNow(); subs.forEach((cb) => cb(state)); };

function note(e) {
  if (e.code === "resource-exhausted") quota = true;
  console.warn("sync", e.code);
}
function disconnect() { stops.forEach((stop) => stop()); stops = []; }

function subscribe() {
  disconnect();
  reset();
  const lost = (e) => {
    note(e);
    if (e.code === "permission-denied") { badCode = true; remembered(""); }
    emit();
  };
  const follow = (key, source, map) =>
    onSnapshot(source, { includeMetadataChanges: true }, (snap) => {
      now[key] = snap.docs.map((d) => map(d.data({ serverTimestamps: "estimate" }), d));
      fromCache = snap.metadata.fromCache;
      if (key === "messages" && !past.length) oldest = snap.docs[0] || null;
      waiting[key] = snap.docs.filter((d) => d.metadata.hasPendingWrites).length;
      emit();
    }, lost);
  stops = [
    onSnapshot(doc(db, "g", code), (snap) => { group = snap.data() || {}; emit(); }, lost),
    follow("people", col("people"), (v) => ({ n: String(v.n), about: typeof v.about === "string" ? v.about : "" })),
    follow("saves", col("saves"), (v) => ({ n: v.n, p: v.p, d: v.d, s: v.s, t: v.t || "", b: Boolean(v.b), at: ms(v.at) })),
    follow("messages", query(col("msgs"), orderBy("at"), limitToLast(PAGE)), (v, d) => ({ ...v, id: d.id, at: ms(v.at), pending: d.metadata.hasPendingWrites })),
  ];
}

export async function connect(raw) {
  const next = String(raw).trim().toLowerCase();
  if (!/^[a-z0-9]{8,24}$/.test(next)) throw new Error("code");
  if (next !== code || !stops.length) { code = next; subscribe(); } // גם בלי רשת: קורא מהמטמון המקומי
  if (remembered() === code) return;
  try {
    await getDocFromServer(doc(db, "g", code));
  } catch (e) {
    if (e.code !== "permission-denied") throw new Error("offline");
    disconnect(); code = ""; reset(); emit();
    throw new Error("code");
  }
  remembered(code);
}

export function watch(cb) {
  subs.add(cb);
  cb(snapshotNow());
  return () => subs.delete(cb);
}
addEventListener("online", emit);
addEventListener("offline", emit);

// בלי רשת ההבטחה של Firestore לא נפתרת עד שהיא חוזרת, לכן לא ממתינים לה
const later = (promise, message) => {
  promise.then(() => message && failed.delete(message.id), (e) => { note(e); if (message) failed.set(message.id, message); }).finally(emit);
};

export async function join(n) { later(setDoc(at("people", encodeURIComponent(n)), { n, at: serverTimestamp() }, { merge: true })); }
// "להכיר אותי": מה שהאדם כתב על עצמו, לקבוצה ולניקולה
export async function setProfile({ n, about }) { later(setDoc(at("people", encodeURIComponent(n)), { n, about: String(about).slice(0, 600), at: serverTimestamp() }, { merge: true })); }
export async function save({ n, p, d = 0, s = "", t = "", b = false }) { later(setDoc(at("saves", saveId(n, p)), { n, p, d, s, t, b, at: serverTimestamp() })); }
export async function unsave({ n, p }) {
  // גם שמירה שנרשמה לפני תיקון השם
  const old = Object.entries(renames()).filter(([, to]) => to === n).map(([from]) => from);
  for (const x of [n, ...old]) later(deleteDoc(at("saves", saveId(x, p))));
}

const int = (x, max) => Math.max(0, Math.min(max, Math.round(x || 0)));
export async function send(m, blob) {
  if (blob && blob.size > MAX_BLOB) throw new Error("size");
  const data = {
    n: m.n, kind: m.kind, text: String(m.text || "").slice(0, 2000), p: m.p || "", reply: m.reply || "",
    dur: int(m.dur, 130), w: int(m.w, 5000), h: int(m.h, 5000),
  };
  const batch = writeBatch(db);
  if (blob) {
    batch.set(at("media", m.id), { b: Bytes.fromUint8Array(new Uint8Array(await blob.arrayBuffer())), t: blob.type });
    await remember(m.id, blob);
  }
  batch.set(at("msgs", m.id), { ...data, at: serverTimestamp() });
  later(batch.commit(), { ...data, id: m.id, at: Date.now(), pending: false });
}
// עוד 100 הודעות ישנות, בקריאה חד-פעמית. מחזיר אם נשארו עוד
export async function older() {
  if (!oldest) return false;
  const snap = await getDocs(query(col("msgs"), orderBy("at"), endBefore(oldest), limitToLast(PAGE)));
  if (snap.empty) return false;
  past = [...snap.docs.map((d) => ({ ...d.data(), id: d.id, at: ms(d.data().at), pending: false })), ...past];
  oldest = snap.docs[0];
  emit();
  return snap.size === PAGE;
}
export async function removeMessage(id) {
  past = past.filter((m) => m.id !== id);
  if (failed.delete(id)) emit();
  const batch = writeBatch(db);
  batch.delete(at("msgs", id));
  batch.delete(at("media", id));
  later(batch.commit());
}

async function remember(id, blob) {
  try { await (await caches.open(MEDIA_CACHE)).put(`./media/${id}`, new Response(blob, { headers: { "Content-Type": blob.type } })); } catch {}
}
export async function media(id) {
  try { const hit = await (await caches.open(MEDIA_CACHE)).match(`./media/${id}`); if (hit) return hit.blob(); } catch {}
  const snap = await getDoc(at("media", id));
  if (!snap.exists()) throw new Error("missing");
  const { b, t } = snap.data();
  const blob = new Blob([b.toUint8Array()], { type: t });
  await remember(id, blob);
  return blob;
}

// ---------- הבטלר (ג'מיני). התקציב נעצר בצד של גוגל; כאן יש רק מגבלה יומית לטלפון ----------
// כל שאלה: כללים ואינדקס קצר (קבוע) + כרטיסים מלאים של עד 22 מקומות שנבחרו בטלפון לשאלה הזו.
const SITE_KEY = "6LdAYT4uAAAAAGt5oiXWl5TrTmc2X0BD8dQLjj0p"; // מזהה אתר פומבי, עובד רק מהכתובת של האפליקציה
const MODELS = ["gemini-3.8-flash", "gemini-3.5-flash-lite"]; // הראשון עונה; השני רק אם הראשון נכשל או לא ענה בזמן
const LEVEL = { "gemini-3.5-flash-lite": "MINIMAL", "gemini-3.6-flash": "MINIMAL" }; // רמת חשיבה לכל מודל; לשאר LOW (3.8 לא תומך ב-MINIMAL)
const DAILY = 25;        // שאלות ביום לטלפון
const TIMEOUT = 25000;   // אלפיות שנייה למודל אחד, ואז עוברים לבא
const EMERGENCY = /לא נוש|לא מגיב|התעלפ|מתעלפ|איבד הכרה|איבדה הכרה|דימום|מדמם|תאונה|חירום|אמבולנס|התקף|נחנק|תגובה אלרגית|שוד|שדדו|תקפו/;
const FIRST_AID = "112 לכל חירום. 166 אמבולנס, 100 משטרה.";
const SLOT_NAMES = { am: "בוקר", noon: "צהריים", eve: "ערב", night: "לילה" };
const WANTS_SAVE = /סדר|תוכנית|תכנן|מסלול|לו"ז|תוסיף|להוסיף|נוסיף|תשמור|לשמור|תקבע|לקבוע|נקבע|תכניס|להכניס/;
const WANTS_MESSAGE = /הזמ|תזמין|שולחן|הודעה|תכתוב|לכתוב|תנסח|לנסח|לשריין|מקום ל|book|reserv|table/i;
const contactsMap = () => (typeof CONTACTS === "undefined" ? {} : CONTACTS);
let ai = null, ready = null;
export const canAsk = () => enabled && navigator.onLine;

// טוען את ה-SDK ומביא אסימון App Check. קוראים לזה כשפותחים את המגירה, כדי שהשאלה הראשונה לא תחכה. לא עולה כסף
export function warm() {
  if (!enabled) return Promise.resolve();
  ready = ready || (async () => {
    const [check, sdk] = await Promise.all([import("../vendor/firebase/firebase-app-check.js"), import("../vendor/firebase/firebase-ai.js")]);
    const appCheck = check.initializeAppCheck(app, { provider: new check.ReCaptchaEnterpriseProvider(SITE_KEY), isTokenAutoRefreshEnabled: false });
    ai = { sdk, root: sdk.getAI(app, { backend: new sdk.GoogleAIBackend() }), built: new Map() };
    check.getToken(appCheck).catch(() => {});
  })().catch((e) => { ready = null; throw e; });
  return ready;
}

async function getModels() {
  await warm();
  const info = group || {}; // מסמך הקבוצה כבר בזיכרון (מתעדכן ב-onSnapshot)
  const names = Array.isArray(info.models) && info.models.length ? info.models : MODELS;
  const key = `${names.join()}|${info.brief || ""}`;
  if (!ai.built.has(key)) {
    const systemInstruction = harness({ places: DATA, cats: CATS, contacts: contactsMap(), brief: info.brief });
    ai.built.clear();
    ai.built.set(key, names.map((model) => ai.sdk.getGenerativeModel(ai.root, {
      model, systemInstruction, generationConfig: { maxOutputTokens: 2000, thinkingConfig: { thinkingLevel: LEVEL[model] || "LOW" } },
    })));
  }
  return ai.built.get(key);
}

function parse(full, asked = "") {
  const cut = full.lastIndexOf("@@");
  const text = (cut < 0 ? full : full.slice(0, cut)).replace(/\*\*|^#+\s*/gm, "").replace(/\n{3,}/g, "\n\n").trim();
  let extra = {};
  try { const raw = full.slice(cut < 0 ? full.lastIndexOf('{"places"') : cut + 2); extra = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1)); } catch {}
  const byName = new Map(DATA.map((p) => [String(p.name).toLowerCase(), p.id]));
  const idOf = (x) => (DATA.some((p) => p.id === x) ? x : byName.get(String(x || "").toLowerCase().trim()) || "");
  // פעולה מוצגת רק אם ביקשו אותה: שמירה כשביקשו לסדר או להוסיף, הודעה כשביקשו להזמין או לכתוב
  const actions = (Array.isArray(extra.actions) ? extra.actions : []).map((a) => a && { ...a, p: idOf(a.p) }).filter((a) => a && a.p)
    .filter((a) => (a.type === "save" ? WANTS_SAVE.test(asked) : a.type === "message" ? WANTS_MESSAGE.test(asked) : true)).slice(0, 4).map((a) =>
      a.type === "save"
        ? { type: "save", p: a.p, d: [18, 19, 20, 21, 22].includes(a.d) ? a.d : 0, s: SLOT_NAMES[a.s] ? a.s : "", t: /^([01]\d|2[0-3]):[0-5]\d$/.test(a.t) ? a.t : "" }
        : a.type === "message" ? { type: "message", p: a.p, text: String(a.text || "").slice(0, 600) } : { type: "open", p: a.p });
  let places = [...new Set((Array.isArray(extra.places) ? extra.places : []).map(idOf).filter(Boolean))];
  // אם המודל שכח את השורה: מקומות ששמם מופיע בטקסט, לפי סדר ההופעה
  if (!places.length) places = DATA.filter((p) => p.name.length > 3 && text.includes(p.name)).sort((a, b) => text.indexOf(a.name) - text.indexOf(b.name)).map((p) => p.id);
  return { text, places: places.slice(0, 5), actions };
}

const base64 = (blob) => new Promise((ok, no) => {
  const r = new FileReader();
  r.onload = () => ok(String(r.result).split(",")[1] || "");
  r.onerror = no;
  r.readAsDataURL(blob);
});

// files: [{ name, type, blob }] שניקו קורא יחד עם השאלה. לא נשמרים בשום מקום
export async function ask({ history = [], text, context = "", files = [], onText }) {
  const day = new Date().toDateString();
  let used = {};
  try { used = JSON.parse(localStorage.getItem("athens40-ask")) || {}; } catch {}
  const count = used.day === day ? used.n : 0;
  if (count >= DAILY && !EMERGENCY.test(String(text))) throw new Error("daily");
  const question = String(text).slice(0, 1500);
  const state = String(context).slice(0, 6000);
  const prior = history.slice(-6);
  const pick = select({ places: DATA, text: question, context: state, history: prior, home: homeAt() });
  const cards = cardLines({ places: DATA, contacts: contactsMap(), ids: pick.ids, anchor: pick.anchor });
  const extra = await Promise.all(files.slice(0, 3).map(async (f) => ({ inlineData: { mimeType: f.type, data: await base64(f.blob) } })));
  const names = files.length ? `[קבצים מצורפים]\n${files.map((f) => f.name).join("\n")}\n\n` : "";
  const contents = [
    ...prior.map((m) => ({ role: m.role === "model" ? "model" : "user", parts: [{ text: String(m.text).slice(0, 1500) }] })),
    { role: "user", parts: [...extra, { text: `[מצב האפליקציה]\n${nowLine()}\n${state}\n\n[כרטיסי מקומות לשאלה הזו]\n${cards}\n\n${names}[השאלה]\n${question}` }] },
  ];
  const asked = `${question} ${[...prior].reverse().find((m) => m.role !== "model")?.text || ""}`;
  // חירום: המספרים מופיעים מיד, עוד לפני שהמודל עונה
  const urgent = EMERGENCY.test(question);
  const lead = (t) => (urgent && !/^\s*112/.test(t) ? `${FIRST_AID}
${t}` : t);
  if (urgent) onText?.(FIRST_AID);
  let last;
  let models = [];
  try { models = await getModels(); } catch (e) { last = e; }
  for (const model of models) {
    try {
      const { stream } = await model.generateContentStream({ contents }, { timeout: files.length ? TIMEOUT * 2 : TIMEOUT });
      let full = "";
      for await (const part of stream) {
        full += part.text();
        const shown = full.split("@@")[0].replace(/\*\*/g, "").replace(/@$/, "").trimEnd();
        if (shown) onText?.(lead(shown));
      }
      if (!full.split("@@")[0].trim()) continue;
      try { localStorage.setItem("athens40-ask", JSON.stringify({ day, n: count + 1 })); } catch {}
      const out = parse(full, asked);
      return { ...out, text: lead(out.text) };
    } catch (e) { last = e; console.warn("ask", e.code || "", String(e.message).slice(0, 300)); }
  }
  if (urgent) return { text: `${FIRST_AID}
לא הצלחתי להתחבר. מתקשרים עכשיו.`, places: [], actions: [] };
  // budget: התקציב החודשי נגמר או שיש עומס. daily: המגבלה היומית בטלפון. failed: כל השאר
  throw new Error(/429|quota|exhausted|spend|billing/i.test(String(last?.message)) ? "budget" : "failed");
}
