// מצב משותף: המיקום שלי, שמורים, סינון בעמוד נושא.
import { store, toast } from "./util.js";

const SAVED_KEY = "athens40-saved";

export const state = {
  me: null,
  saved: new Set(store.get(SAVED_KEY, [])),
  topicFilters: { walk: false, friend: false, near: false },
  query: "",
};

export function toggleSaved(id) {
  state.saved.has(id) ? state.saved.delete(id) : state.saved.add(id);
  store.set(SAVED_KEY, [...state.saved]);
  document.dispatchEvent(new CustomEvent("saved-change", { detail: { id } }));
  return state.saved.has(id);
}

// מחזיר [lat, lon], או זורק הודעה בעברית שאפשר להציג כמו שהיא
export function locate() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("הדפדפן הזה לא יודע לאתר מיקום."));
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        state.me = [pos.coords.latitude, pos.coords.longitude];
        resolve({ me: state.me, accuracy: pos.coords.accuracy });
      },
      (err) =>
        reject(
          new Error(
            err.code === 1
              ? "אין הרשאת מיקום. אפשר לאשר אותה בהגדרות האתר בדפדפן."
              : "לא הצלחנו לאתר אתכם. אולי בחוץ יעבוד טוב יותר."
          )
        ),
      { timeout: 12000, maximumAge: 60000, enableHighAccuracy: true }
    );
  });
}

export async function locateWithToast() {
  try {
    return await locate();
  } catch (error) {
    toast(error.message);
    return null;
  }
}
