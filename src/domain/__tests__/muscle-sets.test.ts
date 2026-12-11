import { describe, expect, it } from "vitest";
import { workingSet, type ProgrammeBody } from "../coaching/programme";
import { DEFAULT_RANGE, DEFAULT_RANGES, doneSets, plannedSets, rangeProblem, rate, setsText, volumeRows, type MuscleInfo } from "../training/muscle-sets";

const LIB: Record<string, MuscleInfo> = {
  incline: { primary: ["upper_chest"], secondary: ["front_delts", "triceps"] },
  row: { primary: ["upper_back", "lats"], secondary: ["biceps"] },
  curl: { primary: ["biceps"] },
};
const lib = (id: string) => LIB[id];

describe("weekly sets per muscle", () => {
  it("counts working sets, never warm-ups, with secondary muscles at half", () => {
    const p: ProgrammeBody = {
      name: "P", timeFit: { allowed: [], minMinutes: 30 },
      workouts: [
        { title: "A", exercises: [
          { exerciseId: "incline", sets: [{ type: "warmup", repsMin: 8, repsMax: 8 }, { type: "top", repsMin: 5, repsMax: 6 }, { type: "backoff", repsMin: 8, repsMax: 10 }, workingSet()] },
          { exerciseId: "row", sets: [workingSet(), workingSet(), { type: "drop", repsMin: 10, repsMax: 12 }] },
        ] },
        { title: "B", exercises: [{ exerciseId: "curl", sets: [workingSet(), workingSet()] }, { exerciseId: "not-in-library", sets: [workingSet()] }] },
      ],
    };
    expect(plannedSets(p, lib)).toEqual({ upper_chest: 3, front_delts: 1.5, triceps: 1.5, upper_back: 3, lats: 3, biceps: 3.5 });
  });

  it("counts logged sets by the exercise actually done, a technique row as one set, and only sets ticked off", () => {
    const sets = [
      { exerciseId: "row", type: "warmup", done: true },
      { exerciseId: "row", type: "working", done: true },
      { exerciseId: "row", type: "restpause", done: true },
      { exerciseId: "row", type: "cluster", done: true },
      { exerciseId: "row", type: "working", done: false },
      // swapped: the curl was done in place of something else, so the curl counts
      { exerciseId: "curl", type: "working", done: true },
    ];
    expect(doneSets(sets, lib)).toEqual({ upper_back: 3, lats: 3, biceps: 2.5 });
    expect(doneSets([{ exerciseId: "curl", type: "working", n: 4 }], lib)).toEqual({ biceps: 4 });
  });

  it("rates the edges of the starting ranges: red under 6, amber 6–9, green 10–20, amber 21–25, red over 25", () => {
    const at = (n: number) => rate(n, DEFAULT_RANGE).rag;
    expect([5, 5.5, 6, 9, 9.5, 10, 20, 20.5, 21, 25, 25.5, 26].map(at)).toEqual(
      ["red", "red", "amber", "amber", "amber", "green", "green", "amber", "amber", "amber", "red", "red"]);
    expect([3, 7, 15, 23, 30].map((n) => rate(n, DEFAULT_RANGE).word)).toEqual(["Low", "Bit low", "Good", "Bit high", "High"]);
  });

  it("shows a muscle on no sets as not trained, unless Rhys wants it trained", () => {
    expect(rate(0, DEFAULT_RANGE)).toEqual({ rag: "none", word: "Not trained" });
    expect(rate(0, { ...DEFAULT_RANGE, mustTrain: true })).toEqual({ rag: "red", word: "Low" });
    const rows = volumeRows({ biceps: 12 }, { all: DEFAULT_RANGE, muscles: { calves: { ...DEFAULT_RANGE, mustTrain: true } } });
    expect(rows.slice(0, 2).map((r) => [r.muscle, r.rating.word])).toEqual([["calves", "Low"], ["biceps", "Good"]]);
    expect(rows.find((r) => r.muscle === "quads")!.rating.rag).toBe("none");
    expect(volumeRows({}, DEFAULT_RANGES).every((r) => r.rating.rag === "none")).toBe(true);
  });

  it("checks Rhys's ranges run in order", () => {
    expect(rangeProblem(DEFAULT_RANGE)).toBeNull();
    expect(rangeProblem({ ...DEFAULT_RANGE, greenMin: 22 })).toMatch(/at least/);
    expect(rangeProblem({ ...DEFAULT_RANGE, redAbove: 61 })).toMatch(/0 to 60/);
    expect(setsText(3.5)).toBe("3.5");
    expect(setsText(4)).toBe("4");
  });
});
