/**
 * Rhys's one view of a whole group: who's checked in, who hasn't, who's off track, with the people who
 * need him first. Fixed rules from logs, never bodyweight or food amounts, and no judging of the weight
 * itself. Plain rules only, so they're tested without a database.
 */
import { addDay } from "./group-nudges";
import type { TestWindow } from "./strength-test";

export type WeekState = "done" | "missed" | "open" | "later";

/** one state per programme week: a check-in sent with its due day in that week, missed once the week's over, open now, or later */
export function weekStates(startsOn: string, weeks: number, sentDueDays: readonly string[], today: string): WeekState[] {
  return Array.from({ length: weeks }, (_, i) => {
    const from = addDay(startsOn, i * 7), to = addDay(from, 6);
    if (sentDueDays.some((d) => d >= from && d <= to)) return "done";
    if (to < today) return "missed";
    if (from <= today) return "open";
    return "later";
  });
}

export interface MemberOverview {
  id: string; name: string; joined: boolean; paused: boolean;
  tracker: "app" | "mfp" | null;
  weeks: WeekState[];
  daysNotTracked: number | null;   // only for people tracking in the app
  lifts: number; startTested: number; endTested: number;
  pct: number | null;
}

export function signalsFor(m: MemberOverview, win: TestWindow): string[] {
  if (m.paused) return [];
  const out: string[] = [];
  if (!m.joined) { if (win !== "before") out.push("Hasn't joined yet"); return out; }
  const missed = m.weeks.filter((w) => w === "missed").length;
  const lastClosed = [...m.weeks].reverse().find((w) => w === "done" || w === "missed");
  if (lastClosed === "missed") out.push("Missed last check-in");
  else if (missed >= 2) out.push(`${missed} check-ins missed`);
  if (m.tracker === "app" && m.daysNotTracked !== null && m.daysNotTracked >= 2) out.push(`Not tracked for ${m.daysNotTracked} days`);
  if (win === "between" || win === "week8" || win === "over") {
    if (m.lifts < 2) out.push("No lifts picked");
    else if (m.startTested < m.lifts) out.push("First test not done");
  }
  if (win === "over" && m.lifts >= 2 && m.endTested < m.lifts) out.push("Re-test not done");
  return out;
}

/** most signals first, then by name */
export function sortNeedsRhys<T extends { name: string; signals: string[] }>(list: readonly T[]): T[] {
  return [...list].sort((a, b) => b.signals.length - a.signals.length || a.name.localeCompare(b.name));
}
