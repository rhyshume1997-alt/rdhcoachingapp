import { describe, expect, it } from "vitest";
import { journey, journeyTarget, periods, stageProgress } from "../engagement/journey";

describe("The Journey", () => {
  it("waits for the final day to finish, then uses four-week blocks", () => {
    const weeks = (today: string) => periods("2026-01-01", today).closed.filter(x => x.kind === "Week");
    expect(weeks("2026-01-07")).toEqual([]);
    expect(weeks("2026-01-08")[0]?.title).toBe("Week 1");
    expect(weeks("2026-01-28")).toHaveLength(1);
    expect(weeks("2026-04-23").map(x => x.title)).toEqual(["Week 16", "Week 12", "Week 8", "Week 4", "Week 1"]);
    expect(weeks("2026-02-26")[0]).toMatchObject({ from: "2026-01-29", to: "2026-02-25" });
  });

  it("keeps the short first calendar month and handles 29 February anniversaries", () => {
    const all = periods("2024-02-29", "2025-02-28").closed;
    expect(all.find(x => x.title === "February 2024")).toMatchObject({ from: "2024-02-29", to: "2024-02-29" });
    expect(all.find(x => x.title === "Year 1")).toMatchObject({ from: "2024-02-29", to: "2025-02-27" });
    expect(all.filter(x => x.kind === "Six months")).toHaveLength(2);
    expect(periods("2025-08-31", "2026-02-28").closed.find(x => x.kind === "Six months")?.to).toBe("2026-02-27");
  });

  it("summarises just the client's completed period and omits blank recaps", () => {
    const info = journey({ today: "2026-03-02", startedOn: "2026-01-01", stages: [], planned: 2,
      trainedDays: ["2026-01-02", "2026-01-02", "2026-01-03", "2026-01-04"],
      habits: [{ date: "2026-01-03", done: 3 }, { date: "2026-02-01", done: 0 }],
      records: [{ date: "2026-01-08", name: "Press" }], checkins: ["2025-12-31", "2026-01-07", "2026-03-01"] });
    expect(info.recaps.find(r => r.title === "Week 1")).toMatchObject({ training: 2, habits: 1, records: 0, checkins: 1 });
    expect(info.recaps.find(r => r.title === "January 2026")?.highlight).toBe("Press");
    expect(info.recaps.some(r => r.title === "February 2026")).toBe(false);
  });

  it("separates time elapsed from target strength", () => {
    const stage = { startsOn: "2026-01-01", weeks: 4, title: "Build", goal: "Press" };
    expect(stageProgress(stage, "2025-12-31").percent).toBe(0);
    expect(stageProgress(stage, "2026-01-15")).toMatchObject({ percent: 50, week: 3, remaining: 14 });
    expect(stageProgress(stage, "2026-01-29").percent).toBe(100);
    const goal = { id: "a", label: "Press 100", targetKg: 100, reps: 5, exerciseId: "p" };
    expect(journeyTarget([goal], {}, "2026-01-15")).toBeUndefined();
    const lift = (kg: number) => ({ p: { exerciseId: "p", name: "Press", points: [{ date: "2026-01-01", loadKg: 60, reps: 5 }, { date: "2026-01-02", loadKg: kg, reps: 5 }] } });
    expect(journeyTarget([goal], lift(80), "2026-01-15")?.percent).toBe(50);
    expect(journeyTarget([goal], lift(100), "2026-01-15")?.percent).toBe(100);
  });
});
