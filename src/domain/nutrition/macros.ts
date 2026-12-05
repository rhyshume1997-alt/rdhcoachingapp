/**
 * Nutrition prescription maths. Integer grams only. Calories are derived, never stored as truth.
 *
 * RDH method: protein and fat usually stay fixed across day types, carbohydrate moves.
 * Energy factors are the Atwater general factors (4/4/9 kcal per g). Fibre is not
 * separately credited, which matches how most UK tracking apps display labels.
 */

export interface MacroTargets {
  proteinG: number;
  carbsG: number;
  fatG: number;
}

export interface DayTypeTarget extends MacroTargets {
  id: string;
  label: string;
  /** How many days per week this day type is prescribed. */
  daysPerWeek: number;
}

export const MACRO_STEP_G = 5;

export function kcal(m: MacroTargets): number {
  return Math.round(m.proteinG * 4 + m.carbsG * 4 + m.fatG * 9);
}

/** Round a gram target to the nearest coaching step (5 g by default). */
export function snapGrams(g: number, step = MACRO_STEP_G): number {
  return Math.max(0, Math.round(g / step) * step);
}

/** Adjust carbohydrate by whole steps. Never returns a negative or non integer target. */
export function adjustCarbs<T extends MacroTargets>(m: T, steps: number, step = MACRO_STEP_G): T {
  return { ...m, carbsG: Math.max(0, snapGrams(m.carbsG + steps * step, step)) };
}

export interface WeeklySummary {
  weeklyKcal: number;
  averageDailyKcal: number;
  daysCovered: number;
  /** True if the day types do not add up to seven days, shown as a warning in the builder. */
  incompleteWeek: boolean;
}

export function weeklySummary(days: DayTypeTarget[]): WeeklySummary {
  const daysCovered = days.reduce((a, d) => a + d.daysPerWeek, 0);
  const weekly = days.reduce((a, d) => a + kcal(d) * d.daysPerWeek, 0);
  return {
    weeklyKcal: weekly,
    averageDailyKcal: daysCovered > 0 ? Math.round(weekly / daysCovered) : 0,
    daysCovered,
    incompleteWeek: daysCovered !== 7,
  };
}

/** Difference between two prescriptions, used for the before/after preview before publishing. */
export function diffTargets(before: MacroTargets, after: MacroTargets) {
  return {
    proteinG: after.proteinG - before.proteinG,
    carbsG: after.carbsG - before.carbsG,
    fatG: after.fatG - before.fatG,
    kcal: kcal(after) - kcal(before),
  };
}
