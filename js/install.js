// התקנה למסך הבית: כפתור באנדרואיד (beforeinstallprompt), שני צעדים באייפון. לא חוסם, ונעלם אחרי התקנה.
import { h, ub, store, copyText } from "./util.js";
import { icon } from "./icons.js";
import { nikolaLine } from "./nikola.js";

const DISMISS_KEY = "athens40-noinstall";
const ua = navigator.userAgent;
const isIos = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isSafari = isIos && /safari\//i.test(ua) && !/crios|fxios|edgios/i.test(ua);
const isAndroid = /android/i.test(ua);
const isInstalled = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

let deferredPrompt = null;
const slot = h("div", { class: "install-slot" });

function steps() {
  return h(
    "ol",
    { class: "steps" },
    h("li", {}, isSafari ? "לוחצים על כפתור השיתוף בתחתית המסך " : "פותחים את הקישור בספארי, ושם לוחצים על כפתור השיתוף ", h("span", { class: "inline-ico" }, icon("share")), "."),
    h("li", {}, "גוללים ובוחרים ", h("b", {}, "«הוספה למסך הבית»"), "."),
    h("li", { class: "muted" }, "הקישור נפתח מוואטסאפ ואין שיתוף? בוחרים קודם «פתיחה בספארי».")
  );
}

function paint() {
  slot.replaceChildren();
  if (isInstalled() || store.get(DISMISS_KEY)) return;
  let how = null;
  let action = null;
  if (deferredPrompt) {
    how = h("p", {}, "נשמרת במסך הבית, נפתחת כמו אפליקציה ועובדת גם בלי אינטרנט.");
    action = ub({ class: "btn pri", onclick: install }, "התקנה");
  } else if (isIos) {
    how = steps();
  } else if (isAndroid) {
    how = h("p", {}, "בכרום: שלוש הנקודות למעלה, ואז ", h("b", {}, "«התקנת האפליקציה»"), " או «הוספה למסך הבית».");
  }
  if (!how) return;
  slot.append(
    h(
      "section",
      { class: "install", "aria-label": "התקנה על מסך הבית" },
      h("h2", {}, "להתקין על מסך הבית"),
      how,
      h("div", { class: "row" }, action, ub({ class: "btn", onclick: dismiss }, "לא עכשיו"))
    )
  );
}

async function install() {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;
  paint();
}

function dismiss() {
  store.set(DISMISS_KEY, 1);
  paint();
}

export function installCard() {
  paint();
  return slot;
}

export function initInstall() {
  addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredPrompt = event;
    paint();
  });
  addEventListener("appinstalled", () => {
    deferredPrompt = null;
    paint();
  });
}

export { isIos };
export { isInstalled };

/* ---------- אייפון: מסך ההתקנה הוא המסך הראשון ---------- */

const GATE_KEY = "athens40-gate-skip";
const skipped = () => {
  try {
    return sessionStorage.getItem(GATE_KEY) === "1";
  } catch {
    return false;
  }
};

export function installGate(proceed) {
  if (!isIos || isInstalled() || skipped()) return null;
  const share = () => h("span", { class: "inline-ico" }, icon("share"));
  const wording = (title, body) =>
    h(
      "ui-accordion-item",
      { value: title },
      h("ui-accordion-header", {}, h("h3", {}, h("ui-accordion-trigger", {}, h("button", { type: "button" }, title)))),
      h("ui-accordion-panel", { hidden: true }, body)
    );
  const copy = ub({
    class: "btn",
    onclick: async () => {
      copy.firstChild.textContent = (await copyText(location.href)) ? "הקישור הועתק" : "לא הצלחנו להעתיק";
    },
  }, icon("copy"), "העתקת הקישור");
  const later = ub({
    class: "linklike",
    onclick: () => {
      try {
        sessionStorage.setItem(GATE_KEY, "1");
      } catch {}
      proceed();
    },
  }, "להמשיך בדפדפן");
  return h(
    "main",
    { class: "gate", id: "gate" },
    h("h1", { class: "gate-t" }, "אתונה 40"),
    nikolaLine("install"),
    h("h2", {}, "קודם מתקינים, אחר כך נכנסים"),
    h("p", {}, "האפליקציה שנפתחת מהאייקון במסך הבית היא אפליקציה נפרדת מהדפדפן. כל מה שעושים לפני ההתקנה לא עובר אליה, לכן מתקינים עכשיו, ורק אז מצטרפים."),
    isSafari ? null : h("p", { class: "note" }, icon("info"), h("span", {}, "זה לא ספארי. פותחים את הקישור בספארי (העתקת הקישור ופתיחה שם), ומתקינים משם."), copy),
    h(
      "ui-accordion",
      { class: "acc", "default-value": "אייפון חדש (iOS 26)" },
      wording("אייפון חדש (iOS 26)", h("ol", { class: "steps" }, h("li", {}, "לוחצים על שלוש הנקודות בתחתית המסך."), h("li", {}, "בוחרים ", h("b", {}, "«שיתוף»"), " ", share(), "."), h("li", {}, "גוללים ובוחרים ", h("b", {}, "«הוספה למסך הבית»"), "."))),
      wording("גרסה ישנה יותר", h("ol", { class: "steps" }, h("li", {}, "לוחצים על כפתור השיתוף ", share(), " בתחתית המסך."), h("li", {}, "גוללים ובוחרים ", h("b", {}, "«הוספה למסך הבית»"), ".")))
    ),
    h("p", { class: "muted" }, "התקנתם? פותחים מהאייקון במסך הבית, ואפשר לסגור את הלשונית הזו."),
    isSafari ? copy : null,
    later
  );
}
