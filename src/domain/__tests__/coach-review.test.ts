import { describe, expect, it } from "vitest";
import { numberChange, previousLabel } from "../coaching/checkin-review";
import { chunkText, summariseSets, type LoggedSetLite } from "../training/log-summary";
import { daysBetween, fmtDate } from "@/lib/dates";

describe("check-in number changes", () => {
  it("only compares two real numbers", () => {
    expect(numberChange(82.4, 82.8)).toBe("−0.4");
    expect(numberChange("83", 82)).toBe("+1");
    expect(numberChange(7, 7)).toBe("same");
    expect(numberChange(7, undefined)).toBeNull();
    expect(numberChange(null, 7)).toBeNull();
    expect(numberChange("", 7)).toBeNull();
    expect(numberChange("lots", 7)).toBeNull();
  });
  it("keeps the precision of the answers, without float noise", () => {
    expect(numberChange(80.15, 80)).toBe("+0.15");
    expect(numberChange(0.3, 0.1)).toBe("+0.2");
  });
  it("says last week only when it was 7 days before", () => {
    expect(previousLabel("2026-12-13", "2026-12-06")).toBe("last week");
    expect(previousLabel("2026-12-13", "2026-11-29")).toBeNull();
  });
});

describe("training log lines", () => {
  const set = (exercise: string, loadKg: number, reps: number, p: Partial<LoggedSetLite> = {}): LoggedSetLite => ({ exercise, swappedFrom: null, type: "working", loadKg, reps, rir: null, done: true, ...p });
  it("groups sets by exercise and runs of the same load", () => {
    const lines = summariseSets([
      set("Incline Barbell Press", 40, 8), set("Incline Barbell Press", 40, 8), set("Incline Barbell Press", 40, 8),
      set("Seated Cable Row", 50, 10), set("Seated Cable Row", 45, 12),
    ]);
    expect(lines.map((l) => `${l.exercise} ${l.chunks.map(chunkText).join(" · ")}`)).toEqual([
      "Incline Barbell Press 40kg × 8, 8, 8",
      "Seated Cable Row 50kg × 10 · 45kg × 12",
    ]);
    expect(lines[0]!.sets).toBe(3);
  });
  it("leaves out sets not done and names set types other than working", () => {
    const lines = summariseSets([set("Squat", 20, 10, { type: "warmup" }), set("Squat", 100, 5), set("Squat", 100, 5, { done: false })]);
    expect(lines[0]!.chunks.map(chunkText)).toEqual(["warm-up 20kg × 10", "100kg × 5"]);
    expect(lines[0]!.sets).toBe(2);
  });
  it("keeps a swap on its own line, under the exercise actually done", () => {
    const lines = summariseSets([set("Leg Press", 120, 10, { swappedFrom: "Hack Squat" }), set("Leg Press", 120, 10)]);
    expect(lines).toHaveLength(2);
    expect(lines[0]!.swappedFrom).toBe("Hack Squat");
  });
});

describe("dates on Rhys's side", () => {
  it("never shows ISO", () => {
    expect(fmtDate("2026-12-13")).toBe("13 Dec");
    expect(fmtDate("2026-12-13", "day")).toBe("Sun 13 Dec");
    expect(fmtDate("2026-12-13", "year")).toBe("13 Dec 2026");
    expect(fmtDate("2026-12-13", "long")).toBe("Sunday 13 December");
    expect(fmtDate("2026-06-01T23:30:00Z", "short")).toBe("2 Jun"); // London is an hour ahead in summer
    expect(fmtDate(null)).toBe("");
  });
  it("counts London days", () => {
    expect(daysBetween("2026-12-06", "2026-12-13")).toBe(7);
    expect(daysBetween("2026-06-01T23:30:00Z", "2026-06-02")).toBe(0);
  });
});
