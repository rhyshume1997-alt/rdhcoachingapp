import { describe, expect, it } from "vitest";
import {
  badges, milestones, countedSessionDays, fullHabitWeeks, goalHitDays, habitTick, levelOf, levelStart, LEVEL_NAMES, onPlanDays,
  pointEvents, POINTS, POINT_RULES, sessionGame, totalPoints, type GameFacts,
} from "../engagement/game";
import type { DatedSet, RecordEvent } from "../engagement/motivation";
import { roadmapMap } from "../coaching/roadmap-map";
import type { Roadmap, WeekData } from "../coaching/roadmap";
import type { ExerciseRef } from "../training/types";

// Thursday 10 December 2026; Monday is the 7th
const TODAY = "2026-12-10";
const refs: Record<string, ExerciseRef> = {
  squat: { id: "squat", name: "Back squat", loading: "bilateral_total" },
  pull: { id: "pull", name: "Assisted pull-up", loading: "assisted" },
};
const set = (date: string, exerciseId: string, loadKg: number, reps: number, type: DatedSet["type"] = "straight"): DatedSet =>
  ({ id: `${date}-${exerciseId}-${loadKg}-${reps}-${type}`, exerciseId, setIndex: 0, type, loadKg, reps, completedAt: `${date}T10:00:00Z`, date });
const pr = (date: string): RecordEvent => ({ exerciseId: "squat", name: "Back squat", date, record: { kind: "heaviest", exerciseId: "squat", loadKg: 100, reps: 5, value: 100, previous: 95 } as RecordEvent["record"] });
const facts = (p: Partial<GameFacts> = {}): GameFacts => ({
  today: TODAY, startedOn: "2026-11-02", planned: 3, trainedDays: [], checkins: [], habits: [], records: [], sets: [], refs, goals: [], ...p,
});

describe("points", () => {
  it("are fixed amounts, shown in advance", () => {
    expect(POINT_RULES.map((r) => r.points)).toEqual([POINTS.session, POINTS.checkin, POINTS.habit]);
    expect(POINT_RULES[0]!.note).toMatch(/Extra ones don't add any/);
  });

  it("count sessions only up to the planned number each week", () => {
    // w/c 30 Nov: 5 days trained, 3 planned → 3 count
    const days = ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-08"];
    expect(countedSessionDays(days, 3, null, TODAY)).toEqual(["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-08"]);
    const f = facts({ trainedDays: days });
    expect(totalPoints(pointEvents(f))).toBe(4 * POINTS.session);
  });

  it("two sessions on one day count once, and nothing counts before they started or after today", () => {
    expect(countedSessionDays(["2026-12-08", "2026-12-08", "2026-10-01", "2026-12-11"], 3, "2026-11-02", TODAY)).toEqual(["2026-12-08"]);
  });

  it("add check-ins and each habit ticked", () => {
    const f = facts({ checkins: ["2026-12-06"], habits: [{ date: "2026-12-09", due: 3, done: 2 }, { date: "2026-12-11", due: 3, done: 3 }] });
    expect(pointEvents(f)).toEqual([
      { date: "2026-12-06", kind: "checkin", points: POINTS.checkin },
      { date: "2026-12-09", kind: "habit", points: 2 * POINTS.habit },
    ]);
  });

  it("nothing planned earns nothing for sessions (no reward for doing extra)", () => {
    expect(pointEvents(facts({ planned: 0, trainedDays: ["2026-12-08"] }))).toEqual([]);
  });

  it("a quiet week takes nothing away", () => {
    const busy = facts({ trainedDays: ["2026-11-23", "2026-11-25", "2026-11-27"] });
    const later = { ...busy, today: "2026-12-24" };
    expect(totalPoints(pointEvents(later))).toBe(totalPoints(pointEvents(busy)));
  });
});

describe("levels", () => {
  it("start at level 1 with 0 points and need 50 more each level", () => {
    expect([1, 2, 3, 4, 5].map(levelStart)).toEqual([0, 50, 150, 300, 500]);
    expect(levelOf(0)).toMatchObject({ level: 1, name: "Starting out", from: 0, to: 50, progress: 0 });
    expect(levelOf(49).level).toBe(1);
    expect(levelOf(50)).toMatchObject({ level: 2, name: "Turning up" });
    expect(levelOf(1100)).toMatchObject({ level: 7, name: "Consistent", from: 1050, to: 1400 });
    expect(levelOf(1225).progress).toBeCloseTo(0.5);
  });

  it("keep the last name once past the list", () => {
    const n = LEVEL_NAMES.length + 5;
    expect(levelOf(levelStart(n)).name).toBe(LEVEL_NAMES.at(-1));
    expect(levelOf(levelStart(n)).level).toBe(n);
  });

  it("a habit tick can level you up, and untick takes back only its own points", () => {
    expect(habitTick(48, true)).toMatchObject({ points: 50, levelUp: true });
    expect(habitTick(50, false)).toMatchObject({ points: 48, levelUp: false });
    expect(habitTick(0, false).points).toBe(0);
  });
});

describe("badges", () => {
  const get = (f: GameFacts, id: string) => badges(f).find((b) => b.id === id)!;

  it("are a fixed list, and locked ones say how to get them", () => {
    const b = badges(facts());
    expect(b.length).toBeGreaterThan(15);
    for (const x of b) { expect(x.earnedOn).toBeNull(); expect(x.how).toMatch(/\.$/); }
    expect(b.map((x) => x.title).join(" ")).not.toMatch(/volume|weight loss|kg lost|streak/i);
  });

  it("session badges count planned sessions only, with progress while locked", () => {
    const days = ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"];
    const f = facts({ trainedDays: days });
    expect(get(f, "session-1").earnedOn).toBe("2026-11-30");
    expect(get(f, "session-10")).toMatchObject({ earnedOn: null, have: 3 });
  });

  it("weeks on plan are dated the day the last planned session was done, and needn't be in a row", () => {
    const days = ["2026-11-16", "2026-11-18", "2026-11-20", "2026-11-24", "2026-12-01", "2026-12-02", "2026-12-04"];
    expect(onPlanDays({ trainedDays: days, planned: 3, startedOn: null, today: TODAY })).toEqual(["2026-11-20", "2026-12-04"]);
    expect(get(facts({ trainedDays: days }), "plan-1").earnedOn).toBe("2026-11-20");
    expect(get(facts({ trainedDays: days }), "plan-4").have).toBe(2);
  });

  it("PR and check-in badges come from the logs", () => {
    const f = facts({ records: [pr("2026-11-10"), pr("2026-11-20")], checkins: ["2026-11-08", "2026-11-15"] });
    expect(get(f, "pr-1").earnedOn).toBe("2026-11-10");
    expect(get(f, "pr-10").have).toBe(2);
    expect(get(f, "checkin-1").earnedOn).toBe("2026-11-08");
  });

  it("the 100kg lift ignores warm-ups, technique sets and assisted or bodyweight numbers", () => {
    const f = facts({ sets: [set("2026-11-01", "squat", 100, 5, "warmup"), set("2026-11-02", "pull", 110, 5), set("2026-11-03", "squat", 100, 2, "restpause"), set("2026-11-09", "squat", 100, 1)] });
    expect(get(f, "lift-100").earnedOn).toBe("2026-11-09");
  });

  it("a goal is reached when load and reps are both hit", () => {
    const goals = [{ id: "g", label: "Squat 120kg × 5", exerciseId: "squat", targetKg: 120, reps: 5 }];
    expect(goalHitDays(goals, [set("2026-11-01", "squat", 120, 4), set("2026-11-08", "squat", 120, 5)])).toEqual(["2026-11-08"]);
    expect(get(facts({ goals, sets: [set("2026-11-01", "squat", 125, 3)] }), "goal-1").earnedOn).toBeNull();
  });

  it("a full habit week needs every due habit every day, Monday to Sunday, and the week to be over", () => {
    const week = (mon: number, miss?: number) => Array.from({ length: 7 }, (_, i) => ({ date: `2026-11-${String(mon + i).padStart(2, "0")}`, due: 2, done: i === miss ? 1 : 2 }));
    expect(fullHabitWeeks([...week(16, 3), ...week(23)], TODAY)).toEqual(["2026-11-29"]);
    // this week isn't over yet
    const now = Array.from({ length: 4 }, (_, i) => ({ date: `2026-12-${String(7 + i).padStart(2, "0")}`, due: 2, done: 2 }));
    expect(fullHabitWeeks(now, TODAY)).toEqual([]);
    expect(get(facts({ habits: now }), "habits-day").earnedOn).toBe("2026-12-07");
  });

  it("time badges are months since they started, never before", () => {
    const f = facts({ startedOn: "2026-08-31" });
    expect(get(f, "months-3").earnedOn).toBe("2026-11-30");
    expect(get(f, "months-6").earnedOn).toBeNull();
  });

  it("never take a badge away after a quiet spell", () => {
    const f = facts({ trainedDays: ["2026-11-30"] });
    expect(get({ ...f, today: "2027-02-01" }, "session-1").earnedOn).toBe("2026-11-30");
  });
});

describe("the finish screen's points and unlocks", () => {
  it("a planned session earns points and can unlock a badge and a level", () => {
    const before = facts({ trainedDays: ["2026-12-07"], checkins: ["2026-11-29", "2026-12-06"], habits: [{ date: "2026-12-09", due: 2, done: 2 }] });
    // 10 + 40 + 4 = 54 before, level 2
    const g = sessionGame(before, { sets: [set(TODAY, "squat", 100, 3)], records: [pr(TODAY)] });
    expect(g).toMatchObject({ earned: POINTS.session, beyondPlan: false, levelUp: false });
    expect(g.before.level).toBe(2);
    expect(g.unlocked.map((b) => b.id).sort()).toEqual(["lift-100", "pr-1"]);
  });

  it("a session beyond the plan earns nothing and says so", () => {
    const before = facts({ trainedDays: ["2026-12-07", "2026-12-08", "2026-12-09"] });
    const g = sessionGame(before, { sets: [], records: [] });
    expect(g.earned).toBe(0);
    expect(g.beyondPlan).toBe(true);
  });

  it("crossing a level boundary is a level-up", () => {
    const before = facts({ startedOn: null, checkins: ["2026-11-01", "2026-11-08"] }); // 40 points
    const g = sessionGame(before, { sets: [], records: [] });
    expect(g.levelUp).toBe(true);
    expect(g.after.level).toBe(2);
    expect(g.unlocked.map((b) => b.id)).toContain("session-1");
  });
});

describe("the roadmap map", () => {
  const r: Roadmap = {
    showWeight: true,
    phases: [
      { id: "b", title: "Build", kind: "growth", startsOn: "2026-11-30", weeks: 4, goal: "Squat 140kg", aims: [] },
      { id: "a", title: "Cut", kind: "fat_loss", startsOn: "2026-11-02", weeks: 4, goal: "", aims: [] },
    ],
  };
  const w = (weekStart: string, done: number): WeekData => ({ weekStart, sessionsPlanned: 3, sessionsDone: done, nutritionDays: 0, stepsAvg: null, weightAvg: null, checkinIn: null });

  it("lights finished weeks on plan, settles the first two, and marks where you are", () => {
    const m = roadmapMap(r, TODAY, { a: [w("2026-11-02", 1), w("2026-11-09", 3), w("2026-11-16", 2), w("2026-11-23", 5)], b: [w("2026-11-30", 3)] });
    expect(m.areas.map((a) => a.title)).toEqual(["Cut", "Build"]);
    expect(m.areas[0]!.stops.map((s) => s.state)).toEqual(["settling", "lit", "passed", "lit"]);
    expect(m.areas[0]!.stops[3]!.done).toBe(3); // capped at planned
    expect(m.areas[1]!.stops.map((s) => s.state)).toEqual(["lit", "here", "ahead", "ahead"]);
    expect(m).toMatchObject({ lit: 3, total: 8, goal: { title: "Squat 140kg", on: "2026-12-28" } });
  });

  it("nothing planned never lights a week", () => {
    const m = roadmapMap(r, TODAY, { a: [{ ...w("2026-11-02", 2), sessionsPlanned: 0 }] });
    expect(m.areas[0]!.stops[0]!.state).toBe("settling");
  });
});

describe("milestones", () => {
  it("counts distinct days, including partial days, without demanding consecutive days", () => {
    const habits = ["2026-11-04","2026-11-04","2026-11-11",TODAY,"2026-12-12"].map(date => ({date,done:1,due:3}));
    const all = badges(facts({habits:[...habits,{date:"2026-12-03",done:0,due:3},{date:"2026-12-05",done:1,due:0}]}));
    expect(all.find(b=>b.id==="days-3")?.earnedOn).toBe(TODAY);
    expect(milestones(all)).toMatchObject([{id:"days-7",have:3,need:7}]);
  });
  it("picks only the closest unfinished goal from each active track", () => {
    expect(milestones(badges(facts({records:[pr(TODAY)]})))).toEqual([]);
    const choices=milestones(badges(facts({habits:[{date:TODAY,done:1,due:2}],checkins:[TODAY]})));
    expect(choices.map(b=>b.id)).toEqual(["days-3","checkin-10"]);
  });
});
