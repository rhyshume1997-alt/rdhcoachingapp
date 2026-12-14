import { describe, expect, it } from "vitest";
import { habitBoxText, habitStep, parseHabitNumber, stepHabit } from "../coaching/habit-step";
import { recentFoods, recentLabel, type RecentRow } from "../nutrition/recent-foods";

describe("habit steps", () => {
  it("picks a step that suits the unit", () => {
    expect(habitStep({ unit: "kg" })).toBe(0.1);
    expect(habitStep({ unit: "KG" })).toBe(0.1);
    expect(habitStep({ unit: "steps", target: 10000 })).toBe(500);
    expect(habitStep({ unit: "litres" })).toBe(0.25);
    expect(habitStep({ unit: "hours" })).toBe(0.5);
  });

  it("falls back on the size of the target, then 1", () => {
    expect(habitStep({ unit: "things", target: 8000 })).toBe(500);
    expect(habitStep({ unit: "things", target: 120 })).toBe(5);
    expect(habitStep({})).toBe(1);
  });

  it("steps by a tenth of a kilo without floating-point crumbs", () => {
    expect(stepHabit(82.4, 1, 0.1)).toBe(82.5);
    expect(stepHabit(82.4, -1, 0.1)).toBe(82.3);
    expect(stepHabit(0.3, -1, 0.1)).toBe(0.2);
    expect(stepHabit(7340, 1, 500)).toBe(7840);
  });

  it("starts an empty box from the last number written, then nothing", () => {
    expect(stepHabit(null, 1, 0.1, 80)).toBe(80.1);
    expect(stepHabit(null, 1, 500)).toBe(500);
    expect(stepHabit(null, -1, 500)).toBe(0);
  });

  it("never goes below 0 or above the most a habit takes", () => {
    expect(stepHabit(200, -1, 500)).toBe(0);
    expect(stepHabit(99_900, 1, 500)).toBe(100_000);
  });

  it("reads the box and writes it back the same", () => {
    expect(parseHabitNumber(" 10,000 ")).toBe(10000);
    expect(parseHabitNumber("")).toBeNull();
    expect(parseHabitNumber("abc")).toBeNaN();
    expect(habitBoxText(82.4)).toBe("82.4");
    expect(habitBoxText(82)).toBe("82");
    expect(habitBoxText(null)).toBe("");
  });
});

describe("recent scans", () => {
  const row = (code: string, at: string, amount: number | string = 100, name = `Food ${code}`): RecentRow => ({ code, name, amount, unit: "g", at });

  it("keeps one per barcode, the newest, newest first", () => {
    const out = recentFoods([row("111", "2026-12-01T08:00:00Z", 100), row("222", "2026-12-03T08:00:00Z"), row("111", "2026-12-04T08:00:00Z", 150)]);
    expect(out.map((f) => f.code)).toEqual(["111", "222"]);
    expect(out[0]!.amount).toBe(150);
  });

  it("stops at six", () => {
    const rows = Array.from({ length: 9 }, (_, i) => row(String(10000000 + i), `2026-12-0${i + 1}T08:00:00Z`));
    expect(recentFoods(rows)).toHaveLength(6);
    expect(recentFoods(rows)[0]!.code).toBe("10000008");
  });

  it("leaves out rows without a barcode, a name or an amount", () => {
    expect(recentFoods([{ code: null, name: "x", amount: 1, unit: "g", at: "2026-12-01" }, { code: "333", name: null, amount: 1, unit: "g", at: "2026-12-01" }, { code: "444", name: "y", amount: null, unit: "g", at: "2026-12-01" }])).toEqual([]);
  });

  it("reads amounts that come back from Postgres as text", () => {
    expect(recentFoods([row("555", "2026-12-01", "30")])[0]!.amount).toBe(30);
  });

  it("labels a chip with the food and how much", () => {
    expect(recentLabel({ name: "Greek yoghurt", amount: 150, unit: "g" })).toBe("Greek yoghurt · 150g");
  });
});
