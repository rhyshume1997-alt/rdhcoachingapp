import { describe, expect, it } from "vitest";
import { projectToTarget, sessionHighlights, type ExerciseToday, type HighlightInput } from "../engagement/highlights";
import type { LoggedSet } from "../training/types";
import { GOALS, LIFT_HISTORY } from "@/prototype/from-rhys";
import { TODAY } from "@/prototype/fixtures";

const set = (exerciseId: string, i: number, loadKg: number, reps: number, type: LoggedSet["type"] = "straight"): LoggedSet =>
  ({ id: `${exerciseId}#${i}`, exerciseId, setIndex: i, type, loadKg, reps, completedAt: `${TODAY}T10:00:00Z` });
const ex = (id: string, name: string, sets: [number, number][], last: [number, number][] | null, extra: Partial<ExerciseToday> = {}): ExerciseToday => ({
  id, name, sets: sets.map(([l, r], i) => set(id, i, l, r)), last: last && last.map(([loadKg, reps]) => ({ loadKg, reps })), plannedWorking: sets.length, ...extra,
});
const base = (exercises: ExerciseToday[], o: Partial<HighlightInput> = {}): HighlightInput => ({
  today: TODAY, exercises, lifts: LIFT_HISTORY, goals: GOALS, phase: { title: "Growth block 2", startsOn: "2026-10-26", weeks: 16 }, week: { planned: 5, done: 5 }, ...o,
});
const forbidden = /volume|tonnage|extra session|bodyweight|lighter|weigh/i;

describe("session highlights", () => {
  it("a good day: beat last time, on course for Rhys's target, up since starting", () => {
    const hs = sessionHighlights(base([
      ex("ex_incline_smith", "Incline Smith Press", [[80, 8], [72.5, 9], [72.5, 9]], [[80, 7], [72.5, 9], [72.5, 8]]),
      ex("ex_seated_db_press", "Seated DB Shoulder Press", [[30, 10], [30, 10], [30, 9]], [[30, 10], [30, 9], [30, 8]]),
    ]));
    expect(hs.map((h) => h.kind)).toEqual(["beat_last", "beat_last", "projection", "since_start"]);
    expect(hs[0]!.title).toBe("Incline Smith Press: beat last time on 2 of 3 sets");
    expect(hs[0]!.detail).toBe("80kg × 8, last time 80kg × 7.");
    expect(hs[2]!.title).toBe("On course for 85kg × 6");
    expect(hs[2]!.detail).toMatch(/week \d+ of Growth block 2/);
    expect(hs[3]!.title).toBe("Seated DB Shoulder Press is up 36% since you started"); // the biggest change wins
    expect(hs[3]!.detail).toBe("22kg × 10 in Sept 2025. 30kg × 10 now.");
  });

  it("a rough day still ends on something true, and never on volume or bodyweight", () => {
    const hs = sessionHighlights(base([
      ex("ex_incline_smith", "Incline Smith Press", [[75, 7], [70, 8], [70, 7]], [[80, 7], [72.5, 9], [72.5, 8]]),
    ], { goals: [], week: { planned: 4, done: 3 } }));
    expect(hs.length).toBeGreaterThanOrEqual(2);
    expect(hs.map((h) => h.kind)).toContain("near_best");
    expect(hs.find((h) => h.kind === "near_best")!.title).toBe("Incline Smith Press: 94% of your best");
    expect(hs.find((h) => h.kind === "week")!.title).toBe("Session 3 of 4 this week");
    for (const h of hs) expect(`${h.title} ${h.detail}`).not.toMatch(forbidden);
  });

  it("a PR day never also says 'close to your best'", () => {
    // a record on this lift today (from the PR check), on a day that's otherwise down on last time
    const pr = sessionHighlights(base([
      ex("ex_incline_smith", "Incline Smith Press", [[75, 7], [70, 8], [70, 7]], [[80, 7], [72.5, 9], [72.5, 8]]),
    ], { goals: [], week: null, prExerciseIds: ["ex_incline_smith"] }));
    expect(pr.map((h) => h.kind)).not.toContain("near_best");
    // past their best with nothing to compare against: never "104% of your best"
    const past = sessionHighlights(base([ex("ex_incline_smith", "Incline Smith Press", [[120, 8]], null)], { goals: [], week: null }));
    expect(past.map((h) => h.kind)).not.toContain("near_best");
    for (const h of past) expect(h.title).not.toMatch(/1\d\d% of your best/);
  });

  it("with nothing else to say, showing up is the line", () => {
    const hs = sessionHighlights(base([ex("ex_new", "New Thing", [[20, 10]], null, { plannedWorking: 3 })], { goals: [], week: null }));
    expect(hs.map((h) => h.kind)).toEqual(["turned_up"]);
  });

  it("short on time gets credit for training, not for doing less", () => {
    const hs = sessionHighlights(base([ex("ex_new", "New Thing", [[20, 10]], null)], { goals: [], week: null, shortOnTime: { minutes: 35 } }));
    expect(hs.map((h) => h.title)).toContain("35 minutes and you still trained");
  });

  it("hitting Rhys's target comes first", () => {
    const hs = sessionHighlights(base([ex("ex_incline_smith", "Incline Smith Press", [[85, 6]], [[80, 7]])]));
    expect(hs[0]).toMatchObject({ kind: "goal_hit", title: "You hit Rhys's target: Incline Smith 85kg for 6" });
  });

  it("an exercise that set a PR is left to the PR section", () => {
    const hs = sessionHighlights(base([ex("ex_ct_row", "Chest Supported T-Bar Row", [[42.5, 10]], [[40, 10]])], { prExerciseIds: ["ex_ct_row"] }));
    expect(hs.map((h) => h.kind)).not.toContain("beat_last");
  });

  it("technique sets and warm-ups don't count as beating last time", () => {
    const e = ex("ex_x", "X", [], [[50, 8]]);
    e.sets = [set("ex_x", 0, 60, 12, "restpause"), set("ex_x", 1, 30, 20, "warmup")];
    const hs = sessionHighlights(base([e], { goals: [], week: null }));
    expect(hs.map((h) => h.kind)).not.toContain("beat_last");
  });

  it("pull-ups compare reps only", () => {
    const hs = sessionHighlights(base([ex("ex_pullup", "Pull Up", [[0, 10], [0, 8]], [[0, 9], [0, 8]], { repsOnly: true })], { goals: [], week: null }));
    expect(hs[0]).toMatchObject({ kind: "beat_last", detail: "10 reps, last time 9 reps." });
  });
});

describe("projection", () => {
  const pts = [{ date: "2026-08-01", loadKg: 100, reps: 8 }, { date: "2026-10-01", loadKg: 110, reps: 8 }, { date: "2026-12-01", loadKg: 120, reps: 8 }];
  it("never faster than 1% a week on the estimated max", () => {
    // trend here is ~4kg a week; capped at ~1.5kg a week
    const p = projectToTarget(pts, 140, 8, "2026-12-05")!;
    expect(p.weeks).toBeGreaterThanOrEqual(Math.ceil((140 - 120) * 1.2667 / (120 * 1.2667 * 0.01)) - 1);
  });
  it("no projection from a flat or falling trend, or too few weeks", () => {
    expect(projectToTarget([...pts].reverse().map((p, i) => ({ ...p, date: pts[i]!.date })), 140, 8, "2026-12-05")).toBeNull();
    expect(projectToTarget(pts.slice(1), 140, 8, "2026-12-05")).toBeNull();
  });
  it("nothing past a year out", () => {
    expect(projectToTarget(pts, 300, 8, "2026-12-05")).toBeNull();
  });
});
