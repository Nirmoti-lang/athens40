// נתונים נגזרים: נושאים, דירוג, סינון, חיפוש. data.js ו-contacts.js נטענים כסקריפטים רגילים.
import { distanceKm, normalize } from "./util.js";

export const GREEK = "ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟ";
export const DAYS = [
  [18, "שישי"],
  [19, "שבת"],
  [20, "ראשון"],
  [21, "שני"],
  [22, "שלישי"],
];
export const TRIP_START = new Date(2026, 11, 18);

export const places = DATA;
export const byId = new Map(places.map((p) => [p.id, p]));

export const topics = CATS.map((c) => ({
  key: c.key,
  name: c.name,
  letter: GREEK[c.n - 1] || "",
  count: places.filter((p) => p.category === c.key).length,
}));
export const topicBy = Object.fromEntries(topics.map((t) => [t.key, t]));

export const collections = {
  birthday: { name: "ערב החגיגה", note: "שולחן גדול, ערב שלם", test: (p) => p.pick === "birthday", icon: "star" },
  friend: { name: "המלצות של חברים", note: "מי שכבר היה שם", test: (p) => p.friend, icon: "diamond" },
  want: { name: "רוצים להיות שם", note: "יש כאלה שמזמינים את עצמם", test: (p) => p.want, icon: "flag" },
};
for (const c of Object.values(collections)) c.count = places.filter(c.test).length;

export const contactOf = (id) => (typeof CONTACTS !== "undefined" && CONTACTS[id]) || {};

export const isFeatured = (p) => Boolean(p.want || p.pick || p.friend);
export const rank = (p) => (p.want ? 0 : p.pick === "birthday" ? 1 : p.friend ? 2 : p.pick === "top" ? 3 : 4);

export function walkMinutes(p) {
  const match = /(\d+)\s*דקות הליכה/.exec(p.reach || "");
  return match ? Number(match[1]) : null;
}

export const kmFrom = (p, me) => (me && p.lat != null ? distanceKm(me, [p.lat, p.lon]) : null);

export function byDistanceOrRank(me) {
  return (a, b) => {
    if (me) return (kmFrom(a, me) ?? 1e6) - (kmFrom(b, me) ?? 1e6);
    return rank(a) - rank(b) || (a.dist_km ?? 99) - (b.dist_km ?? 99);
  };
}

export function distanceText(p, me) {
  const km = kmFrom(p, me);
  if (km != null) return km < 1 ? `${Math.round(km * 100) * 10} מ' ממך` : `${km.toFixed(1)} ק"מ ממך`;
  if (!p.reach || p.reach === "לא ידוע") return "";
  return p.reach === "בדירה" ? p.reach : `${p.reach} מסינטגמה`;
}

export function search(query) {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return places.filter((p) => {
    const hay = normalize(
      [p.name, p.name_gr, p.neighborhood, p.brief, p.must_try, p.friend_note, topicBy[p.category]?.name].join(" ")
    );
    return words.every((w) => hay.includes(w));
  });
}

export const eventsOn = (day) => places.filter((p) => p.days?.includes(day));

export function whatsappLink(text) {
  return "https://wa.me/?text=" + encodeURIComponent(text);
}

export const SLOTS = [
  ["am", "בוקר"],
  ["noon", "צהריים"],
  ["eve", "ערב"],
  ["night", "לילה"],
];
export const dayName = (day) => DAYS.find(([d]) => d === day)?.[1] || "";
export const slotName = (s) => SLOTS.find(([k]) => k === s)?.[1] || "";
export function whenLabel(d, s) {
  const day = d ? `${dayName(d)} ${d}.12` : "יום פתוח";
  return s ? `${day}, ${slotName(s)}` : day;
}

// "היום" בימי הטיול. אחרי חצות ועד 04:00 עדיין נחשב היום הקודם
export function tripDayNow(now = new Date()) {
  const t = new Date(now.getTime() - 4 * 3600e3);
  return t.getFullYear() === 2026 && t.getMonth() === 11 && t.getDate() >= 18 && t.getDate() <= 22 ? t.getDate() : null;
}
