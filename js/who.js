// מי סימן מה: שורת "סימנו", בחירת "לכולם" / "רק לי", מתי, הצטרפות לקבוצה.
import { h, ub, $, toast, store, copyText } from "./util.js";
import { isDark, setTheme } from "./views.js";
import { nikolaLine, getMode, setMode, MODES, pendingCall, clearCall, markBooked } from "./nikola.js";
import { icon } from "./icons.js";
import * as G from "./group.js";
import { topicBy, byId, DAYS, SLOTS, dayName, slotName, whenLabel } from "./model.js";
import { placeHref, closePlace, openReplace } from "./nav.js";

/* ---------- שורת "סימנו" ---------- */

const nameList = (id) => {
  const names = G.savesOf(id)
    .sort((a, b) => (a.at || 0) - (b.at || 0))
    .map((s) => (s.n === G.myName() ? "אני" : s.n));
  return [...names.filter((n) => n === "אני"), ...names.filter((n) => n !== "אני")];
};

function paintWho(el) {
  const id = el.dataset.who;
  const names = nameList(id);
  const nodes = [];
  if (names.length) {
    const shown = names.slice(0, 4).join(", ") + (names.length > 4 ? ` ועוד ${names.length - 4}` : "");
    nodes.push(h("span", { class: "who-part" }, icon("heart", "who-ico"), `סימנו: ${shown}`));
  }
  if (G.mineOf(id)?.mode === "private") nodes.push(h("span", { class: "who-part" }, icon("lock", "who-ico"), "רק לי"));
  el.hidden = !nodes.length;
  el.replaceChildren(...nodes);
}

export function whoLine(id) {
  const el = h("span", { class: "who", "data-who": id });
  paintWho(el);
  return el;
}

document.addEventListener("saved-change", () => {
  document.querySelectorAll(".who[data-who]").forEach(paintWho);
  document.querySelectorAll("[data-save]").forEach((b) => b.setAttribute("aria-pressed", G.isSaved(b.dataset.save)));
});

/* ---------- שורה קצרה מעל הניווט ---------- */

let stripTimer = 0;
export function hideStrip() {
  $("#strip").hidden = true;
  clearTimeout(stripTimer);
}

function showStrip(nodes, ms) {
  const box = $("#strip");
  box.replaceChildren(...nodes, ub({ class: "strip-x", "aria-label": "סגירה", onclick: hideStrip }, icon("close")));
  box.hidden = false;
  const arm = () => {
    clearTimeout(stripTimer);
    stripTimer = setTimeout(hideStrip, ms);
  };
  box.onpointerdown = box.onfocusin = arm;
  arm();
}

/* ---------- מתי ---------- */

export function whenControls(id, { booking = false } = {}) {
  const now = G.mineOf(id) || { d: 0, s: "" };
  let day = now.d;
  const days = h("ui-toggle-group", { class: "tg tg-when", "aria-label": "יום", deselectable: "false", "default-value": String(day) });
  for (const [value, label] of [[0, "לא משנה"], ...DAYS.map(([d, n]) => [d, `${n} ${d}`])]) {
    days.append(h("ui-toggle", { value: String(value) }, h("button", { type: "button" }, label)));
  }
  const times = h("ui-toggle-group", { class: "tg tg-when", "aria-label": "חלק ביום", "default-value": now.s });
  for (const [value, label] of SLOTS) times.append(h("ui-toggle", { value }, h("button", { type: "button" }, label)));
  times.addEventListener("valuechange", (e) => G.setWhen(id, { s: e.detail.value[0] || "" }));

  const box = h("div", { class: "when" }, h("div", { class: "scroller" }, days), h("div", { class: "scroller" }, times));
  if (booking) {
    const clock = h("input", { type: "time", class: "time-in", "aria-label": "שעה מדויקת", value: now.t || "" });
    clock.addEventListener("change", () => G.setWhen(id, { t: clock.value }));
    const booked = h("ui-toggle", { class: "booked", ...(now.b ? { "default-pressed": true } : {}) }, h("button", { type: "button" }, icon("check"), "הוזמן שולחן"));
    booked.addEventListener("pressedchange", (e) => G.setWhen(id, { b: Boolean(e.detail.value) }));
    const row = h("div", { class: "booking" }, booked, h("label", { class: "time-l" }, "שעה ", clock));
    row.hidden = day === 0;
    box.append(row);
    days.addEventListener("valuechange", (e) => {
      day = Number(e.detail.value[0] ?? 0);
      row.hidden = day === 0;
      G.setWhen(id, { d: day });
    });
  } else {
    days.addEventListener("valuechange", (e) => G.setWhen(id, { d: Number(e.detail.value[0] ?? 0) }));
  }
  return box;
}

function showWhen(id) {
  const p = byId.get(id);
  const priv = G.mineOf(id)?.mode === "private";
  showStrip(
    [
      h("b", {}, priv ? icon("lock", "inl") : null, priv ? "נשמר רק לי. " : "נשמר, וכולם רואים. ", "מתי? ", h("span", { class: "muted", dir: "auto" }, p?.name || "")),
      whenControls(id),
    ],
    14000
  );
}

/* ---------- הלב ---------- */

function shareWithAll(id) {
  const go_ = () => {
    G.saveShared(id);
    showWhen(id);
  };
  G.joined() ? go_() : requestJoin(go_);
}

function keepPrivate(id) {
  G.savePrivate(id);
  showWhen(id);
}

export function undoStrip(text, onUndo) {
  showStrip(
    [
      h("b", {}, text),
      h("div", { class: "strip-btns" }, ub({ class: "btn big", onclick: () => (hideStrip(), onUndo()) }, icon("reply"), "ביטול")),
    ],
    5000
  );
}

export function removeWithUndo(id) {
  const was = G.unsave(id);
  undoStrip("הוסר מהתוכנית", () => G.restore(id, was));
}

export function pressHeart(id, { inSheet = false } = {}) {
  if (G.isSaved(id)) return removeWithUndo(id);
  if (inSheet) return;
  if (!G.enabled) return keepPrivate(id);
  const p = byId.get(id);
  showStrip(
    [
      h("b", {}, "לשמור את ", h("span", { dir: "auto" }, p?.name || ""), "?"),
      choiceButtons(() => shareWithAll(id), () => keepPrivate(id)),
    ],
    20000
  );
}

export function choiceButtons(onAll, onMe) {
  const remember = (key, run) => () => {
    store.set("athens40-lastchoice", key);
    run();
  };
  const all = ub({ class: "btn big", onclick: remember("all", onAll) }, icon("share"), h("span", {}, h("b", {}, "לכולם"), h("small", {}, "כולם יראו שבא לי")));
  const me = ub({ class: "btn big", onclick: remember("me", onMe) }, icon("lock"), h("span", {}, h("b", {}, "רק לי"), h("small", {}, "נשאר רק בטלפון הזה")));
  const first = store.get("athens40-lastchoice") === "me" ? [me, all] : [all, me];
  first[0].firstChild.classList.add("pri");
  return h("div", { class: "choice" }, ...first);
}

/* ---------- בכרטיס המקום ---------- */

export function mySaveSection(id) {
  const box = h("section", { class: "mine", "aria-label": "השמירה שלי" });
  const paint = () => {
    const mine = G.mineOf(id);
    box.dataset.state = mine ? mine.mode : "none";
    if (!mine) {
      box.replaceChildren(
        h("h3", {}, "לשמור?"),
        G.enabled
          ? choiceButtons(
              () => (G.joined() ? (G.saveShared(id), toast("נשמר לכולם")) : requestJoin(() => G.saveShared(id))),
              () => (G.savePrivate(id), toast("נשמר רק לך"))
            )
          : ub({ class: "btn big", onclick: () => G.savePrivate(id) }, icon("lock"), "לשמור (רק בטלפון הזה)")
      );
      return;
    }
    const kids = [h("h3", {}, mine.mode === "private" ? icon("lock", "inl") : icon("heart", "inl"), mine.mode === "private" ? "שמור רק לי" : "שמור לכולם")];
    if (G.enabled) {
      const mode = h("ui-toggle-group", { class: "tg tg-mode", "aria-label": "למי השמירה", deselectable: "false", "default-value": mine.mode });
      mode.append(
        h("ui-toggle", { value: "shared" }, h("button", { type: "button" }, "לכולם")),
        h("ui-toggle", { value: "private" }, h("button", { type: "button" }, icon("lock"), "רק לי"))
      );
      mode.addEventListener("valuechange", (e) => {
        const next = e.detail.value[0];
        if (!next || next === G.mineOf(id)?.mode) return;
        if (next === "shared" && !G.joined()) {
          mode.value = ["private"];
          requestJoin(() => G.moveTo(id, "shared"));
          return;
        }
        G.moveTo(id, next);
      });
      kids.push(mode);
    }
    kids.push(h("p", { class: "muted" }, "מתי אני רוצה להיות שם?"), whenControls(id, { booking: true }), ub({ class: "linklike", onclick: () => removeWithUndo(id) }, "להסיר מהשמורים"));
    box.replaceChildren(...kids);
  };
  paint();
  box.refresh = () => {
    const mode = G.mineOf(id)?.mode || "none";
    if (mode !== box.dataset.state) paint();
  };
  return box;
}

export function peopleSection(id) {
  const saves = G.savesOf(id);
  const box = h("section", { class: "people", "aria-label": "מי רוצה להיות שם" });
  if (!G.enabled) return box;
  const groups = new Map();
  for (const s of saves) {
    const key = `${s.d}|${s.s}`;
    if (!groups.has(key)) groups.set(key, { d: s.d, s: s.s, t: "", b: false, names: [] });
    const g = groups.get(key);
    g.t ||= s.t;
    g.b ||= s.b;
    g.names.push(s.n);
  }
  const ordered = [...groups.values()].sort((a, b) => (a.d || 99) - (b.d || 99) || SLOTS.findIndex(([k]) => k === a.s) - SLOTS.findIndex(([k]) => k === b.s));
  box.append(h("h3", {}, "מי רוצה להיות שם"));
  if (!ordered.length) box.append(h("p", { class: "muted" }, "עוד אף אחד לא סימן. שמירה ל«כולם» מסמנת את המקום לכל הקבוצה."));
  for (const g of ordered) {
    const mineHere = g.names.includes(G.myName());
    const names = [...g.names.filter((n) => n === G.myName()).map(() => "אני"), ...g.names.filter((n) => n !== G.myName())].join(", ");
    box.append(
      h(
        "div",
        { class: "slot" },
        h("p", {}, h("b", { dir: "auto" }, names), h("span", { class: "muted" }, ` · ${whenLabel(g.d, g.s)}${g.t ? ` · ${g.t}` : ""}${g.b ? " · הוזמן" : ""}`)),
        mineHere
          ? null
          : h(
              "button",
              {
                class: "btn",
                type: "button",
                onclick: () => {
                  const join_ = () => {
                    G.saveShared(id, { d: g.d, s: g.s });
                    toast("הצטרפת");
                  };
                  G.joined() ? join_() : requestJoin(join_);
                },
              },
              "גם אני"
            )
      )
    );
  }
  if (G.pendingCount()) box.append(h("p", { class: "muted quiet" }, icon("clock", "inl"), "יסונכרן כשיהיה אינטרנט"));
  return box;
}

/* ---------- הצטרפות לקבוצה ---------- */

let afterJoin = null;

export function requestJoin(then, { replace = false } = {}) {
  afterJoin = then || null;
  if (replace) openReplace(placeHref("~join"));
  else location.hash = placeHref("~join");
}

const ERRORS = {
  name: "שם פרטי: אותיות בלבד, עד 20 תווים.",
  code: "לא זיהינו קוד בקישור הזה. אפשר להדביק שוב.",
  offline: "אין אינטרנט כרגע. הקוד נשמר, והכניסה תושלם כשהרשת תחזור.",
};

export function joinBody() {
  const wrap = h("div", { class: "join" });
  const nik = nikolaLine("join");
  const message = h("p", { class: "join-err", role: "alert" });
  const say = (key) => (message.textContent = ERRORS[key] || "משהו השתבש. אפשר לנסות שוב.");

  async function enter(text) {
    message.textContent = "";
    try {
      await G.connectGroup(text);
      nameStep();
    } catch (error) {
      if (error.message === "offline") {
        say("offline");
        nameStep();
      } else say("code");
    }
  }

  const pasteStep = () => {
    const input = h("input", { id: "jcode", type: "text", autocomplete: "off", autocapitalize: "none", spellcheck: "false", dir: "ltr", "aria-label": "הקישור או הקוד" });
    const paste = ub({
      class: "btn pri big",
      onclick: async () => {
        try {
          enter(await navigator.clipboard.readText());
        } catch {
          input.focus();
          message.textContent = "לא הצלחנו לקרוא את הלוח. מדביקים את הקישור בשדה למטה.";
        }
      },
    }, icon("copy"), "הדבקת הקישור מהוואטסאפ");
    wrap.replaceChildren(
      ...[
        h("p", {}, G.isBadCode() ? "הקישור הזה כבר לא פעיל. בקשו ממוטי קישור חדש." : "מעתיקים את הקישור מהקבוצה בוואטסאפ, וכאן לוחצים על ההדבקה."),
        paste,
        h("form", { class: "join-form", onsubmit: (e) => (e.preventDefault(), enter(input.value)) }, h("label", { for: "jcode" }, "או מדביקים כאן"), input, ub({ class: "btn big", type: "submit" }, "המשך")),
        message,
      ]
    );
  };

  const nameStep = () => {
    const finish = async (name) => {
      message.textContent = "";
      try {
        await G.joinAs(name);
      } catch (error) {
        return say(error.message);
      }
      closePlace();
      toast(`ברוכים הבאים, ${G.myName()}`);
      const run = afterJoin;
      afterJoin = null;
      run?.();
      if (!G.hasProfile() && !store.get("athens40-profile-skip")) setTimeout(openMe, 500);
    };
    const people = G.people();
    const list = people.length
      ? h("ul", { class: "persons" }, ...people.map((n) => h("li", {}, ub({ class: "person", onclick: () => finish(n) }, h("span", { dir: "auto" }, n), n === G.myName() ? icon("check") : null))))
      : null;
    const input = h("input", { id: "jname", type: "text", autocomplete: "given-name", maxlength: "20", "aria-label": "שם פרטי" });
    wrap.replaceChildren(
      ...[
        h("p", {}, people.length ? "מי את/ה? אם השם ברשימה, לוחצים עליו." : "אתם הראשונים כאן. כותבים שם פרטי."),
        list,
        h("form", { class: "join-form", onsubmit: (e) => (e.preventDefault(), G.people().includes(G.validName(input.value)) ? (message.textContent = "השם הזה כבר ברשימה. אם זה את/ה, לוחצים עליו למעלה. אם לא, מוסיפים אות (למשל «דני מ.»).") : finish(input.value)) }, h("label", { for: "jname" }, people.length ? "שם אחר" : "השם הפרטי שלי"), input, ub({ class: "btn pri big", type: "submit" }, "הצטרפות")),
        message,
        h("p", { class: "muted" }, "כל מי שקיבל את הקישור רואה את השמות, ההודעות והתמונות. לא מעבירים אותו הלאה."),
        ub({ class: "linklike", onclick: () => (afterJoin = null, closePlace()) }, "אחר כך"),
      ].filter(Boolean)
    );
  };

  let peopleKey = "";
  const showName = () => {
    peopleKey = G.people().join("|");
    nameStep();
  };
  const onSaved = () => {
    if (!wrap.isConnected) return document.removeEventListener("saved-change", onSaved);
    if (wrap.querySelector("#jname") && G.people().join("|") !== peopleKey && document.activeElement?.id !== "jname") showName();
  };
  const onGroup = () => {
    if (!wrap.isConnected) return document.removeEventListener("group-change", onGroup);
    if (G.isBadCode()) pasteStep();
  };
  document.addEventListener("saved-change", onSaved);
  document.addEventListener("group-change", onGroup);
  G.hasCode() && !G.isBadCode() ? showName() : pasteStep();
  if (nik) wrap.prepend(nik);
  return wrap;
}

/* ---------- מסך "הקבוצה" ---------- */

export function openGroup() {
  location.hash = placeHref("~group");
}

export function groupBody() {
  const link = G.getCode() ? `${location.origin}${location.pathname}?g=${G.getCode()}` : "";
  const state = !G.isOnline() ? "בלי רשת" : G.quotaHit() ? "הסנכרון נח עד הבוקר" : G.pendingCount() ? `ממתין לרשת (${G.pendingCount()})` : "מסונכרן";
  const dark = h("ui-toggle", { ...(isDark() ? { "default-pressed": true } : {}) }, h("button", { type: "button" }, icon("moon"), "מצב כהה"));
  dark.addEventListener("pressedchange", (e) => setTheme(e.detail.value ? "dark" : "light"));
  const nikolaMode = h("ui-toggle-group", { class: "tg tg-wrap", "aria-label": "ניקו מדבר", deselectable: "false", "default-value": getMode() });
  for (const [value, label] of MODES) nikolaMode.append(h("ui-toggle", { value }, h("button", { type: "button" }, label)));
  nikolaMode.addEventListener("valuechange", (e) => e.detail.value[0] && setMode(e.detail.value[0]));
  return h(
    "div",
    { class: "group" },
    h("h3", {}, "מי בטיול"),
    G.people().length ? h("ul", { class: "people-list" }, ...G.people().map((n) => h("li", { class: "pp" }, h("b", { dir: "auto" }, n, n === G.myName() ? " (אני)" : ""), G.profileOf(n) ? h("span", { class: "muted pp-t", dir: "auto" }, G.profileOf(n)) : null))) : h("p", { class: "muted" }, "עוד אין שמות."),
    G.joined() ? ub({ class: "btn", onclick: openMe }, icon("me"), G.hasProfile() ? "הכרטיס שלי: להכיר אותי" : "להכיר אותי") : null,
    ub({ class: "btn", onclick: () => requestJoin() }, "החלפת שם"),
    link ? ub({ class: "btn", onclick: async () => toast((await copyText(link)) ? "הקישור הועתק" : "לא הצלחנו להעתיק") }, icon("copy"), "העתקת הקישור לקבוצה") : null,
    h("div", { class: "me-f" }, h("p", { class: "me-l" }, "ניקו מדבר"), nikolaMode),
    dark,
    h("p", { class: "muted" }, `סנכרון: ${state}`),
    h("p", { class: "muted" }, "גרסה ", h("span", { dir: "ltr" }, APP_VERSION)),
    h("p", { class: "muted" }, "כל מי שקיבל את הקישור רואה את השמות, ההודעות והתמונות. לא מעבירים אותו הלאה.")
  );
}


/* ---------- "להכיר אותי": כרטיס קצר לכל אדם, וניקו מכיר דרכו ---------- */

const LIKE_GROUPS = [
  ["אוכל ושתייה", ["דגים", "בשר", "יין", "קוקטיילים", "בירה", "ויסקי"]],
  ["בילוי", ["מסיבות", "מוזיקה", "אמנות", "שווקים", "שקט"]],
  ["תחומי עניין", ["היסטוריה", "מיתולוגיה", "כדורגל", "כדורסל", "רכבים"]],
];
const LIKES = LIKE_GROUPS.flatMap(([, items]) => items);
const PACES = ["נחת", "ממוצע", "עד הבוקר"];
const PROFILE_KEY = "athens40-profile";

export function openMe() {
  location.hash = placeHref("~me");
}

export function meBody() {
  const saved = store.get(PROFILE_KEY, {}) || {};
  const field = (id, label, value, hint) => {
    const input = h("input", { id, type: "text", class: "ask-in", maxlength: "120", value: value || "", placeholder: hint || "" });
    return { input, node: h("div", { class: "me-f" }, h("label", { for: id }, label), input) };
  };
  const avoid = field("me-avoid", "מה לא אוכלים, או אלרגיה", saved.avoid, "למשל: בלי פירות ים");
  const how = field("me-how", "איך לפנות אליי", saved.how, "למשל: בלשון נקבה");
  const must = field("me-must", "הדבר האחד שאני חייב/ת בטיול", saved.must, "למשל: שקיעה באקרופוליס");
  const likeGroups = LIKE_GROUPS.map(([title, items]) => {
    const group = h("ui-toggle-group", { class: "tg tg-wrap", multiple: true, "aria-label": title, "default-value": (saved.likes || []).filter((l) => items.includes(l)).join(",") });
    for (const l of items) group.append(h("ui-toggle", { value: l }, h("button", { type: "button" }, l)));
    return [title, group];
  });
  const pickedLikes = () => LIKES.filter((l) => likeGroups.some(([, g]) => (g.value || []).includes(l)));
  const pace = h("ui-toggle-group", { class: "tg tg-wrap", "aria-label": "קצב", "default-value": saved.pace || "" });
  for (const p of PACES) pace.append(h("ui-toggle", { value: p }, h("button", { type: "button" }, p)));
  const message = h("p", { class: "join-err", role: "alert" });

  const compose = (state) => {
    const lines = [
      state.avoid && `לא אוכל/ת: ${state.avoid}`,
      state.likes.length && `אוהב/ת: ${state.likes.join(", ")}`,
      state.pace && `קצב: ${state.pace}`,
      state.how && `איך לפנות: ${state.how}`,
      state.must && `חייב/ת בטיול: ${state.must}`,
    ].filter(Boolean);
    return lines.join("\n").slice(0, 600);
  };
  const save = () => {
    const state = { avoid: avoid.input.value.trim(), how: how.input.value.trim(), must: must.input.value.trim(), likes: pickedLikes(), pace: (pace.value || [])[0] || "" };
    store.set(PROFILE_KEY, state);
    G.saveProfile(compose(state));
    closePlace();
    toast("נשמר. הקבוצה וניקו רואים את זה.");
  };
  return h(
    "div",
    { class: "me" },
    h("p", { class: "muted" }, "הקבוצה וניקו רואים את זה. הוא משתמש בזה כדי להמליץ לכל אחד לפי מה שמתאים לו."),
    avoid.node,
    h("div", { class: "me-f" }, h("p", { class: "me-l" }, "מה אני אוהב/ת"), ...likeGroups.map(([title, g]) => h("div", { class: "me-g" }, h("p", { class: "me-gt" }, title), h("div", { class: "scroller scroller--wrap" }, g)))),
    h("div", { class: "me-f" }, h("p", { class: "me-l" }, "קצב"), pace),
    how.node,
    must.node,
    message,
    ub({ class: "btn pri big", onclick: save }, "שמירה"),
    ub({ class: "linklike", onclick: () => (store.set("athens40-profile-skip", 1), closePlace()) }, "לדלג, אפשר אחר כך")
  );
}


// בחזרה מטלפון או מדף הזמנה: שורה אחת, "הצליח?", עם כפתור "הוזמן"
export function askIfBooked() {
  const rec = pendingCall();
  const p = rec && byId.get(rec.p);
  if (!p || !G.joined()) return;
  clearCall();
  showStrip(
    [
      h("b", {}, "הצליח? מסמנים «הוזמן» וזה סגור."),
      h("div", { class: "strip-btns" }, ub({ class: "btn big pri", onclick: () => (hideStrip(), markBooked(p.id)) }, icon("check"), `הוזמן: ${p.name}`)),
    ],
    20000
  );
}
