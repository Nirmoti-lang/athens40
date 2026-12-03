// מצב הקבוצה: מי אני, מי סימן מה, הודעות. הכול דרך backend.js. שמירה פרטית נשארת רק בטלפון.
import * as backend from "./backend.js";
import { store, toast } from "./util.js";

export const enabled = backend.enabled;
const GROUP_KEY = "athens40-group";
const PRIVATE_KEY = "athens40-private";
const LEGACY_KEY = "athens40-saved";
const SEEN_KEY = "athens40-seen";
const READ_KEY = "athens40-chatread";
const NAME_RE = /^\p{L}[^\d_<>|]{0,19}$/u;
const CODE_RE = /^[a-z0-9]{8,24}$/i;

const kept = store.get(GROUP_KEY, {}) || {};
const G = {
  code: kept.code || "",
  name: kept.name || "",
  people: [],
  saves: [],
  messages: [],
  pending: 0,
  online: true,
  failed: [],
  quota: false,
  badCode: false,
  synced: 0,
  profiles: {},
  nicknames: {},
  flights: { land: "", off: "" },
};

// שמירות פרטיות: {מזהה מקום: {d, s, t, b}}. שמירות ישנות (רשימה פשוטה) הן פרטיות.
let priv = store.get(PRIVATE_KEY, null);
if (!priv) {
  priv = Object.fromEntries((store.get(LEGACY_KEY, []) || []).map((id) => [id, { d: 0, s: "", t: "", b: false }]));
  store.set(PRIVATE_KEY, priv);
}

const emit = (name) => document.dispatchEvent(new CustomEvent(name, { detail: { id: null } }));
const savePriv = () => store.set(PRIVATE_KEY, priv);
const saveGroup = () => store.set(GROUP_KEY, { code: G.code, name: G.name });
const fail = (promise) => promise?.catch?.(() => toast("הפעולה לא עברה. נסו שוב."));

export const getCode = () => G.code;
export const myName = () => G.name;
export const joined = () => enabled && Boolean(G.code && G.name);
export const hasCode = () => enabled && Boolean(G.code);
export const isBadCode = () => G.badCode;
export const people = () => G.people;
export const nicknames = () => G.nicknames;
export const flights = () => G.flights;
export const warmAI = () => backend.warm?.()?.catch?.(() => {});
export const profileOf = (n) => G.profiles[n] || "";
export const hasProfile = () => Boolean(G.name && G.profiles[G.name]);
export const profiles = () => G.profiles;
export const saveProfile = (about) => fail(backend.setProfile?.({ n: G.name, about: String(about).slice(0, 600) }));
export const sharedSaves = () => G.saves;
export const savesOf = (id) => G.saves.filter((s) => s.p === id);
export const messages = () => G.messages;
export const pendingCount = () => G.pending;
export const isOnline = () => G.online;
export const failedIds = () => G.failed;
export const quotaHit = () => G.quota;
export const lastSynced = () => G.synced;
export const privateSaves = () => Object.entries(priv).map(([p, v]) => ({ p, ...v }));

// השמירה שלי למקום: {mode:"shared"|"private", d, s, t, b} או null
export function mineOf(id) {
  const shared = G.name && G.saves.find((s) => s.p === id && s.n === G.name);
  if (shared) return { mode: "shared", d: shared.d, s: shared.s, t: shared.t || "", b: Boolean(shared.b) };
  return priv[id] ? { mode: "private", t: "", b: false, ...priv[id] } : null;
}
export const isSaved = (id) => Boolean(mineOf(id));
export const mineCount = () => new Set([...Object.keys(priv), ...G.saves.filter((s) => s.n === G.name).map((s) => s.p)]).size;

/* ---------- קישור הצטרפות: ?g=<קוד> ---------- */

export const parseCode = (text) => {
  const raw = String(text || "").trim();
  let candidate = raw;
  try {
    candidate = new URL(raw).searchParams.get("g") || raw;
  } catch {}
  candidate = candidate.replace(/^g=/, "").trim();
  return CODE_RE.test(candidate) ? candidate.toLowerCase() : "";
};

// מחזיר true אם נמצא קוד בכתובת. את הפרמטר מוחקים מהכתובת רק כשלא צריך אותו להתקנה (keepInUrl)
export function adoptCodeFromUrl(keepInUrl) {
  const code = parseCode(new URLSearchParams(location.search).get("g") || "");
  if (!code) return false;
  if (code !== G.code) Object.assign(G, { code, name: "", badCode: false });
  saveGroup();
  if (!keepInUrl) history.replaceState(null, "", location.pathname + location.hash);
  return true;
}

/* ---------- שמירה ---------- */

const norm = (w) => ({ d: w.d || 0, s: w.s || "", t: w.t || "", b: Boolean(w.b) });

export function saveShared(id, when = {}) {
  const w = norm(when);
  delete priv[id];
  savePriv();
  fail(backend.save({ n: G.name, p: id, ...w }));
  emit("saved-change");
}

export function savePrivate(id, when = {}) {
  const was = mineOf(id);
  priv[id] = norm(when);
  savePriv();
  if (was?.mode === "shared") fail(backend.unsave({ n: G.name, p: id }));
  emit("saved-change");
}

export function unsave(id) {
  const was = mineOf(id);
  delete priv[id];
  savePriv();
  if (was?.mode === "shared") fail(backend.unsave({ n: G.name, p: id }));
  emit("saved-change");
  return was;
}

export function restore(id, was) {
  if (!was) return;
  was.mode === "shared" && joined() ? saveShared(id, was) : savePrivate(id, was);
}

export function setWhen(id, patch) {
  const was = mineOf(id);
  if (!was) return;
  const next = { ...was, ...patch };
  was.mode === "shared" ? saveShared(id, next) : savePrivate(id, next);
}

export function moveTo(id, mode) {
  const was = mineOf(id) || {};
  mode === "shared" ? saveShared(id, was) : savePrivate(id, was);
}

/* ---------- הצטרפות ---------- */

export const validName = (raw) => {
  const name = String(raw || "").split(/\s+/).filter(Boolean).join(" ");
  return NAME_RE.test(name) ? name : "";
};

const waiters = [];
const nextSnapshot = (ms) =>
  new Promise((resolve) => {
    waiters.push(resolve);
    setTimeout(resolve, ms);
  });

// זורק Error("code") או Error("offline"). בלי רשת הקוד נשמר והאימות יקרה כשתהיה רשת.
export async function connectGroup(code) {
  const next = parseCode(code);
  if (!next) throw new Error("code");
  try {
    await backend.connect(next);
    G.badCode = false;
    await nextSnapshot(2500);
  } catch (error) {
    if (error.message !== "offline") throw error;
    G.code = next;
    saveGroup();
    throw error;
  }
  if (next !== G.code) G.name = "";
  G.code = next;
  saveGroup();
  emit("group-change");
}

export async function joinAs(name) {
  const clean = validName(name);
  if (!clean) throw new Error("name");
  await backend.join(clean);
  G.name = clean;
  saveGroup();
  emit("saved-change");
  emit("group-change");
}

/* ---------- הודעות ---------- */

export const sendMessage = (m, blob) => fail(backend.send(m, blob));
export const deleteMessage = (id) => fail(backend.removeMessage(id));
export const getMedia = (id) => backend.media(id);
export const canAsk = () => typeof backend.canAsk === "function" && backend.canAsk() === true;
export const askAI = (args) => backend.ask(args);
export const loadOlder = () => backend.older?.() ?? Promise.resolve(false);

export const lastRead = () => store.get(READ_KEY, 0) || 0;
export function markRead() {
  const latest = Math.max(0, ...G.messages.map((m) => m.at || 0));
  if (latest > lastRead()) {
    store.set(READ_KEY, latest);
    emit("chat-change");
  }
}
export const unreadCount = () => {
  const since = lastRead();
  return G.messages.filter((m) => !m.pending && m.n !== G.name && (m.at || 0) > since).length;
};

/* ---------- "מה חדש מאז שהיית כאן" ---------- */

export const lastSeen = () => store.get(SEEN_KEY, 0) || 0;
export function markSeen() {
  store.set(SEEN_KEY, Date.now());
}
export function whatsNew() {
  if (!joined()) return null;
  const since = lastSeen();
  if (!since) return null;
  const newSaves = G.saves.filter((s) => s.n !== G.name && (s.at || 0) > since);
  const who = [...new Set(newSaves.map((s) => s.n))];
  const unread = unreadCount();
  if (!newSaves.length && !unread) return null;
  return { who, saves: new Set(newSaves.map((s) => s.p)).size, messages: unread };
}

/* ---------- מצב חי ---------- */

let sigSaves = "";
let sigChat = "";
let sigNet = "";
function onSnapshot(snap) {
  if (snap.renames?.[G.name]) {
    G.name = snap.renames[G.name];
    saveGroup();
    backend.join(G.name).catch(() => {});
  }
  G.people = snap.people || [];
  G.saves = snap.saves || [];
  G.messages = snap.messages || [];
  G.pending = snap.pending || 0;
  G.online = snap.online !== false;
  G.failed = snap.failed || [];
  G.quota = Boolean(snap.quota);
  G.profiles = snap.profiles || {};
  G.nicknames = snap.nicknames || {};
  G.flights = snap.flights || { land: "", off: "" };
  if (snap.badCode && !G.badCode) {
    G.badCode = true;
    toast("הקישור הזה כבר לא פעיל. בקשו ממוטי קישור חדש.");
    emit("group-change");
  }
  if (G.online) G.synced = Date.now();
  const saves = JSON.stringify([G.saves.map((s) => [s.n, s.p, s.d, s.s, s.t, s.b]), G.people, G.pending > 0, G.profiles, G.nicknames, G.flights]);
  const chat = JSON.stringify([G.messages.map((m) => [m.id, m.pending]), G.online, G.pending, G.failed]);
  const net = JSON.stringify([G.online, G.pending, G.quota]);
  if (saves !== sigSaves) {
    sigSaves = saves;
    emit("saved-change");
  }
  if (chat !== sigChat) {
    sigChat = chat;
    emit("chat-change");
  }
  if (net !== sigNet) {
    sigNet = net;
    emit("net-change");
  }
  waiters.splice(0).forEach((done) => done());
}

async function reconnect() {
  if (!G.code) return;
  try {
    await backend.connect(G.code);
    G.badCode = false;
    if (G.name) backend.join(G.name).catch(() => {});
  } catch (error) {
    if (error.message === "code") {
      G.badCode = true;
      emit("group-change");
    }
  }
}

export function startGroup() {
  if (!enabled) return;
  backend.watch(onSnapshot);
  addEventListener("online", reconnect);
  reconnect();
}
