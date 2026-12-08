import { addDays, type Phase, type WeekData } from "./roadmap";
import { weekdayOf } from "./plans";
import { TOLERANCE } from "../nutrition/meal-plans";

/**
 * Turns what was actually logged into the finished weeks a roadmap is judged on.
 *
 * Weeks are 7-day blocks from the phase's start date, so "week 3" means the same thing here as on
 * the roadmap. Only finished weeks count: the one in progress never does.
 *
 * Nothing here is stored. It's worked out from logs every time (see roadmap.ts for the rules).
 */

export interface DayMacros { day: string; proteinG: number | null; carbsG: number | null; fatG: number | null }
export interface MacroTarget { proteinG: number; carbsG: number; fatG: number }

export interface RoadmapFacts {
  /** sessions Rhys planned a week; extra never counts */
  plannedPerWeek: number;
  /** one entry per finished session, London date */
  sessionDates: string[];
  food: DayMacros[];
  targets: { training: MacroTarget; rest: MacroTarget } | null;
  /** daily logs, by date */
  steps: Record<string, number>;
  weight: Record<string, number>;
  /** submitted check-ins, with the weekly numbers they gave if the form asked */
  checkins: { dueOn: string; weightKg: number | null; steps: number | null }[];
  /** 1 = Monday ... 7 = Sunday; null when their tier has no check-in */
  checkinDueDay: number | null;
}

/** On their numbers: every macro logged, each within Rhys's tolerance of the day's target. */
export function dayOnNumbers(m: DayMacros, target: MacroTarget): boolean {
  if (m.proteinG == null || m.carbsG == null || m.fatG == null) return false;
  return Math.abs(m.proteinG - target.proteinG) <= TOLERANCE.protein
    && Math.abs(m.carbsG - target.carbsG) <= TOLERANCE.carbs
    && Math.abs(m.fatG - target.fatG) <= TOLERANCE.fat;
}

const inRange = (d: string, from: string, to: string) => d >= from && d < to;
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** The phase's finished weeks, oldest first. */
export function phaseWeeks(phase: Phase, today: string, f: RoadmapFacts): WeekData[] {
  const trained = new Set(f.sessionDates);
  const out: WeekData[] = [];
  for (let i = 0; i < phase.weeks; i++) {
    const from = addDays(phase.startsOn, i * 7);
    const to = addDays(from, 7);
    if (to > today) break;
    const days = Array.from({ length: 7 }, (_, k) => addDays(from, k));
    const ci = f.checkins.find((c) => inRange(c.dueOn, from, to));

    const nutritionDays = f.targets
      ? f.food.filter((m) => inRange(m.day, from, to) && dayOnNumbers(m, trained.has(m.day) ? f.targets!.training : f.targets!.rest)).length
      : 0;

    const dailySteps = days.map((d) => f.steps[d]).filter((x): x is number => x != null);
    const dailyWeight = days.map((d) => f.weight[d]).filter((x): x is number => x != null);
    const stepsAvg = mean(dailySteps) ?? ci?.steps ?? null;
    const weightAvg = mean(dailyWeight) ?? ci?.weightKg ?? null;

    let checkinIn: boolean | null = null;
    if (f.checkinDueDay != null) {
      const due = days.find((d) => weekdayOf(d) === f.checkinDueDay)!;
      checkinIn = f.checkins.some((c) => c.dueOn === due);
    }

    out.push({
      weekStart: from,
      sessionsPlanned: f.plannedPerWeek,
      sessionsDone: f.sessionDates.filter((d) => inRange(d, from, to)).length,
      nutritionDays,
      stepsAvg: stepsAvg != null ? Math.round(stepsAvg) : null,
      weightAvg: weightAvg != null ? Math.round(weightAvg * 100) / 100 : null,
      checkinIn,
    });
  }
  return out;
}
