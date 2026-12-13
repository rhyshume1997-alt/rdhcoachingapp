import { describe, expect, it } from "vitest";
import { goalsOnRoadmap, phaseKindOf, planNow, planProblems, readRoadmapSheet, roadmapWeekStarts, splitPoints } from "@/domain/coaching/roadmap-plan";
import type { ClientGoal } from "@/domain/engagement/goals";

// a made-up sheet laid out like Rhys's: title rows, then a row per week; merged cells only fill their first row
const H = "Month,Week Beginning,Phase,Phase Goal,ROG / ROL,Target Bodyweight,Weekly Goals,Monthly Goals,Quarterly Goals,Yearly Goals";
const row = (month: string, d: string, phase: string, goal: string, rate: string, kg: string, wk: string, mo = "", q = "", y = "") =>
  [month, d, phase, goal, rate, kg, wk, mo, q, y].map((c) => `"${c}"`).join(",");
const SHEET = [
  ",,,Client Roadmap", "", H,
  row("January/February", "5/1/2026", "FAT LOSS", "DEFICIT", "0.5", "80", "• Log every meal • Hit your steps", "• Build the habit • Every check-in on time", "• Quarter one is about routine", "• A leaner year"),
  row("", "12/1/2026", "FAT LOSS", "DEFICIT", "0.5", "79.5", "• Same again"),
  row("", "19/1/2026", "FAT LOSS", "DEFICIT", "0.5", "79", "• Plan Sunday"),
  row("", "26/1/2026", "FAT LOSS", "DEFICIT", "0.5", "78.5", "• Hold the line"),
  row("February/March", "2/2/2026", "PRIMING", "MAINTENANCE", "0", "78.5", "• Eat at maintenance", "• Settle at the new weight"),
  row("", "9/2/2026", "PRIMING", "MAINTENANCE", "0", "78.5", "• Steps stay up"),
  row("", "16/2/2026", "RECOVERY/HEALTH", "MAINTENANCE", "0.25", "78.75", "• Sleep first"),
  row("", "23/2/2026", "RECOVERY/HEALTH", "MAINTENANCE", "0.25", "79", ""),
].join("\n");

describe("readRoadmapSheet", () => {
  const r = readRoadmapSheet(SHEET);

  it("reads every week, then groups runs of the same phase into phases", () => {
    expect(r.problems).toEqual([]);
    expect(r.rows).toBe(8);
    expect(r.roadmap.phases.map((p) => [p.title, p.kind, p.startsOn, p.weeks])).toEqual([
      ["Fat loss", "fat_loss", "2026-01-05", 4],
      ["Priming", "maintenance", "2026-02-02", 2],
      ["Recovery/health", "recovery", "2026-02-16", 2],
    ]);
  });

  it("turns kg a week into a % range around it, the right way round, and holds at maintenance", () => {
    const w = (i: number) => r.roadmap.phases[i]!.aims.find((a) => a.kind === "weight");
    expect(w(0)).toMatchObject({ minPctPerWeek: -0.85, maxPctPerWeek: -0.35 }); // 0.5kg of 80kg = 0.625%
    expect(w(1)).toMatchObject({ minPctPerWeek: -0.25, maxPctPerWeek: 0.25 });
    expect(w(2)).toMatchObject({ minPctPerWeek: 0.05, maxPctPerWeek: 0.55 }); // gaining 0.25kg a week
    expect(r.roadmap.phases[0]!.aims.map((a) => a.kind)).toEqual(["sessions", "weight", "checkins"]);
  });

  it("keeps each week's goals and target, and runs merged month, quarter and year cells until the next one", () => {
    expect(r.plan.weeks[0]).toEqual({ weekStart: "2026-01-05", targetKg: 80, points: ["Log every meal", "Hit your steps"] });
    expect(r.plan.weeks[7]!.points).toEqual([]);
    expect(r.plan.spans.map((s) => [s.kind, s.title, s.startsOn, s.weeks])).toEqual([
      ["month", "January/February", "2026-01-05", 4],
      ["month", "February/March", "2026-02-02", 4],
      ["quarter", "Quarter 1", "2026-01-05", 8],
      ["year", "The year", "2026-01-05", 8],
    ]);
  });

  it("says what's wrong instead of guessing", () => {
    expect(readRoadmapSheet("a,b\n1,2").problems[0]).toMatch(/Week Beginning/);
    const gap = readRoadmapSheet([H, row("", "5/1/2026", "FAT LOSS", "DEFICIT", "0.5", "80", ""), row("", "19/1/2026", "FAT LOSS", "DEFICIT", "0.5", "79", "")].join("\n"));
    expect(gap.problems.join(" ")).toMatch(/isn't 7 days after/);
  });
});

describe("the rest", () => {
  it("splits bullets or lines", () => {
    expect(splitPoints("• One • Two\n- Three")).toEqual(["One", "Two", "Three"]);
    expect(splitPoints("")).toEqual([]);
  });

  it("maps the sheet's names onto phase kinds", () => {
    expect(phaseKindOf("IMPROVEMENT", "SURPLUS")).toBe("growth");
    expect(phaseKindOf("METABOLIC IMPROVEMENT", "MAINTENANCE")).toBe("maintenance");
    expect(phaseKindOf("DIET BREAK", "MAINTENANCE")).toBe("diet_break");
  });

  it("finds this week and the blocks it sits in", () => {
    const { plan, roadmap } = readRoadmapSheet(SHEET);
    const now = planNow(plan, "2026-02-04");
    expect(now.week?.points).toEqual(["Eat at maintenance"]);
    expect(now.spans.map((s) => s.title)).toEqual(["February/March", "Quarter 1", "The year"]);
    expect(roadmapWeekStarts(roadmap)).toHaveLength(8);
    expect(planProblems({ weeks: [{ weekStart: "2026-01-05", targetKg: 900, points: [] }], spans: [] })).toHaveLength(1);
  });

  it("puts goals next to the phase they land in, and never promises", () => {
    const goals: ClientGoal[] = [
      { id: "g1", clientId: "c", kind: "event", title: "Holiday", by: "2026-02-20", status: "agreed", createdAt: "2026-01-01" },
      { id: "g2", clientId: "c", kind: "lift", title: "Squat 100", exerciseId: "sq", targetKg: 100, reps: 5, status: "proposed", createdAt: "2026-01-01" },
    ];
    const out = goalsOnRoadmap(goals, {}, readRoadmapSheet(SHEET).roadmap, "2026-01-10");
    expect(out[0]).toMatchObject({ phase: "Recovery/health", waiting: false });
    expect(out[1]!.waiting).toBe(true);
    expect(out[1]!.line).toMatch(/Log it a few times/);
  });
});
