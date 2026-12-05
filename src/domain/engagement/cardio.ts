/**
 * Cardio clients do outside the plan: a walk, a run, a class. It's logged so Rhys sees the whole
 * picture. It counts toward Rhys's weekly cardio target only up to the target, and doing more is
 * never praised. A lot more than planned gets flagged to Rhys, quietly, not to the client.
 */

export type CardioKind = "walk" | "run" | "bike" | "row" | "swim" | "class" | "sport" | "other";
export type Effort = "easy" | "steady" | "hard";

export interface CardioEntry {
  id: string;
  clientId: string;
  date: string;
  kind: CardioKind;
  minutes: number;
  distanceKm?: number;
  effort: Effort;
  note?: string;
}

export const KIND_LABEL: Record<CardioKind, string> = {
  walk: "Walk", run: "Run", bike: "Bike", row: "Row", swim: "Swim", class: "Class", sport: "Sport", other: "Other",
};
export const EFFORT_LABEL: Record<Effort, string> = { easy: "Easy, could chat", steady: "Steady, short sentences", hard: "Hard, a few words" };

const DAY_MS = 86_400_000;
export const weekdayOf = (iso: string) => ((new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
export const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
export const weekOf = (iso: string) => addDays(iso, 1 - weekdayOf(iso));

export interface CardioWeek {
  minutes: number;
  /** minutes that count toward the target: never more than the target */
  counted: number;
  target: number;
  pct: number;
  done: boolean;
  text: string;
  /** for Rhys only: well over what was planned */
  flagForRhys: boolean;
}

export function cardioWeek(entries: CardioEntry[], clientId: string, date: string, targetMinutes: number): CardioWeek {
  const ws = weekOf(date), we = addDays(ws, 6);
  const minutes = entries.filter((e) => e.clientId === clientId && e.date >= ws && e.date <= we).reduce((a, e) => a + e.minutes, 0);
  if (targetMinutes <= 0) {
    return { minutes, counted: 0, target: 0, pct: 0, done: false, flagForRhys: minutes >= 180, text: minutes ? `${minutes} min logged this week. Rhys can see it.` : "Nothing logged this week." };
  }
  const counted = Math.min(minutes, targetMinutes);
  const done = minutes >= targetMinutes;
  const left = targetMinutes - counted;
  const text = done
    ? `That's the ${targetMinutes} minutes Rhys planned for this week. You're covered.`
    : minutes === 0 ? `Rhys has planned ${targetMinutes} minutes this week.` : `${left} minutes left of the ${targetMinutes} Rhys planned.`;
  return { minutes, counted, target: targetMinutes, pct: counted / targetMinutes, done, text, flagForRhys: minutes >= targetMinutes * 1.5 && minutes - targetMinutes >= 60 };
}

/** What the client sees after saving: plain, no praise for doing more. */
export function loggedText(before: CardioWeek, after: CardioWeek): string {
  if (after.target > 0 && !before.done && after.done) return "Logged. That covers this week's cardio.";
  return "Logged. Rhys can see it.";
}

export function cardioProblems(e: Pick<CardioEntry, "minutes" | "distanceKm" | "date">, today: string): string[] {
  const out: string[] = [];
  if (!Number.isFinite(e.minutes) || e.minutes < 5) out.push("At least 5 minutes.");
  if (e.minutes > 300) out.push("That's over 5 hours. Split it, or message Rhys.");
  if (e.distanceKm != null && (e.distanceKm <= 0 || e.distanceKm > 200)) out.push("Check the distance.");
  if (e.date > today) out.push("You can't log tomorrow yet.");
  if (e.date < addDays(today, -7)) out.push("You can log up to a week back.");
  return out;
}
