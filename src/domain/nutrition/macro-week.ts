import { weekdayOf } from "../coaching/plans";
import { dayTypeFor, type Targets } from "./food-left";
import { TOLERANCE } from "./meal-plans";

interface WeekDay {
  day: string; complete: boolean; trained: boolean;
  proteinG: number | null; carbsG: number | null; fatG: number | null;
}

export function macroWeek(days: WeekDay[], targets: Targets, trainingDays: number[]) {
  let count = 0, hits = 0, protein = 0, carbs = 0, fat = 0;
  for (const d of days) {
    if (!d.complete || d.proteinG == null || d.carbsG == null || d.fatG == null) continue;
    const t = targets[dayTypeFor({ targets, weekday: weekdayOf(d.day), trainingDays, trainedToday: d.trained })];
    const p = Math.abs(t.proteinG - d.proteinG) <= TOLERANCE.protein;
    const c = Math.abs(t.carbsG - d.carbsG) <= TOLERANCE.carbs;
    const f = Math.abs(t.fatG - d.fatG) <= TOLERANCE.fat;
    count++;
    if (p) protein++;
    if (c) carbs++;
    if (f) fat++;
    if (p && c && f) hits++;
  }
  return { count, hits, protein, carbs, fat, percent: count ? Math.round(hits * 100 / count) : null };
}
