/** Rhys's own photos for the app's screens. Plain rules, tested without a database. */

export const PHOTO_SLOTS = ["welcome", "from_rhys", "group", "spare"] as const;
export type PhotoSlot = (typeof PHOTO_SLOTS)[number];
export const SLOT_NAMES: Record<PhotoSlot, string> = {
  welcome: "Welcome",
  from_rhys: "From Rhys",
  group: "Group page",
  spare: "Keep for later (not shown)",
};
export const MAX_PHOTO_UPLOAD = 16 * 1024 * 1024;
export const ALT_MAX = 140;

export function sniffPhoto(b: Uint8Array): "jpeg" | "png" | "webp" | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return "png";
  if (b.length >= 12 && String.fromCharCode(...b.slice(0, 4)) === "RIFF" && String.fromCharCode(...b.slice(8, 12)) === "WEBP") return "webp";
  return null;
}

export interface PhotoInput { slot: string; alt: string; hasPeople: boolean; peopleOk: boolean }

/** What's wrong with a photo's details, if anything. A photo with people in it needs Rhys's tick. */
export function photoProblem(p: PhotoInput): string | null {
  if (!(PHOTO_SLOTS as readonly string[]).includes(p.slot)) return "Pick where it goes.";
  if (p.alt.trim().length > ALT_MAX) return `Keep the description under ${ALT_MAX} characters.`;
  if (p.hasPeople && !p.peopleOk) return "Tick that everyone in it has said yes to being in the app. If you're not sure, don't use it.";
  return null;
}
