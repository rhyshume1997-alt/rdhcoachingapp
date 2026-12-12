/**
 * "Did the person's own tap cause this?" Some moments land on a screen that re-renders after a tap
 * (a server action, then a refresh): the tap writes a note here, and the screen that mounts next
 * plays its moment only if the note is fresh, then wipes it. Arriving any other way (a reload, a
 * link, coming back later) finds no note and shows the still end state. Kept in sessionStorage, so
 * it never outlives the tab and never leaves the device.
 */
const KEY = (what: string) => `rdh:tap:${what}`;
/** how long a note stays fresh: long enough for a server round trip on a slow connection */
export const FRESH_MS = 8000;

export function markTap(what: string, at = Date.now()) {
  try { sessionStorage.setItem(KEY(what), String(at)); } catch { /* private mode: it just shows still */ }
}

/** The time of a fresh tap note (and wipes it), or null. Only call it in an effect, never in render. */
export function takeTap(what: string, now = Date.now()): number | null {
  try {
    const v = sessionStorage.getItem(KEY(what));
    sessionStorage.removeItem(KEY(what));
    const at = Number(v);
    return v && Number.isFinite(at) && now - at >= 0 && now - at < FRESH_MS ? at : null;
  } catch {
    return null;
  }
}
