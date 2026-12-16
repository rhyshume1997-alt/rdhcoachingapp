/**
 * The Shred 8 strength test: pick 2 or 3 lifts in week 1, test, repeat the same lifts in week 8.
 * Plain rules only, so they're tested without a database. The estimated one rep max is worked out in
 * Postgres too (a trigger), so the number can't be made up on the phone; these functions are the same
 * sums, used to show "how it was worked out" and to rank.
 */

export type Formula = "epley" | "brzycki";
export const FORMULAS: Record<Formula, { name: string; sum: string }> = {
  epley: { name: "Epley", sum: "weight × (1 + reps ÷ 30)" },
  brzycki: { name: "Brzycki", sum: "weight × 36 ÷ (37 − reps)" },
};
/** a heavy set of 1 to 10 reps: above that the estimate stops being reliable */
export const MAX_TEST_REPS = 10;
export const MIN_LIFTS = 2;
export const MAX_LIFTS = 3;
export const LIFT_NAME_MAX = 40;

export const COMMON_LIFTS = [
  "Squat", "Bench press", "Deadlift", "Overhead press", "Barbell row", "Romanian deadlift",
  "Leg press", "Hip thrust", "Incline dumbbell press", "Lat pulldown", "Pull-up",
] as const;

const r1 = (n: number) => Math.round(n * 10) / 10;

export function e1rm(weightKg: number, reps: number, formula: Formula = "epley"): number {
  if (reps === 1) return r1(weightKg);
  if (formula === "brzycki") return r1((weightKg * 36) / (37 - reps));
  return r1(weightKg * (1 + reps / 30));
}

/** the working, in words, so the client can see how the number was reached */
export function explainE1rm(weightKg: number, reps: number, formula: Formula = "epley"): string {
  const w = `${weightKg} kg`;
  if (reps === 1) return `${w} for 1 rep, so that's your one rep max`;
  const sum = formula === "brzycki" ? `${weightKg} × 36 ÷ (37 − ${reps})` : `${weightKg} × (1 + ${reps} ÷ 30)`;
  return `${w} × ${reps} reps, ${FORMULAS[formula].name}: ${sum} = ${e1rm(weightKg, reps, formula)} kg`;
}

export function resultProblem(weightKg: number, reps: number): string | null {
  if (!Number.isFinite(weightKg) || weightKg <= 0) return "Put in the weight in kg.";
  if (weightKg > 1000) return "That weight looks wrong.";
  if (!Number.isInteger(reps) || reps < 1) return "Put in how many reps you got.";
  if (reps > MAX_TEST_REPS) return `Use a heavy set of ${MAX_TEST_REPS} reps or fewer, so the estimate holds up.`;
  return null;
}

export function liftsProblem(names: string[]): string | null {
  const clean = names.map((n) => n.trim());
  if (clean.length < MIN_LIFTS) return `Pick at least ${MIN_LIFTS} lifts.`;
  if (clean.length > MAX_LIFTS) return `Pick up to ${MAX_LIFTS} lifts.`;
  if (clean.some((n) => n.length < 2)) return "Give each lift a name.";
  if (clean.some((n) => n.length > LIFT_NAME_MAX)) return `Keep each name under ${LIFT_NAME_MAX} characters.`;
  if (new Set(clean.map((n) => n.toLowerCase())).size !== clean.length) return "Each lift has to be different.";
  return null;
}

const DAY = 86_400_000;
const dayNum = (s: string) => Math.floor(Date.parse(`${s}T00:00:00Z`) / DAY);

/** which part of the programme it is, for the test: picking and first test, in between, re-test, or over */
export type TestWindow = "before" | "week1" | "between" | "week8" | "over";
export function testWindow(startsOn: string, endsOn: string, today: string): TestWindow {
  const s = dayNum(startsOn), e = dayNum(endsOn), t = dayNum(today);
  if (t < s) return "before";
  if (t <= s + 6) return "week1";
  if (t > e) return "over";
  if (t >= e - 6) return "week8";
  return "between";
}

export function improvementPct(start: number, end: number): number | null {
  if (!(start > 0) || !(end >= 0)) return null;
  return r1((end / start - 1) * 100);
}

export interface BoardRow { who: number; pct: number; name: string | null; isMe: boolean }
export interface Ranked extends BoardRow { rank: number; label: string }

/** biggest percentage first; people on the same number share a rank. Names only where they opted in. */
export function rankBoard(rows: readonly BoardRow[]): Ranked[] {
  const sorted = [...rows].sort((a, b) => b.pct - a.pct || a.who - b.who);
  let rank = 0, prev: number | null = null;
  return sorted.map((r, i) => {
    if (prev === null || r.pct !== prev) rank = i + 1;
    prev = r.pct;
    return { ...r, rank, label: r.isMe ? (r.name ? `${r.name} (you)` : "You") : (r.name ?? "Anonymous") };
  });
}
