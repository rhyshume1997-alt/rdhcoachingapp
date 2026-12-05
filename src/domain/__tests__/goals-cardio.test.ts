import { describe, expect, it } from "vitest";
import { goalProblems, liftAnalogy, mapConsistencyGoal, mapEventGoal, mapLiftGoal, MAX_RATE, weeklyTrend } from "../engagement/goals";
import { cardioProblems, cardioWeek, loggedText, type CardioEntry } from "../engagement/cardio";

const TODAY = "2026-12-05";
const hack = [
  { date: "2025-09-10", loadKg: 100, reps: 8 }, { date: "2025-11-05", loadKg: 115, reps: 8 },
  { date: "2026-06-03", loadKg: 130, reps: 8 }, { date: "2026-11-10", loadKg: 135, reps: 8 }, { date: "2026-12-01", loadKg: 140, reps: 8 },
];

describe("goal mapping", () => {
  it("maps a lift goal from the client's own trend, capped at 1% a week", () => {
    const m = mapLiftGoal(hack, 150, 8, TODAY)!;
    expect(m.hit).toBe(false);
    expect(m.rate).toBeLessThanOrEqual(MAX_RATE);
    expect(m.weeksNeeded).toBeGreaterThan(0);
    expect(m.milestones.at(-1)).toEqual({ date: m.realisticBy, loadKg: 150, reps: 8 });
    // each checkpoint goes up and stays under the target
    const loads = m.milestones.map((x) => x.loadKg);
    expect([...loads].sort((a, b) => a - b)).toEqual(loads);
    expect(m.journey).toBeGreaterThan(0.5);
    expect(m.journey).toBeLessThan(1);
  });
  it("calls a date that's too soon a stretch", () => {
    expect(mapLiftGoal(hack, 150, 8, TODAY, "2026-12-20")!.stretch).toBe(true);
    expect(mapLiftGoal(hack, 150, 8, TODAY, "2028-01-01")!.stretch).toBe(false);
  });
  it("never assumes faster than 1% a week even with a steep trend", () => {
    const steep = [{ date: "2026-10-01", loadKg: 60, reps: 8 }, { date: "2026-11-01", loadKg: 80, reps: 8 }, { date: "2026-12-01", loadKg: 100, reps: 8 }];
    expect(weeklyTrend(steep, TODAY)!).toBeGreaterThan(MAX_RATE);
    expect(mapLiftGoal(steep, 120, 8, TODAY)!.rate).toBe(MAX_RATE);
  });
  it("uses a gentle default with too little history and says so", () => {
    const m = mapLiftGoal([{ date: "2026-12-01", loadKg: 50, reps: 8 }], 60, 8, TODAY)!;
    expect(m.rateFrom).toBe("default");
  });
  it("a hit goal is hit", () => {
    const m = mapLiftGoal(hack, 140, 8, TODAY)!;
    expect(m.hit).toBe(true);
    expect(m.weeksNeeded).toBe(0);
    expect(m.milestones).toEqual([]);
  });
  it("consistency goals stop at what Rhys planned", () => {
    expect(mapConsistencyGoal(6, 4)).toMatchObject({ ok: false, perWeek: 4 });
    expect(mapConsistencyGoal(3, 4).ok).toBe(true);
  });
  it("event goals list the phases in between", () => {
    const r = mapEventGoal("2027-03-01", TODAY, [{ title: "Build", startsOn: "2026-10-01", weeks: 12 }, { title: "Cut", startsOn: "2027-01-01", weeks: 8 }, { title: "Later", startsOn: "2027-06-01", weeks: 4 }]);
    expect(r.phases.map((p) => p.title)).toEqual(["Build", "Cut"]);
    expect(mapEventGoal("2026-12-20", TODAY, []).tooSoon).toBe(true);
  });
  it("analogies only for real gains", () => {
    expect(liftAnalogy(1)).toBeNull();
    expect(liftAnalogy(26)).toContain("cement");
  });
  it("keeps bodyweight numbers out of client goals", () => {
    expect(goalProblems({ kind: "other", title: "Lose 10kg" }, TODAY)).toContain("Weight goals are set with Rhys on your roadmap, so leave the number out here.");
    expect(goalProblems({ kind: "lift", title: "Hack 150", exerciseId: "x", targetKg: 150, reps: 8 }, TODAY)).toEqual([]);
    expect(goalProblems({ kind: "event", title: "Wedding", by: "2026-12-01" }, TODAY)).toContain("Pick a date in the future.");
  });
});

describe("extra cardio", () => {
  const e = (id: string, date: string, minutes: number): CardioEntry => ({ id, clientId: "c1", date, kind: "walk", minutes, effort: "easy" });
  it("counts toward the target only up to the target", () => {
    const w = cardioWeek([e("a", "2026-11-30", 90), e("b", "2026-12-02", 90)], "c1", TODAY, 120);
    expect(w).toMatchObject({ minutes: 180, counted: 120, pct: 1, done: true });
    expect(w.text).not.toMatch(/great|amazing|extra|more/i);
  });
  it("ignores other weeks and other clients", () => {
    const w = cardioWeek([e("a", "2026-11-29", 60), { ...e("b", "2026-12-01", 60), clientId: "c2" }], "c1", TODAY, 120);
    expect(w.minutes).toBe(0);
  });
  it("flags a lot over plan to Rhys, never praises it", () => {
    const w = cardioWeek([e("a", "2026-12-01", 200)], "c1", TODAY, 120);
    expect(w.flagForRhys).toBe(true);
    const before = cardioWeek([], "c1", TODAY, 120);
    expect(loggedText(before, w)).toBe("Logged. That covers this week's cardio.");
    expect(loggedText(w, w)).toBe("Logged. Rhys can see it.");
  });
  it("checks entries", () => {
    expect(cardioProblems({ minutes: 2, date: TODAY }, TODAY)).toHaveLength(1);
    expect(cardioProblems({ minutes: 30, date: "2026-12-06" }, TODAY)).toHaveLength(1);
    expect(cardioProblems({ minutes: 30, date: TODAY, distanceKm: 5 }, TODAY)).toEqual([]);
  });
});
