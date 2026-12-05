import { describe, expect, it } from "vitest";
import { adjustCarbs, kcal, snapGrams, weeklySummary, diffTargets } from "../nutrition/macros";
import { onPlanStreak, weekAdherence, type DayRecord } from "../engagement/consistency";
import { pickComparison, comparisonSentence, multiplePhrase, WEIGHT_OBJECTS } from "../training/comparisons";

describe("macros", () => {
  const training = { id: "t", label: "Training", daysPerWeek: 4, proteinG: 190, carbsG: 300, fatG: 70 };
  const rest = { id: "r", label: "Rest", daysPerWeek: 3, proteinG: 190, carbsG: 200, fatG: 70 };
  it("calculates integer calories", () => {
    expect(kcal(training)).toBe(190 * 4 + 300 * 4 + 70 * 9);
  });
  it("adjusts carbs in 5g steps and never below zero", () => {
    expect(adjustCarbs(training, 1).carbsG).toBe(305);
    expect(adjustCarbs(training, -2).carbsG).toBe(290);
    expect(adjustCarbs({ ...training, carbsG: 5 }, -3).carbsG).toBe(0);
    expect(snapGrams(287)).toBe(285);
  });
  it("weekly average", () => {
    const w = weeklySummary([training, rest]);
    expect(w.weeklyKcal).toBe(kcal(training) * 4 + kcal(rest) * 3);
    expect(w.averageDailyKcal).toBe(Math.round(w.weeklyKcal / 7));
    expect(w.incompleteWeek).toBe(false);
    expect(weeklySummary([training]).incompleteWeek).toBe(true);
  });
  it("diff", () => {
    expect(diffTargets(training, adjustCarbs(training, -4)).kcal).toBe(-80);
  });
});

describe("consistency", () => {
  const d = (date: string, planned: DayRecord["planned"], completedSession = false): DayRecord => ({ date, planned, completedSession });
  it("rest days never break a streak", () => {
    const days = [d("2026-12-01", "training", true), d("2026-12-02", "rest"), d("2026-12-03", "rest"), d("2026-12-04", "training", true)];
    expect(onPlanStreak(days, "2026-12-04")).toBe(4);
  });
  it("today's pending session is not a miss", () => {
    const days = [d("2026-12-03", "training", true), d("2026-12-04", "training", false)];
    expect(onPlanStreak(days, "2026-12-04")).toBe(1);
    expect(weekAdherence(days, "2026-12-04").ratio).toBe(1);
  });
  it("a missed prescribed session ends the run, extra sessions earn nothing", () => {
    const days = [d("2026-12-01", "training", true), d("2026-12-02", "training", false), d("2026-12-03", "unscheduled", true), d("2026-12-04", "rest")];
    expect(onPlanStreak(days, "2026-12-04")).toBe(1);
  });
});

describe("weight comparisons", () => {
  it("has a sorted, sourced reference table", () => {
    expect(WEIGHT_OBJECTS.length).toBeGreaterThan(15);
    for (const o of WEIGHT_OBJECTS) expect(o.sources.length).toBeGreaterThan(0);
  });
  it("refuses to compare tiny volumes", () => {
    expect(pickComparison(40)).toBeNull();
  });
  it("chooses an easy to picture multiple", () => {
    for (const v of [500, 3000, 8400, 14000, 60000, 400000]) {
      const c = pickComparison(v)!;
      expect(c.multiple).toBeGreaterThan(0.89);
      expect(c.multiple).toBeLessThan(6);
      expect(comparisonSentence(c)).toMatch(/weight of/);
    }
  });
  it("rotates with the seed", () => {
    const ids = new Set([0, 1, 2].map((s) => pickComparison(8400, s)!.object.id));
    expect(ids.size).toBeGreaterThan(1);
  });
  it("phrases", () => {
    expect(multiplePhrase(1.02)).toBe("about");
    expect(multiplePhrase(1.43)).toBe("1.4×");
    expect(multiplePhrase(3.05)).toBe("3×");
    expect(multiplePhrase(3.5)).toBe("over 3×");
  });
});
