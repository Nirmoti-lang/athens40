// כלי עזר קטנים: בניית אלמנטים, אחסון בטוח, טקסט וגיאוגרפיה.

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

export function h(tag, attrs = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key.startsWith("aria-") && value != null) {
      node.setAttribute(key, String(value));
      continue;
    }
    if (value == null || value === false) continue;
    if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? "" : value);
  }
  node.append(...kids.flat().filter((k) => k != null && k !== false && k !== ""));
  return node;
}

export const store = {
  get(key, fallback = null) {
    try {
      const raw = localStorage.getItem(key);
      return raw == null ? fallback : JSON.parse(raw);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {}
  },
};

// חיפוש בלי הבדל בין אותיות גדולות לקטנות ובלי סימני הטעמה (יוונית, צרפתית)
export const normalize = (text) =>
  String(text ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function distanceKm([lat1, lon1], [lat2, lon2]) {
  const rad = Math.PI / 180;
  const a =
    Math.sin(((lat2 - lat1) * rad) / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lon2 - lon1) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(a));
}

export const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

let toastTimer;
export function toast(message, action) {
  const box = $("#toast");
  box.replaceChildren(h("span", {}, message));
  if (action) box.append(h("button", { type: "button", onclick: action.run }, action.label));
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (box.hidden = true), action ? 12000 : 2600);
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = h("textarea", { style: "position:fixed;opacity:0" });
    area.value = text;
    document.body.append(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {}
    area.remove();
    return ok;
  }
}

// כפתור כרכיב ui-sdk: <ui-button><button>
// hidden מועבר לעטיפה: מי שמסתיר ומגלה כפתור משנה את ה-hidden של ה-ui-button
export const ub = (attrs = {}, ...kids) => {
  const { hidden, ...rest } = attrs;
  const wrap = h("ui-button", {}, h("button", { type: "button", ...rest }, ...kids));
  wrap.hidden = Boolean(hidden);
  return wrap;
};

// מקטין תמונה ל-JPEG שנכנס בתקרה של השרת
export const MAX_BYTES = 900000;
export async function shrink(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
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
  } finally {
    bmp.close?.();
  }
}
