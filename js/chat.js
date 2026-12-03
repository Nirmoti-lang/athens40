// הודעות: בועות כמו בקבוצת וואטסאפ, הקלטה, תמונה, צירוף מקום וקישורים.
import { h, ub, toast } from "./util.js";
import { icon } from "./icons.js";
import * as G from "./group.js";
import { byId, topicBy, search, places, isFeatured } from "./model.js";
import { placeHref, go } from "./nav.js";
import { appBar } from "./views.js";
import { whoLine, requestJoin, undoStrip } from "./who.js";
import { store } from "./util.js";

const MAX_BYTES = 900000;
const MAX_REC = 120;
const URL_RE = /(https?:\/\/[^\s<>"']+)/g;
const draft = { text: "", reply: "", place: "", photo: null };
const localBlobs = new Map();
const hiding = new Set();
const deleteTimers = new Map();
let live = null;
let nowPlaying = null;
export const viewer = { url: "", caption: "", blob: null };

export const chatCountFor = (id) => G.messages().filter((m) => m.p === id).length;

/* ---------- טקסט וזמן ---------- */

function linkify(text) {
  const frag = document.createDocumentFragment();
  text.split(URL_RE).forEach((part, i) => {
    if (i % 2) {
      try {
        const url = new URL(part);
        if (/^https?:$/.test(url.protocol)) return frag.append(h("a", { href: url.href, target: "_blank", rel: "noopener noreferrer" }, part));
      } catch {}
    }
    frag.append(document.createTextNode(part));
  });
  return frag;
}

const hm = (at) => new Date(at || Date.now()).toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit" });
const dayKey = (at) => new Date(at || Date.now()).toDateString();
function dayLabel(at) {
  const d = new Date(at || Date.now());
  const today = new Date();
  const yesterday = new Date(today.getTime() - 864e5);
  if (d.toDateString() === today.toDateString()) return "היום";
  if (d.toDateString() === yesterday.toDateString()) return "אתמול";
  return d.toLocaleDateString("he-IL", { weekday: "long", day: "numeric", month: "numeric" });
}
const clock = (sec) => `${Math.floor((sec || 0) / 60)}:${String(Math.floor((sec || 0) % 60)).padStart(2, "0")}`;
const snippet = (m) => (m.kind === "voice" ? "הקלטה" : m.kind === "photo" ? m.text || "תמונה" : m.text || (m.p ? byId.get(m.p)?.name : "")).slice(0, 60);

/* ---------- נגן ---------- */

function player(m) {
  const speeds = [1, 1.5, 2];
  let speed = 0;
  let audio = null;
  const play = ub({ class: "p-play", "aria-label": "הפעלה" }, icon("play"));
  const fill = h("span", { class: "p-fill" });
  const bar = h("span", { class: "p-bar", role: "progressbar", "aria-label": "התקדמות ההקלטה", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": "0" }, fill);
  const time = h("span", { class: "p-time" }, clock(m.dur));
  const rate = ub({ class: "p-speed", "aria-label": "מהירות השמעה" }, "1×");
  const setIcon = (name) => play.firstChild.replaceChildren(icon(name));

  async function ensure() {
    if (audio) return audio;
    const blob = localBlobs.get(m.id) || (await G.getMedia(m.id));
    audio = new Audio(URL.createObjectURL(blob));
    audio.addEventListener("timeupdate", () => {
      const total = m.dur || (Number.isFinite(audio.duration) ? audio.duration : 0);
      const pct = total ? Math.min(100, (audio.currentTime / total) * 100) : 0;
      fill.style.width = `${pct}%`;
      bar.setAttribute("aria-valuenow", String(Math.round(pct)));
      time.textContent = clock(audio.currentTime);
    });
    audio.addEventListener("ended", () => {
      setIcon("play");
      fill.style.width = "0";
      time.textContent = clock(m.dur);
    });
    return audio;
  }
  play.firstChild.onclick = async () => {
    try {
      const a = await ensure();
      if (!a.paused) return a.pause(), setIcon("play");
      if (nowPlaying && nowPlaying !== a) nowPlaying.pause();
      nowPlaying = a;
      a.playbackRate = speeds[speed];
      await a.play();
      setIcon("pause");
    } catch {
      toast("לא הצלחנו להשמיע את ההקלטה");
    }
  };
  rate.firstChild.onclick = () => {
    speed = (speed + 1) % speeds.length;
    rate.firstChild.textContent = `${speeds[speed]}×`;
    if (audio) audio.playbackRate = speeds[speed];
  };
  return h("div", { class: "player" }, play, bar, time, rate);
}

/* ---------- תמונות ---------- */

function photoEl(m) {
  const img = h("img", { alt: m.text || "תמונה", decoding: "async" });
  const box = h("button", { class: "photo", type: "button", "aria-label": "פתיחת התמונה בגודל מלא" }, img);
  if (m.w && m.h) box.style.aspectRatio = `${m.w} / ${m.h}`;
  (localBlobs.has(m.id) ? Promise.resolve(localBlobs.get(m.id)) : G.getMedia(m.id))
    .then((blob) => ((box._blob = blob), (img.src = URL.createObjectURL(blob))))
    .catch(() => box.classList.add("photo--fail"));
  box.onclick = () => {
    if (!img.src) return;
    viewer.url = img.src;
    viewer.caption = m.text || "";
    viewer.blob = box._blob || null;
    location.hash = placeHref("~img");
  };
  return h("ui-button", {}, box);
}

export function viewerBody() {
  const save = ub({
    class: "btn",
    onclick: async () => {
      const file = new File([viewer.blob], "athens40.jpg", { type: viewer.blob.type || "image/jpeg" });
      try {
        if (navigator.canShare?.({ files: [file] })) return await navigator.share({ files: [file] });
      } catch {
        return;
      }
      const a = h("a", { href: viewer.url, download: "athens40.jpg" });
      document.body.append(a);
      a.click();
      a.remove();
    },
  }, icon("share"), "שמירה או שיתוף");
  return h("figure", { class: "viewer" }, h("img", { src: viewer.url, alt: viewer.caption || "תמונה" }), viewer.caption ? h("figcaption", { dir: "auto" }, viewer.caption) : null, viewer.blob ? save : null);
}

async function shrink(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  let scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  for (let round = 0; round < 4; round++) {
    const w = Math.round(bmp.width * scale);
    const hgt = Math.round(bmp.height * scale);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = hgt;
    canvas.getContext("2d").drawImage(bmp, 0, 0, w, hgt);
    for (const q of [0.82, 0.7, 0.58, 0.46]) {
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", q));
      if (blob && blob.size <= MAX_BYTES) return { blob, w, h: hgt };
    }
    scale *= 0.75;
  }
  throw new Error("big");
}

/* ---------- הודעה אחת ---------- */

function msgEl(m, find) {
  const mine = m.n === G.myName();
  const bubble = h("div", { class: "bubble" });
  bubble.append(h("p", { class: "msg-n", dir: "auto" }, mine ? "אני" : m.n));
  if (m.reply) {
    const target = find(m.reply);
    bubble.append(
      h(
        "ui-button",
        {},
        h(
          "button",
          { class: "rq", type: "button", onclick: () => document.querySelector(`[data-id="${CSS.escape(m.reply)}"]`)?.scrollIntoView({ block: "center" }) },
          h("b", { dir: "auto" }, target ? (target.n === G.myName() ? "אני" : target.n) : "הודעה"),
          h("span", { dir: "auto" }, target ? snippet(target) : "ההודעה נמחקה")
        )
      )
    );
  }
  if (m.kind === "voice") bubble.append(player(m));
  if (m.kind === "photo") bubble.append(photoEl(m));
  if (m.text) bubble.append(h("p", { class: "msg-t", dir: /[א-ת]/.test(m.text) ? "rtl" : "auto" }, linkify(m.text)));
  if (m.p && byId.get(m.p)) {
    const p = byId.get(m.p);
    bubble.append(
      h("a", { class: "pcard", href: placeHref(p.id) }, h("span", { class: "nm", dir: "auto" }, p.name), h("span", { class: "mt" }, [topicBy[p.category]?.name, p.neighborhood].filter(Boolean).join(" · ")), whoLine(p.id))
    );
  }
  const status = h("span", { class: "msg-s" });
  const foot = h("div", { class: "msg-f" }, h("span", {}, hm(m.at)), mine ? status : null, ub({ class: "lk", onclick: () => reply(m) }, icon("reply"), "מענה"));
  if (mine) foot.append(ub({ class: "lk lk-retry", hidden: true, onclick: () => retry(m) }, icon("send"), "לנסות שוב"));
  if (mine) foot.append(ub({ class: "lk", onclick: () => deleteWithUndo(m) }, icon("trash"), "מחיקה"));
  bubble.append(foot);
  const li = h("li", { class: `msg ${mine ? "msg--mine" : "msg--other"}`, "data-id": m.id }, bubble);
  paintStatus(li, m);
  return li;
}

function paintStatus(li, m) {
  const s = li.querySelector(".msg-s");
  if (!s) return;
  const failed = G.failedIds().includes(m.id);
  const retryBtn = li.querySelector(".lk-retry");
  if (retryBtn) retryBtn.closest("ui-button").hidden = !failed;
  if (failed) return s.replaceChildren(icon("info", "inl"), "לא נשלחה");
  s.replaceChildren(icon(m.pending ? "clock" : "check", "inl"), m.pending ? "תישלח כשתהיה רשת" : "נשלח");
}

function deleteWithUndo(m) {
  hiding.add(m.id);
  live?.sync();
  undoStrip("ההודעה נמחקה", () => {
    hiding.delete(m.id);
    live?.sync();
  });
  clearTimeout(deleteTimers.get(m.id));
  deleteTimers.set(m.id, setTimeout(() => hiding.has(m.id) && (G.deleteMessage(m.id), hiding.delete(m.id), deleteTimers.delete(m.id)), 5300));
}

async function retry(m) {
  const blob = localBlobs.get(m.id) || (m.kind !== "text" ? await G.getMedia(m.id).catch(() => null) : null);
  G.deleteMessage(m.id);
  const fresh = { ...m, id: crypto.randomUUID() };
  if (blob) localBlobs.set(fresh.id, blob);
  G.sendMessage(fresh, blob);
}

function reply(m) {
  draft.reply = m.id;
  live?.paintChips();
  live?.text.focus();
}

/* ---------- המסך ---------- */

export function chatView(filterId) {
  const bar = appBar({ title: "הודעות", glyph: "chat" });
  if (!G.enabled) return { bar, main: [h("div", { class: "empty chat-empty" }, h("h2", {}, "הודעות עוד לא פעילות"), h("p", {}, "כשהאפליקציה תתחבר לקבוצה אפשר יהיה להשאיר כאן הודעות, הקלטות ותמונות."))] };
  if (!G.joined()) {
    return { bar, main: [h("div", { class: "empty chat-empty" }, h("h2", {}, "קבוצת הטיול"), h("p", {}, "הודעות, הקלטות ותמונות של כולנו, ואפשר לצרף מקומות מהאפליקציה ולדון בהם. כדי להיכנס צריך קוד קבוצה."), ub({ class: "btn pri", onclick: () => requestJoin() }, "כניסה לקבוצה"))] };
  }
  if (filterId && !byId.has(filterId)) filterId = "";
  if (filterId) draft.place = filterId;

  const msgs = h("ol", { class: "msgs", role: "log", "aria-label": "הודעות הקבוצה" });
  const scroller = h("div", { class: "msgs-wrap" }, msgs);
  const fresh = ub({ class: "fresh", onclick: () => toBottom() });
  fresh.hidden = true;
  let lastIds = "";
  let lastDay = "";
  let newCount = 0;
  const near = () => scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 90;
  const toBottom = () => {
    scroller.scrollTop = scroller.scrollHeight;
    newCount = 0;
    fresh.hidden = true;
  };
  const readAt = G.lastRead();
  let markerShown = false;
  const visible = () => (filterId ? G.messages().filter((m) => m.p === filterId) : G.messages()).filter((m) => !hiding.has(m.id));
  const find = (id) => G.messages().find((m) => m.id === id);

  function append(m) {
    if (!markerShown && (m.at || 0) > readAt && m.n !== G.myName() && !m.pending) {
      markerShown = true;
      msgs.append(h("li", { class: "dsep dsep--new", role: "separator" }, h("span", {}, "חדש")));
    }
    if (dayKey(m.at) !== lastDay) {
      lastDay = dayKey(m.at);
      msgs.append(h("li", { class: "dsep", role: "separator" }, h("span", {}, dayLabel(m.at))));
    }
    msgs.append(msgEl(m, find));
  }

  function sync(first = false) {
    const list = visible();
    const ids = list.map((m) => `${m.id},`).join("");
    const stick = first || near();
    const mineLast = list.at(-1)?.n === G.myName();
    if (ids === lastIds) {
      list.forEach((m) => paintStatus(msgs.querySelector(`[data-id="${CSS.escape(m.id)}"]`) || document.createElement("li"), m));
    } else if (lastIds && ids.startsWith(lastIds)) {
      const added = list.slice(lastIds.split(",").length - 1);
      added.forEach(append);
      if (!stick && !mineLast) {
        newCount += added.filter((m) => m.n !== G.myName()).length;
        if (newCount) {
          fresh.firstChild.replaceChildren(icon("down", "inl"), `${newCount} הודעות חדשות`);
          fresh.hidden = false;
        }
      }
    } else {
      const fromBottom = scroller.scrollHeight - scroller.scrollTop;
      msgs.replaceChildren();
      lastDay = "";
      list.forEach(append);
      if (!stick) scroller.scrollTop = scroller.scrollHeight - fromBottom;
    }
    lastIds = ids;
    list.forEach((m) => {
      const li = msgs.querySelector(`[data-id="${CSS.escape(m.id)}"]`);
      if (li) paintStatus(li, m);
    });
    quota.hidden = !G.quotaHit();
    if (stick || (mineLast && ids !== "")) toBottom();
    empty.hidden = list.length > 0;
    if (document.visibilityState === "visible") G.markRead();
  }

  const quota = h("p", { class: "note chat-quota", hidden: true }, icon("clock", "inl"), "הסנכרון נח עד הבוקר. ההודעות נשמרות בטלפון ויישלחו כשיחזור.");
  const olderBtn = ub({ class: "btn older", hidden: true, onclick: async () => {
    olderBtn.firstChild.disabled = true;
    const more = await G.loadOlder().catch(() => false);
    olderBtn.firstChild.disabled = false;
    olderBtn.hidden = !more;
  } }, "הודעות קודמות");
  olderBtn.hidden = G.messages().length < 100;
  scroller.prepend(quota, olderBtn);
  const empty = h("p", { class: "muted chat-hint" }, filterId ? "עוד לא דיברו על המקום הזה. כתבו הודעה, והמקום יצורף אליה." : "עוד אין הודעות. אפשר להקליט, לצלם, או לשלוח מקום שרוצים לדבר עליו.");
  scroller.append(empty);

  const tools = buildTools(filterId);
  const composer = buildComposer(filterId, () => toBottom());
  const pane = h("div", { class: "chat-pane" }, h("div", { class: "chat-in" }, tools, scroller, fresh, composer.el));

  live = { text: composer.text, paintChips: composer.paintChips, sync, pane };
  const onChange = () => {
    if (!pane.isConnected) return (live = null), document.removeEventListener("chat-change", onChange);
    sync();
    document.querySelector("#savedBadge");
  };
  document.addEventListener("chat-change", onChange);
  watchViewport();
  pane.addEventListener("focusin", (e) => e.target.matches?.("input, textarea") && document.body.classList.add("kb"));
  pane.addEventListener("focusout", () => setTimeout(() => !pane.contains(document.activeElement) && document.body.classList.remove("kb"), 150));
  queueMicrotask(() => sync(true));
  return { bar, main: [pane] };
}

let viewportWatched = false;
function watchViewport() {
  const vv = window.visualViewport;
  if (!vv || viewportWatched) return;
  viewportWatched = true;
  const fit = () => {
    const root = document.documentElement.style;
    root.setProperty("--vvh", `${vv.height}px`);
    root.setProperty("--vvtop", `${vv.offsetTop}px`);
  };
  vv.addEventListener("resize", fit);
  vv.addEventListener("scroll", fit);
  fit();
}

function buildTools(filterId) {
  const wrap = h("div", { class: "chat-tools" });
  if (filterId) {
    wrap.append(ub({ class: "chip", onclick: () => go("chat") }, icon("pinplace"), h("span", { dir: "auto" }, `על: ${byId.get(filterId).name}`), icon("close")));
  } else {
    const panel = h("div", { class: "picker-wrap", hidden: true });
    const open = ub({ class: "chip", "aria-expanded": "false" }, icon("pinplace"), "סינון לפי מקום");
    open.firstChild.onclick = () => {
      panel.hidden = !panel.hidden;
      open.firstChild.setAttribute("aria-expanded", String(!panel.hidden));
      if (!panel.hidden) panel.replaceChildren(placePicker((p) => go(`chat/${p.id}`)));
    };
    wrap.append(open, panel);
  }
  return wrap;
}

/* ---------- בורר מקום ---------- */

function placePicker(onPick) {
  const input = h("input", { type: "search", class: "picker-in", placeholder: "חיפוש מקום", "aria-label": "חיפוש מקום", autocomplete: "off" });
  const list = h("ul", { class: "picker" });
  const draw = () => {
    const q = input.value.trim();
    const found = q ? search(q).slice(0, 8) : places.filter((p) => isFeatured(p) && p.category !== "event").slice(0, 8);
    list.replaceChildren(
      ...(found.length
        ? found.map((p) => h("li", {}, ub({ class: "pick", onclick: () => onPick(p) }, h("span", { class: "nm", dir: "auto" }, p.name), h("span", { class: "mt" }, topicBy[p.category]?.name))))
        : [h("li", { class: "muted" }, "לא נמצא מקום כזה")])
    );
  };
  input.addEventListener("input", draw);
  draw();
  return h("div", { class: "picker-box" }, input, list);
}

/* ---------- כתיבה, הקלטה, תמונה ---------- */

function buildComposer(filterId, toBottom) {
  const chips = h("div", { class: "chips-row" });
  const panel = h("div", { class: "panel", hidden: true });
  const recBox = h("div", { class: "recbox", hidden: true });
  const text = h("textarea", { class: "ta", rows: "1", maxlength: "2000", placeholder: "הודעה, קישור או מקום", "aria-label": "כתיבת הודעה", enterkeyhint: "enter" });
  text.value = draft.text;
  const grow = () => {
    text.style.height = "auto";
    text.style.height = `${Math.min(text.scrollHeight, 120)}px`;
  };
  text.addEventListener("input", () => {
    draft.text = text.value;
    grow();
  });

  const camera = h("input", { type: "file", accept: "image/*", capture: "environment", hidden: true });
  const gallery = h("input", { type: "file", accept: "image/*", multiple: true, hidden: true });
  const onFile = async (input) => {
    const files = [...(input.files || [])];
    input.value = "";
    if (!files.length) return;
    panel.hidden = true;
    try {
      if (files.length === 1) {
        const { blob, w, h: hh } = await shrink(files[0]);
        draft.photo = { blob, w, h: hh, url: URL.createObjectURL(blob) };
        paintChips();
        return;
      }
      for (const [i, file] of files.entries()) {
        const { blob, w, h: hh } = await shrink(file);
        send("photo", { w, h: hh }, blob, i === 0);
      }
    } catch {
      toast("לא הצלחנו לקרוא את התמונה. נסו לצלם מחדש.");
    }
  };
  camera.onchange = () => onFile(camera);
  gallery.onchange = () => onFile(gallery);

  function paintChips() {
    const nodes = [];
    if (draft.reply) {
      const t = G.messages().find((m) => m.id === draft.reply);
      nodes.push(chip(icon("reply"), `משיב ל${t ? (t.n === G.myName() ? "עצמי" : t.n) : "הודעה"}: ${t ? snippet(t) : ""}`, () => ((draft.reply = ""), paintChips())));
    }
    if (draft.place && byId.get(draft.place)) nodes.push(chip(icon("pinplace"), byId.get(draft.place).name, filterId ? null : () => ((draft.place = ""), paintChips())));
    if (draft.photo) nodes.push(h("div", { class: "photo-chip" }, h("img", { src: draft.photo.url, alt: "התמונה שנבחרה" }), h("span", {}, "תמונה. אפשר לכתוב כיתוב."), ub({ class: "x", "aria-label": "הסרת התמונה", onclick: () => ((draft.photo = null), paintChips()) }, icon("close"))));
    chips.replaceChildren(...nodes);
    chips.hidden = !nodes.length;
  }
  const chip = (ic, label, remove) => h("div", { class: "ref" }, ic, h("span", { dir: "auto" }, label), remove ? ub({ class: "x", "aria-label": "הסרה", onclick: remove }, icon("close")) : null);

  function send(kind, extra = {}, blob = null, withText = true) {
    const body = withText ? text.value.trim() : "";
    if (kind === "text" && !body && !draft.place) return;
    const m = { id: crypto.randomUUID(), n: G.myName(), kind, text: kind === "voice" ? "" : body, p: draft.place || "", reply: draft.reply || "", ...extra };
    if (blob) localBlobs.set(m.id, blob);
    G.sendMessage(m, blob);
    if (withText) draft.text = "";
    draft.reply = "";
    draft.photo = null;
    if (!filterId) draft.place = "";
    if (withText) text.value = "";
    grow();
    paintChips();
    toBottom();
  }
  const sendText = () => (draft.photo ? send("photo", { w: draft.photo.w, h: draft.photo.h }, draft.photo.blob) : send("text"));

  const plus = ub({ class: "round", "aria-label": "צירוף", "aria-expanded": "false" }, icon("plus"));
  const mic = ub({ class: "round", "aria-label": "הקלטה קולית" }, icon("mic"));
  const sendBtn = ub({ class: "round round--pri", "aria-label": "שליחה", onclick: sendText }, icon("send"));
  plus.firstChild.onclick = () => {
    const open = panel.hidden;
    panel.hidden = !open;
    plus.firstChild.setAttribute("aria-expanded", String(open));
    if (open) {
      panel.replaceChildren(
        h(
          "div",
          { class: "attach" },
          ub({ class: "attach-b", onclick: () => panel.replaceChildren(placePicker((p) => ((draft.place = p.id), (panel.hidden = true), paintChips()))) }, icon("pinplace"), "מקום"),
          ub({ class: "attach-b", onclick: () => camera.click() }, icon("camera"), "מצלמה"),
          ub({ class: "attach-b", onclick: () => gallery.click() }, icon("image"), "גלריה")
        )
      );
    }
  };
  mic.firstChild.onclick = () => startRecording();
  const row = h("div", { class: "crow" }, plus, text, mic, sendBtn);

  /* הקלטה: לוחצים להתחלה ולוחצים לעצירה */
  let stream = null;
  let rec = null;
  let chunks = [];
  let timer = 0;
  let began = 0;
  const mime = () => {
    const order = store.get("athens40-prefer-webm") ? ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"] : ["audio/mp4", "audio/webm;codecs=opus", "audio/webm"];
    return order.find((t) => window.MediaRecorder?.isTypeSupported?.(t)) || "";
  };
  const stopTracks = () => stream?.getTracks().forEach((t) => t.stop());
  const idle = () => {
    clearInterval(timer);
    stopTracks();
    recBox.hidden = true;
    row.hidden = false;
  };

  async function startRecording() {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return recMessage("ההקלטה לא נתמכת בדפדפן הזה.");
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      return recMessage("אין גישה למיקרופון. מאשרים בהגדרות, או מכתיבים עם המיקרופון של המקלדת.");
    }
    chunks = [];
    try {
      const type = mime();
      rec = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 28000 });
    } catch {
      try {
        rec = new MediaRecorder(stream);
      } catch {
        stopTracks();
        return recMessage("ההקלטה לא עובדת בטלפון הזה. אפשר להכתיב עם המיקרופון של המקלדת.");
      }
    }
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const cancelled = { v: false };
    rec.onstop = () => {
      clearInterval(timer);
      stopTracks();
      if (cancelled.v) return idle();
      const blob = new Blob(chunks, { type: rec.mimeType || chunks[0]?.type || mime() || "audio/mp4" });
      checkAndReview(blob, Math.min(MAX_REC, Math.max(1, (Date.now() - began) / 1000)));
    };
    began = Date.now();
    try {
      rec.start(500);
    } catch {
      stopTracks();
      return recMessage("ההקלטה לא התחילה. אפשר לנסות שוב.");
    }
    const abort = () => rec?.state === "recording" && ((cancelled.v = true), rec.stop());
    addEventListener("hashchange", abort, { once: true });
    addEventListener("pagehide", abort, { once: true });
    row.hidden = true;
    recBox.hidden = false;
    const clockEl = h("span", { class: "rec-t", role: "timer" }, "0:00");
    recBox.replaceChildren(
      ub({ class: "btn", onclick: () => ((cancelled.v = true), rec.stop()) }, "ביטול"),
      h("span", { class: "rec-live" }, h("i", { class: "rec-dot", "aria-hidden": "true" }), "מקליט ", clockEl),
      ub({ class: "btn pri big", onclick: () => rec.stop() }, icon("stop"), "עצירה")
    );
    timer = setInterval(() => {
      const s = Math.round((Date.now() - began) / 1000);
      clockEl.textContent = clock(s);
      if (s >= MAX_REC) rec.stop();
    }, 250);
  }

  function recMessage(msg, again = false) {
    row.hidden = true;
    recBox.hidden = false;
    recBox.replaceChildren(...[h("p", { role: "alert" }, msg), again ? ub({ class: "btn pri", onclick: startRecording }, icon("mic"), "להקליט שוב") : null, ub({ class: "btn", onclick: idle }, "סגירה")].filter(Boolean));
  }

  // קטיעה שקטה (באג ב-iOS 26): משווים את האורך המפוענח לשעון
  async function checkAndReview(blob, wall) {
    const decoded = await decodedDuration(blob);
    if (wall >= 3 && decoded > 0 && Math.abs(decoded - wall) / wall > 0.15) {
      if (rec?.mimeType?.includes("mp4") && window.MediaRecorder?.isTypeSupported?.("audio/webm;codecs=opus")) store.set("athens40-prefer-webm", 1);
      return recMessage("ההקלטה נקטעה. להקליט שוב?", true);
    }
    review(blob, Math.max(1, Math.round(wall)));
  }

  function review(blob, dur) {
    if (blob.size > MAX_BYTES) return recMessage("ההקלטה ארוכה מדי. אפשר להקליט בקצרה יותר.");
    const id = `draft-${Date.now()}`;
    localBlobs.set(id, blob);
    const asVoice = () => {
      send("voice", { dur }, blob);
      idle();
    };
    recBox.replaceChildren(
      player({ id, dur }),
      h("div", { class: "choice" }, ub({ class: "btn big pri", onclick: asVoice }, icon("mic"), "לשלוח כהקלטה"), ub({ class: "btn big", onclick: idle }, icon("trash"), "מחיקה"))
    );
  }

  paintChips();
  grow();
  const el = h("div", { class: "composer" }, chips, panel, recBox, row, camera, gallery);
  return { el, text, paintChips };
}

async function decodedDuration(blob) {
  return new Promise((resolve) => {
    const a = new Audio(URL.createObjectURL(blob));
    a.preload = "metadata";
    const done = (v) => resolve(Number.isFinite(v) ? v : 0);
    a.onloadedmetadata = () => {
      if (a.duration !== Infinity) return done(a.duration);
      a.currentTime = 1e9;
      a.ontimeupdate = () => {
        a.ontimeupdate = null;
        done(a.duration);
      };
    };
    a.onerror = () => done(0);
    setTimeout(() => done(0), 4000);
  });
}
