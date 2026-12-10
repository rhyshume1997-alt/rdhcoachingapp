import { describe, expect, it } from "vitest";
import {
  goalSteps, newGoalStep, plannedPerWeek, recentRecords, recordEvents, recordText, weekFill, weekRecap, weeksOnPlan, type DatedSet,
} from "../engagement/motivation";
import { isSessionMilestone } from "../engagement/progress";
import { sessionHighlights, type ExerciseToday } from "../engagement/highlights";
import { finishSummary, lastTime, liftsFrom } from "../engagement/finish";
import type { ExerciseRef, LoggedSet } from "../training/types";

// Thursday 10 December 2026; Monday is the 7th
const TODAY = "2026-12-10";

describe("planned sessions and the week filling up", () => {
  it("planned is Rhys's training days, else one per workout, never over 7", () => {
    expect(plannedPerWeek(3, 4)).toBe(3);
    expect(plannedPerWeek(0, 4)).toBe(4);
    expect(plannedPerWeek(null, 9)).toBe(7);
    expect(plannedPerWeek(undefined, 0)).toBe(0);
  });

  it("counts days trained this week, capped at planned, so extra sessions never fill it further", () => {
    expect(weekFill(["2026-12-07", "2026-12-09"], TODAY, 3)).toEqual({ planned: 3, done: 2, complete: false });
    expect(weekFill(["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10"], TODAY, 3)).toEqual({ planned: 3, done: 3, complete: true });
  });

  it("two sessions on one day count once, and last week doesn't count", () => {
    expect(weekFill(["2026-12-08", "2026-12-08", "2026-12-06"], TODAY, 3).done).toBe(1);
  });

  it("nothing planned is never complete", () => {
    expect(weekFill(["2026-12-08"], TODAY, 0)).toEqual({ planned: 0, done: 0, complete: false });
  });
});

describe("weeks on plan", () => {
  const days = [
    // w/c 16 Nov: 3 of 3
    "2026-11-16", "2026-11-18", "2026-11-20",
    // w/c 23 Nov: 1 (a quiet week)
    "2026-11-24",
    // w/c 30 Nov: 4 (more than planned still counts once)
    "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-04",
  ];

  it("counts every week with the planned sessions done, and a quiet week never resets it", () => {
    expect(weeksOnPlan(days, "2026-11-16", TODAY, 3)).toBe(2);
  });

  it("this week counts once it's done, not before", () => {
    expect(weeksOnPlan([...days, "2026-12-07", "2026-12-08"], "2026-11-16", TODAY, 3)).toBe(2);
    expect(weeksOnPlan([...days, "2026-12-07", "2026-12-08", "2026-12-10"], "2026-11-16", TODAY, 3)).toBe(3);
  });

  it("ignores anything before they started with Rhys, and anything dated after today", () => {
    expect(weeksOnPlan([...days, "2026-12-11", "2026-12-12", "2026-12-13"], "2026-11-23", TODAY, 3)).toBe(1);
  });

  it("is zero with nothing planned", () => {
    expect(weeksOnPlan(days, null, TODAY, 0)).toBe(0);
  });
});

const bench: ExerciseRef = { id: "bench", name: "Bench Press", loading: "bilateral_total" };
const pullup: ExerciseRef = { id: "pullup", name: "Pull-up", loading: "bodyweight" };
const REFS = { bench, pullup };
let n = 0;
const s = (exerciseId: string, date: string, loadKg: number, reps: number, type: LoggedSet["type"] = "straight"): DatedSet =>
  ({ id: `s${n++}`, exerciseId, setIndex: n, type, loadKg, reps, completedAt: `${date}T10:00:${String(n % 60).padStart(2, "0")}Z`, date });

describe("personal records from the history", () => {
  const history = [
    s("bench", "2026-10-01", 80, 8), // first ever: no record
    s("bench", "2026-11-20", 82.5, 8), // heaviest
    s("bench", "2026-12-01", 85, 6), s("bench", "2026-12-01", 87.5, 5), // two in one session: counts once, the heaviest
    s("bench", "2026-12-08", 120, 3, "warmup"), // warm-ups never count
    s("bench", "2026-12-09", 90, 20, "restpause"), // nor technique sets
    s("pullup", "2026-11-01", 0, 8), s("pullup", "2026-12-03", 0, 10), // rep record
  ];
  const events = recordEvents(history, REFS);

  it("finds one record per exercise per day, newest first", () => {
    expect(events.map((e) => [e.name, e.date, e.record.kind])).toEqual([
      ["Pull-up", "2026-12-03", "reps_at_load"],
      ["Bench Press", "2026-12-01", "heaviest"],
      ["Bench Press", "2026-11-20", "heaviest"],
    ]);
    expect(events[1]!.record.loadKg).toBe(87.5);
  });

  it("the last four weeks: a count, and the latest on each lift", () => {
    const r = recentRecords(events, TODAY);
    expect(r.count).toBe(3);
    expect(r.latest.map((e) => e.date)).toEqual(["2026-12-03", "2026-12-01"]);
    expect(recentRecords(events, TODAY, 7).count).toBe(0);
  });

  it("says what the set was", () => {
    expect(recordText(events[1]!.record)).toBe("87.5kg × 5, heaviest yet (was 82.5kg)");
    expect(recordText(events[0]!.record)).toBe("10 reps (was 8)");
  });
});

describe("last week's recap", () => {
  const MONDAY = "2026-12-07";
  const base = {
    today: MONDAY, startedOn: "2026-10-01", planned: 3,
    trainedDays: ["2026-11-30", "2026-12-02", "2026-12-04", "2026-12-05", "2026-12-07"],
    records: recordEvents([s("bench", "2026-11-01", 80, 8), s("bench", "2026-12-02", 85, 8)], REFS),
    habitDays: ["2026-11-30", "2026-12-01", "2026-12-06", "2026-11-29"],
    checkinsSent: ["2026-12-05"],
  };

  it("real numbers for the week just gone, sessions capped at planned", () => {
    expect(weekRecap(base)).toEqual({
      from: "2026-11-30", to: "2026-12-06", title: "Last week: done",
      lines: [
        { k: "All planned sessions done", v: "3 of 3" },
        { k: "Personal record", v: "1" },
        { k: "Days with every habit ticked", v: "3" },
        { k: "Check-in", v: "Sent" },
      ],
    });
  });

  it("leaves out what didn't happen instead of showing a zero", () => {
    const r = weekRecap({ ...base, trainedDays: ["2026-12-01"], records: [], habitDays: [], checkinsSent: [] })!;
    expect(r.title).toBe("Last week");
    expect(r.lines).toEqual([{ k: "Planned sessions", v: "1 of 3" }]);
  });

  it("shows Monday to Wednesday only, and not for someone who started mid-week or did nothing", () => {
    expect(weekRecap({ ...base, today: "2026-12-09" })).not.toBeNull();
    expect(weekRecap({ ...base, today: "2026-12-10" })).toBeNull();
    expect(weekRecap({ ...base, startedOn: "2026-12-02" })).toBeNull();
    expect(weekRecap({ ...base, trainedDays: [], records: [], habitDays: [], checkinsSent: [] })).toBeNull();
  });

  it("never mentions volume or bodyweight", () => {
    for (const l of weekRecap(base)!.lines) expect(`${l.k} ${l.v}`).not.toMatch(/volume|kg|weigh/i);
  });
});

describe("goal steps", () => {
  const pts = [
    { date: "2026-09-01", loadKg: 100, reps: 5 },
    { date: "2026-10-01", loadKg: 105, reps: 5 },
    { date: "2026-11-01", loadKg: 110, reps: 5 },
  ];

  it("fixed quarter, half and three-quarter steps from the first set to the target, to the nearest 2.5kg", () => {
    const steps = goalSteps(pts, 140, 5);
    expect(steps.map((x) => [x.label, x.loadKg])).toEqual([["A quarter of the way", 110], ["Halfway", 120], ["Three-quarters", 130]]);
    expect(steps[0]!.passed).toEqual(pts[2]);
    expect(steps[1]!.passed).toBeNull();
  });

  it("don't move when the trend changes, so they can be ticked off", () => {
    expect(goalSteps([...pts, { date: "2026-11-20", loadKg: 100, reps: 3 }], 140, 5).map((x) => x.loadKg)).toEqual([110, 120, 130]);
  });

  it("a step passed today for the first time, from a real set", () => {
    expect(newGoalStep(pts, { date: TODAY, loadKg: 120, reps: 5 }, 140, 5)?.label).toBe("Halfway");
    expect(newGoalStep(pts, { date: TODAY, loadKg: 112.5, reps: 5 }, 140, 5)).toBeNull(); // the quarter was already passed
    expect(newGoalStep(pts, { date: TODAY, loadKg: 120, reps: 15 }, 140, 5)).toBeNull(); // high-rep sets don't count
    expect(newGoalStep([], { date: TODAY, loadKg: 120, reps: 5 }, 140, 5)).toBeNull(); // a first set has nothing to pass
  });

  it("nothing when the target is already behind them", () => {
    expect(goalSteps(pts, 90, 5)).toEqual([]);
  });
});

describe("session milestones and the finish screen", () => {
  it("fixed numbers, known in advance", () => {
    expect([9, 10, 11, 25, 50, 100, 150, 500, 600, 650].map(isSessionMilestone)).toEqual([false, true, false, true, true, true, true, true, true, false]);
  });

  const exToday = (sets: [number, number][]): ExerciseToday => ({
    id: "bench", name: "Bench Press", plannedWorking: sets.length, last: null,
    sets: sets.map(([loadKg, reps], i) => ({ id: `t${i}`, exerciseId: "bench", setIndex: i, type: "straight", loadKg, reps, completedAt: `${TODAY}T10:00:00Z` })),
  });
  const lifts = { bench: { exerciseId: "bench", name: "Bench Press", points: [{ date: "2026-09-01", loadKg: 100, reps: 5 }, { date: "2026-11-01", loadKg: 110, reps: 5 }] } };

  it("the finish screen says when a goal step is passed and when it's a milestone session", () => {
    const hs = sessionHighlights({
      today: TODAY, exercises: [exToday([[120, 5]])], lifts, goals: [{ id: "g", label: "Bench 140kg × 5", exerciseId: "bench", targetKg: 140, reps: 5 }],
      sessionNumber: 25, startedOn: "2026-09-01",
    });
    expect(hs[0]).toMatchObject({ kind: "goal_step", title: "Halfway to Bench 140kg × 5", detail: "120kg × 5 today is as strong as 120kg × 5." });
    expect(hs[1]).toMatchObject({ kind: "milestone", title: "Session 25 with RDH", detail: "That's 25 sessions logged since Sept 2026. Each one counted." });
  });

  it("no milestone line on an ordinary session number", () => {
    const hs = sessionHighlights({ today: TODAY, exercises: [exToday([[100, 5]])], lifts, goals: [], sessionNumber: 26 });
    expect(hs.map((h) => h.kind)).not.toContain("milestone");
  });
});

describe("the live finish screen", () => {
  const history = [
    s("bench", "2026-09-01", 100, 5), s("bench", "2026-09-01", 100, 5),
    s("bench", "2026-11-01", 110, 5), s("bench", "2026-11-01", 107.5, 5),
    s("bench", "2026-11-02", 140, 2, "restpause"), // technique sets never count toward lifts or records
  ];
  const todaySet = (i: number, loadKg: number, reps: number, extra: Partial<LoggedSet> = {}): LoggedSet =>
    ({ id: `f${i}`, exerciseId: "bench", setIndex: i, type: "straight", loadKg, reps, completedAt: `${TODAY}T10:0${i}:00Z`, ...extra });
  const input = {
    today: TODAY, startedOn: "2026-09-01", history, refs: REFS, phase: null, planned: 3,
    goals: [{ id: "g", label: "Bench 140kg × 5", exerciseId: "bench", targetKg: 140, reps: 5 }],
    trainedDays: ["2026-12-07", "2026-12-08"], sessionsBefore: 9, shortMinutes: null,
  };

  it("records, the goal step, the 10th session and the week, all from real sets", () => {
    const f = finishSummary({ ...input, sets: [todaySet(0, 60, 8, { type: "warmup" }), todaySet(1, 120, 5), todaySet(2, 112.5, 5), todaySet(3, 0, 0, { completedAt: null })] });
    expect(f.workingSets).toBe(2);
    expect(f.exercises).toBe(1);
    expect(f.sessionNumber).toBe(10);
    expect(f.records.map((r) => [r.name, r.record.kind, r.record.loadKg])).toEqual([["Bench Press", "heaviest", 120]]);
    expect(f.highlights.map((h) => h.kind)).toEqual(["goal_step", "milestone", "projection", "since_start"]);
    expect(f.moment?.kind).toBe("goal_step");
    // with less to say, the week gets its line, counted in days and capped at planned
    const quiet = finishSummary({ ...input, goals: [], sessionsBefore: 3, sets: [todaySet(1, 120, 5)] });
    expect(quiet.highlights.find((h) => h.kind === "week")?.title).toBe("Week done");
  });

  it("a swapped exercise is judged on its own history", () => {
    const f = finishSummary({ ...input, goals: [], sessionsBefore: 3, sets: [todaySet(1, 0, 12, { exerciseId: "bench", performedExerciseId: "pullup" })] });
    expect(f.records).toEqual([]); // first ever pull-ups: nothing to beat
    expect(f.highlights.map((h) => h.kind)).not.toContain("beat_last");
    expect(f.moment).toBeNull();
  });

  it("last time and lifts come from the history, without technique sets", () => {
    expect(lastTime(history, "bench")).toEqual([{ loadKg: 140, reps: 2 }]);
    expect(liftsFrom(history, REFS).bench!.points).toHaveLength(4);
  });
});
