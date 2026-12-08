import { describe, expect, it } from "vitest";
import { assessPhase, type Phase } from "../coaching/roadmap";
import { dayOnNumbers, phaseWeeks, type RoadmapFacts } from "../coaching/roadmap-weeks";

const phase: Phase = { id: "p", title: "Cut", kind: "fat_loss", startsOn: "2026-11-02", weeks: 8, goal: "", aims: [{ id: "s", kind: "sessions" }, { id: "w", kind: "weight", minPctPerWeek: -1, maxPctPerWeek: -0.5 }] };
const target = { proteinG: 180, carbsG: 200, fatG: 60 };
const base: RoadmapFacts = { plannedPerWeek: 3, sessionDates: [], food: [], targets: { training: target, rest: { ...target, carbsG: 120 } }, steps: {}, weight: {}, checkins: [], checkinDueDay: 7 };

describe("roadmap weeks from real logs", () => {
  it("only counts finished 7-day blocks from the phase start", () => {
    expect(phaseWeeks(phase, "2026-11-08", base)).toHaveLength(0);
    expect(phaseWeeks(phase, "2026-11-09", base).map((w) => w.weekStart)).toEqual(["2026-11-02"]);
    expect(phaseWeeks(phase, "2026-11-22", base)).toHaveLength(2);
    // never more weeks than the phase has
    expect(phaseWeeks(phase, "2027-06-01", base)).toHaveLength(8);
  });

  it("counts sessions per week, and extra sessions can't push the status past planned", () => {
    const f = { ...base, sessionDates: ["2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06", "2026-11-09"] };
    const ws = phaseWeeks(phase, "2026-11-16", f);
    expect(ws.map((w) => w.sessionsDone)).toEqual([5, 1]);
    const [s] = assessPhase(phase, ws, { today: "2026-11-16", showWeight: true, forClient: true });
    expect(s!.headline).toBe("4 of 6 planned sessions, last 2 weeks");
  });

  it("judges food against the right day's target, within tolerance, and needs every macro", () => {
    expect(dayOnNumbers({ day: "x", proteinG: 175, carbsG: 210, fatG: 63 }, target)).toBe(true);
    expect(dayOnNumbers({ day: "x", proteinG: 165, carbsG: 200, fatG: 60 }, target)).toBe(false);
    expect(dayOnNumbers({ day: "x", proteinG: 180, carbsG: null, fatG: 60 }, target)).toBe(false);
    const f = { ...base, sessionDates: ["2026-11-02"], food: [
      { day: "2026-11-02", proteinG: 180, carbsG: 200, fatG: 60 }, // trained: training target, on
      { day: "2026-11-03", proteinG: 180, carbsG: 200, fatG: 60 }, // rest day: carbs 80 over, off
      { day: "2026-11-04", proteinG: 180, carbsG: 125, fatG: 58 }, // rest day: on
    ] };
    expect(phaseWeeks(phase, "2026-11-09", f)[0]!.nutritionDays).toBe(2);
    expect(phaseWeeks(phase, "2026-11-09", { ...f, targets: null })[0]!.nutritionDays).toBe(0);
  });

  it("uses daily weigh-ins and steps when there are any, else the check-in's weekly numbers", () => {
    const f = { ...base, weight: { "2026-11-02": 90, "2026-11-04": 89 }, checkins: [
      { dueOn: "2026-11-08", weightKg: 88, steps: 9000 },
      { dueOn: "2026-11-15", weightKg: 88.2, steps: null },
    ] };
    const ws = phaseWeeks(phase, "2026-11-16", f);
    expect(ws.map((w) => w.weightAvg)).toEqual([89.5, 88.2]);
    expect(ws.map((w) => w.stepsAvg)).toEqual([9000, null]);
  });

  it("marks check-ins in or missing on the due day, and null when there's no check-in", () => {
    const f = { ...base, checkins: [{ dueOn: "2026-11-08", weightKg: null, steps: null }] };
    expect(phaseWeeks(phase, "2026-11-16", f).map((w) => w.checkinIn)).toEqual([true, false]);
    expect(phaseWeeks(phase, "2026-11-16", { ...f, checkinDueDay: null }).map((w) => w.checkinIn)).toEqual([null, null]);
  });

  it("flags weight coming off faster than planned, from check-in numbers alone", () => {
    const f = { ...base, checkins: [
      { dueOn: "2026-11-08", weightKg: 90, steps: null }, { dueOn: "2026-11-15", weightKg: 88.6, steps: null }, { dueOn: "2026-11-22", weightKg: 87.2, steps: null },
    ] };
    const rs = assessPhase(phase, phaseWeeks(phase, "2026-11-23", f), { today: "2026-11-23", showWeight: true, forClient: true });
    expect(rs.find((r) => r.aim.kind === "weight")!.status).toBe("off");
  });
});
