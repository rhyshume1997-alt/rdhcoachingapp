/**
 * A group as a dated programme (Shred 8). Plain rules only, so they're tested without a database.
 * The numbers here are Rhys's brief: 8 weeks from Monday 8 February 2027, 20 spaces (he can raise
 * it, to 30 at most), calls on four Tuesdays at 6.30pm.
 */

export const PROGRAMME_CAP_MAX = 30;
export const PROGRAMME_CAP_DEFAULT = 20;
export const EAT_OUT_MAX = 8000;
export const CALL_TITLE_MAX = 80;

export const SHRED8 = {
  name: "Shred 8",
  startsOn: "2027-02-08",
  endsOn: "2027-04-04",
  cap: PROGRAMME_CAP_DEFAULT,
  // shown from week 8: Rhys's offer to group members, editable on the programme
  afterNote: "After Shred 8, group members can go 1:1 at £150 a month instead of £175 for their first 3 months",
  calls: [
    { day: "2027-02-09", atTime: "18:30", title: "Kick off call" },
    { day: "2027-02-23", atTime: "18:30", title: "Live call, week 3" },
    { day: "2027-03-09", atTime: "18:30", title: "Live call, week 5" },
    { day: "2027-03-23", atTime: "18:30", title: "Live call, week 7" },
  ],
} as const;

export interface ProgrammeInput { startsOn: string; endsOn: string; cap: number; whatsappUrl: string; eatOutGuide: string; e1rmFormula?: "epley" | "brzycki"; afterNote?: string }
export const AFTER_NOTE_MAX = 600;

const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

/** whatsapp group links only: https and chat.whatsapp.com (same rule as the Lifting Lab link) */
export function whatsappProblem(url: string): string | null {
  const u = url.trim();
  if (!u) return null;
  return /^https:\/\/chat\.whatsapp\.com\/[A-Za-z0-9_-]+$/.test(u) ? null : "That needs to be a WhatsApp group invite link, starting https://chat.whatsapp.com/";
}

/** a Zoom (or other meeting) link: https only */
export function zoomProblem(url: string): string | null {
  const u = url.trim();
  if (!u) return null;
  return /^https:\/\/[A-Za-z0-9.-]+\.[a-z]{2,}\/.+$/.test(u) ? null : "That link needs to start with https://";
}

export function programmeProblem(p: ProgrammeInput): string | null {
  if (!isDay(p.startsOn) || !isDay(p.endsOn)) return "Pick a start day and an end day.";
  if (p.endsOn <= p.startsOn) return "The end day has to be after the start day.";
  if (!Number.isInteger(p.cap) || p.cap < 1 || p.cap > PROGRAMME_CAP_MAX) return `Spaces can be 1 to ${PROGRAMME_CAP_MAX}.`;
  if (p.e1rmFormula !== undefined && p.e1rmFormula !== "epley" && p.e1rmFormula !== "brzycki") return "Pick a formula from the list.";
  if ((p.afterNote ?? "").length > AFTER_NOTE_MAX) return "The note at the end is a bit long. Keep it under 600 characters.";
  if (p.eatOutGuide.length > EAT_OUT_MAX) return "The Eat Out Guide is a bit long. Keep it under 8,000 characters.";
  return whatsappProblem(p.whatsappUrl);
}

export interface CallInput { day: string; atTime: string; title: string; zoomUrl: string }

export function callProblem(c: CallInput): string | null {
  if (!isDay(c.day)) return "Pick the day of the call.";
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(c.atTime)) return "Pick a time, like 18:30.";
  if (!c.title.trim()) return "Give the call a name.";
  if (c.title.trim().length > CALL_TITLE_MAX) return `Keep the call name under ${CALL_TITLE_MAX} characters.`;
  return zoomProblem(c.zoomUrl);
}

const DAY = 86_400_000;
const dayNum = (s: string) => Math.floor(Date.parse(`${s}T00:00:00Z`) / DAY);

export type Where = { state: "before"; days: number } | { state: "on"; week: number; weeks: number } | { state: "after" };

/** where a programme is today: not started (days to go), in week N of M, or over */
export function programmeWhere(startsOn: string, endsOn: string, today: string): Where {
  const s = dayNum(startsOn), e = dayNum(endsOn), t = dayNum(today);
  const weeks = Math.ceil((e - s + 1) / 7);
  if (t < s) return { state: "before", days: s - t };
  if (t > e) return { state: "after" };
  return { state: "on", week: Math.floor((t - s) / 7) + 1, weeks };
}

/** space left, never below zero; the app can only count people added to the group, not Stripe sales */
export function spacesLeft(cap: number, members: number): number {
  return Math.max(0, cap - members);
}
