import { describe, expect, it } from "vitest";
import { canEditHabitDay, habitEditableDays, nextHabitDay } from "../coaching/habit-days";

describe("habit days", () => {
  it("lets a client edit today and the two days before, oldest first", () => {
    expect(habitEditableDays("2026-12-16")).toEqual(["2026-12-14", "2026-12-15", "2026-12-16"]);
    expect(habitEditableDays("2027-01-01")).toEqual(["2026-12-30", "2026-12-31", "2027-01-01"]);
  });

  it("closes older days and any day after today", () => {
    expect(canEditHabitDay("2026-12-16", "2026-12-14")).toBe(true);
    expect(canEditHabitDay("2026-12-16", "2026-12-13")).toBe(false);
    expect(canEditHabitDay("2026-12-16", "2026-12-17")).toBe(false);
    expect(canEditHabitDay("2026-12-16", "nonsense")).toBe(false);
  });

  it("moves on to the next day after completing, and stays on today", () => {
    expect(nextHabitDay("2026-12-16", "2026-12-14")).toBe("2026-12-15");
    expect(nextHabitDay("2026-12-16", "2026-12-15")).toBe("2026-12-16");
    expect(nextHabitDay("2026-12-16", "2026-12-16")).toBe("2026-12-16");
  });
});
