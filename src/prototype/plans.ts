import type { Roadmap, WeekData } from "@/domain/coaching/roadmap";
import type { MealPlanBody } from "@/domain/nutrition/meal-plans";

/**
 * Synthetic roadmaps, finished-week data and a meal plan. Food amounts were worked out against
 * Jamie's targets using CoFID values only (see src/data/cofid-foods.json). Rhys replaces all of it.
 */

export const ROADMAPS: Record<string, Roadmap> = {
  c1: {
    showWeight: true,
    phases: [
      { id: "p1", title: "Fat loss", kind: "fat_loss", startsOn: "2025-09-08", weeks: 18, goal: "Drop the fat, keep the strength", aims: [] },
      { id: "p2", title: "Maintenance", kind: "maintenance", startsOn: "2026-01-12", weeks: 4, goal: "Settle at the new weight", aims: [] },
      { id: "p3", title: "Growth block 1", kind: "growth", startsOn: "2026-02-09", weeks: 24, goal: "Build, slowly", aims: [] },
      { id: "p4", title: "Summer maintenance", kind: "maintenance", startsOn: "2026-07-27", weeks: 13, goal: "Enjoy the summer, hold onto it", aims: [] },
      {
        id: "p5", title: "Growth block 2", kind: "growth", startsOn: "2026-10-26", weeks: 16, goal: "Chest and quads up, gain slowly",
        aims: [
          { id: "aim_sessions", kind: "sessions" },
          { id: "aim_food", kind: "nutrition", daysPerWeek: 5 },
          { id: "aim_steps", kind: "steps", perDay: 10000 },
          { id: "aim_weight", kind: "weight", minPctPerWeek: 0.1, maxPctPerWeek: 0.3 },
          { id: "aim_checkins", kind: "checkins" },
          { id: "aim_incline", kind: "lift", exerciseId: "ex_incline_smith", name: "Incline Smith Press", targetKg: 85, reps: 6 },
        ],
      },
      { id: "p6", title: "Mini cut", kind: "fat_loss", startsOn: "2027-02-15", weeks: 6, goal: "Tidy up before summer", aims: [] },
      { id: "p7", title: "Growth block 3", kind: "growth", startsOn: "2027-03-29", weeks: 16, goal: "Next block, decided after the cut", aims: [] },
    ],
  },
  c2: {
    showWeight: true,
    phases: [
      {
        id: "p1", title: "Fat loss", kind: "fat_loss", startsOn: "2026-10-05", weeks: 12, goal: "Down to about 86kg",
        aims: [
          { id: "aim_sessions", kind: "sessions" },
          { id: "aim_food", kind: "nutrition", daysPerWeek: 5 },
          { id: "aim_steps", kind: "steps", perDay: 9000 },
          { id: "aim_weight", kind: "weight", minPctPerWeek: -1, maxPctPerWeek: -0.5 },
          { id: "aim_checkins", kind: "checkins" },
        ],
      },
      { id: "p2", title: "Diet break", kind: "diet_break", startsOn: "2026-12-28", weeks: 2, goal: "Christmas at maintenance, on purpose", aims: [] },
      { id: "p3", title: "Fat loss 2", kind: "fat_loss", startsOn: "2027-01-11", weeks: 8, goal: "The last bit", aims: [] },
    ],
  },
};

const w = (weekStart: string, sessionsDone: number, nutritionDays: number, stepsAvg: number, weightAvg: number, checkinIn: boolean | null, sessionsPlanned = 4): WeekData =>
  ({ weekStart, sessionsPlanned, sessionsDone, nutritionDays, stepsAvg, weightAvg, checkinIn });

/** Finished weeks of the current phase, oldest first. */
export const WEEKS: Record<string, WeekData[]> = {
  c1: [
    w("2026-10-26", 4, 6, 9800, 81.0, true),
    w("2026-11-02", 4, 5, 9100, 81.2, true),
    w("2026-11-09", 4, 6, 8900, 81.5, true),
    w("2026-11-16", 3, 5, 8600, 81.7, true),
    w("2026-11-23", 4, 6, 8740, 81.9, true),
  ],
  c2: [
    w("2026-10-05", 4, 5, 9300, 94.1, true), w("2026-10-12", 4, 6, 9100, 93.6, true), w("2026-10-19", 3, 5, 8800, 93.2, true),
    w("2026-10-26", 4, 4, 8200, 92.9, true), w("2026-11-02", 3, 4, 7600, 92.5, true), w("2026-11-09", 2, 3, 6800, 92.4, true),
    w("2026-11-16", 3, 4, 6900, 92.4, false), w("2026-11-23", 2, 3, 6200, 92.35, true),
  ],
};

const meal = (id: string, title: string, time: string, items: [string, number][], note?: string) =>
  ({ id, title, time, note, items: items.map(([code, grams]) => ({ foodId: `cofid:${code}`, grams })) });

export const MEAL_PLANS: Record<string, MealPlanBody> = {
  c1: {
    note: "Weigh things raw unless it says boiled or cooked. Swap like for like if you need to, the app works out the amount.",
    days: [
      {
        dayType: "training",
        meals: [
          meal("m_bfast", "Breakfast", "07:30", [["11-788", 90], ["12-313", 250], ["14-325", 100]], "Oats made with the milk"),
          meal("m_lunch", "Lunch", "12:30", [["18-290", 200], ["11-857", 80], ["13-502", 100], ["17-038", 10]]),
          meal("m_pre", "Before training", "16:00", [["11-970", 90], ["12-174", 150], ["14-318", 120]], "60 to 90 minutes before"),
          meal("m_dinner", "Dinner", "19:30", [["18-469", 200], ["13-490", 300], ["13-514", 100]]),
          meal("m_bed", "Before bed", "22:00", [["12-550", 250], ["14-896", 15]]),
        ],
      },
      {
        dayType: "rest",
        meals: [
          meal("m_bfast", "Breakfast", "08:30", [["12-937", 150], ["11-981", 80], ["13-521", 50]], "Three eggs, scrambled or poached"),
          meal("m_lunch", "Lunch", "12:30", [["18-290", 200], ["11-857", 90], ["13-502", 100], ["17-038", 5]]),
          meal("m_snack", "Afternoon", "15:30", [["12-555", 150], ["14-324", 150], ["12-174", 150]]),
          meal("m_dinner", "Dinner", "19:00", [["16-356", 170], ["13-495", 300], ["13-514", 100]]),
          meal("m_bed", "Before bed", "22:00", [["12-550", 250]]),
        ],
      },
    ],
  },
};
