import { describe, expect, it } from "vitest";
import { sessionVolume } from "../training/volume";
import { bestsFromHistory, detectRecords, estimateOneRepMax, applyToBests } from "../training/records";
import type { ExerciseRef, LoggedSet } from "../training/types";

const ex = (id: string, loading: ExerciseRef["loading"], extra: Partial<ExerciseRef> = {}): ExerciseRef => ({ id, name: id, loading, ...extra });
const EX: Record<string, ExerciseRef> = {
  bench: ex("bench", "bilateral_total"),
  dbpress: ex("dbpress", "per_hand_pair"),
  row: ex("row", "unilateral_per_side"),
  pullup: ex("pullup", "bodyweight", { bodyweightFraction: 1 }),
  assisted: ex("assisted", "assisted"),
  legpress: ex("legpress", "plate_loaded_per_side"),
};
let n = 0;
const set = (exerciseId: string, loadKg: number | null, reps: number | null, type: LoggedSet["type"] = "straight", done = true): LoggedSet => ({
  id: `s${++n}`, exerciseId, setIndex: n, type, loadKg, reps, completedAt: done ? "2026-12-05T10:00:00Z" : null,
});

describe("session volume", () => {
  it("counts loading conventions correctly and never counts warm ups", () => {
    const r = sessionVolume([
      set("bench", 60, 10, "warmup"),
      set("bench", 100, 5, "top"), // 500
      set("dbpress", 30, 10), // 30*2*10 = 600
      set("row", 40, 10), // 40*10*2 = 800
    ], EX);
    expect(r.totalKg).toBe(1900);
    expect(r.excluded.find((e) => e.reason === "warmup")).toBeTruthy();
  });

  it("does not invent bodyweight volume when bodyweight is unknown", () => {
    const r = sessionVolume([set("pullup", 0, 10), set("bench", 100, 5)], EX);
    expect(r.totalKg).toBe(500);
    expect(r.uncountedWorkingSets).toBe(1);
  });

  it("uses bodyweight when known, and subtracts assistance", () => {
    const r = sessionVolume([set("pullup", 10, 5), set("assisted", 30, 10)], EX, { bodyweightKg: 80 });
    expect(r.totalKg).toBe((80 + 10) * 5 + (80 - 30) * 10);
  });

  it("marks plate loaded machine volume as a floor value", () => {
    const r = sessionVolume([set("legpress", 100, 10)], EX);
    expect(r.totalKg).toBe(2000);
    expect(r.hasFloorValues).toBe(true);
  });

  it("ignores incomplete sets", () => {
    expect(sessionVolume([set("bench", 100, 5, "top", false)], EX).totalKg).toBe(0);
  });
});

describe("personal records", () => {
  const history = [set("bench", 100, 5, "top"), set("bench", 90, 8, "backoff"), set("bench", 110, 1, "warmup")];
  const bests = bestsFromHistory(history, EX.bench!);

  it("ignores warm ups in history", () => {
    expect(bests.heaviest).toBe(100);
  });

  it("detects heaviest, e1rm and rep records", () => {
    const recs = detectRecords(set("bench", 102.5, 5, "top"), EX.bench!, bests);
    expect(recs.map((r) => r.kind).sort()).toEqual(["e1rm", "heaviest"]);
    const reps = detectRecords(set("bench", 90, 9, "backoff"), EX.bench!, bests);
    expect(reps.map((r) => r.kind)).toContain("reps_at_load");
  });

  it("does not award a rep PR when more reps were done at a heavier load", () => {
    const recs = detectRecords(set("bench", 80, 7), EX.bench!, bests);
    expect(recs.find((r) => r.kind === "reps_at_load")).toBeUndefined();
  });

  it("never reports a record without a baseline", () => {
    expect(detectRecords(set("dbpress", 40, 10), EX.dbpress!, bestsFromHistory([], EX.dbpress!))).toEqual([]);
  });

  it("does not use high rep sets for e1rm", () => {
    const recs = detectRecords(set("bench", 70, 20), EX.bench!, bests);
    expect(recs.find((r) => r.kind === "e1rm")).toBeUndefined();
  });

  it("does not repeat a record once applied to running bests", () => {
    const s = set("bench", 105, 5, "top");
    const after = applyToBests(bests, s, EX.bench!);
    expect(detectRecords({ ...s, id: "again" }, EX.bench!, after)).toEqual([]);
  });

  it("epley", () => {
    expect(estimateOneRepMax(100, 1)).toBe(100);
    expect(estimateOneRepMax(100, 5)).toBeCloseTo(116.67, 1);
  });
});

import { suggestNext } from "../training/progression";
describe("double progression suggestion", () => {
  const range = { repsMin: 6, repsMax: 8 };
  it("adds load at the top of the range", () => {
    expect(suggestNext({ loadKg: 80, reps: 8 }, range, 2.5)).toEqual({ loadKg: 82.5, reps: 6, reason: "add_load" });
  });
  it("adds a rep inside the range", () => {
    expect(suggestNext({ loadKg: 80, reps: 7 }, range, 2.5)).toEqual({ loadKg: 80, reps: 8, reason: "add_rep" });
  });
  it("repeats below the range and returns null with no history", () => {
    expect(suggestNext({ loadKg: 80, reps: 4 }, range, 2.5)?.reason).toBe("repeat");
    expect(suggestNext(null, range, 2.5)).toBeNull();
  });
});
