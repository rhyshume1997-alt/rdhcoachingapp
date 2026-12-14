import type { HabitDef } from "./plans";

/**
 * The − and + on a habit with a number (a weigh-in, steps, water). One step is a sensible nudge for
 * the unit: a tenth of a kilo, 500 steps. Nothing here saves anything; the client still taps Save.
 */

export const HABIT_MAX = 100_000;

const BY_UNIT: [RegExp, number][] = [
  [/^(kg|kgs|kilos?|kilograms?)$/, 0.1],
  [/^(lb|lbs|pounds?)$/, 0.2],
  [/^steps?$/, 500],
  [/^(l|litres?|liters?)$/, 0.25],
  [/^ml$/, 250],
  [/^(h|hr|hrs|hours?)$/, 0.5],
  [/^(min|mins|minutes?)$/, 5],
  [/^(kcal|cal|calories)$/, 50],
  [/^(g|grams?)$/, 5],
  [/^(glass|glasses|cups?|portions?|servings?|pages?)$/, 1],
];

/** How far one tap on − or + moves the number. */
export function habitStep(def: Pick<HabitDef, "unit" | "target">): number {
  const unit = (def.unit ?? "").trim().toLowerCase();
  for (const [re, step] of BY_UNIT) if (re.test(unit)) return step;
  const t = def.target ?? 0;
  if (t >= 5000) return 500;
  if (t >= 500) return 50;
  if (t >= 50) return 5;
  return 1;
}

const decimals = (step: number) => {
  const s = String(step);
  return s.includes(".") ? s.length - s.indexOf(".") - 1 : 0;
};

/**
 * One step from what's in the box. An empty box starts from the last number they wrote, then the
 * target, then nothing. Never below 0 or above the most a habit takes; no floating-point crumbs.
 */
export function stepHabit(current: number | null, dir: 1 | -1, step: number, start: number | null = null): number {
  const from = current ?? start ?? 0;
  // an empty box with nothing to start from: + gives one step, − stays at 0
  const raw = current == null && start == null ? (dir > 0 ? step : 0) : from + dir * step;
  const tidy = Number(raw.toFixed(decimals(step)));
  return Math.min(HABIT_MAX, Math.max(0, tidy));
}

/** What's typed in the box, as a number: empty is null, thousands commas are ignored, anything else odd is NaN. */
export function parseHabitNumber(raw: string): number | null {
  const s = raw.trim().replace(/,/g, "");
  return s === "" ? null : Number(s);
}

/** A number as the box shows it: no trailing zeros, no thousands commas (so it reads back the same). */
export const habitBoxText = (n: number | null) => (n == null ? "" : String(Number(n.toFixed(2))));
