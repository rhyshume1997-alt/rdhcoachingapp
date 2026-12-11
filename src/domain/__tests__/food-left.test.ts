import { describe, expect, it } from "vitest";
import { bar, bars, canSwitchDay, dayTypeFor, eatenFrom, entryProblems, kcalOf, toEntry, type Targets } from "@/domain/nutrition/food-left";

const T: Targets = { training: { proteinG: 160, carbsG: 250, fatG: 70, daysPerWeek: 4 }, rest: { proteinG: 160, carbsG: 180, fatG: 70, daysPerWeek: 3 } };

describe("what's left", () => {
  it("starts full at the target and drains as entries stack", () => {
    const e = eatenFrom([toEntry({ kind: "macros", proteinG: 40, carbsG: 60, fatG: 20 }), toEntry({ kind: "kcal", kcal: 300 })]);
    expect(e).toEqual({ kcal: 40 * 4 + 60 * 4 + 20 * 9 + 300, proteinG: 40, carbsG: 60, fatG: 20 });
    const [k, p, c, f] = bars(T.training, e);
    expect(k!.target).toBe(2270);
    expect(k!.left).toBe(2270 - 880);
    expect(k!.text).toBe("1,390 kcal left");
    expect(p!.text).toBe("120g protein left");
    expect(c!.text).toBe("190g carbs left");
    expect(f!.text).toBe("50g fat left");
    expect(k!.fill).toBeCloseTo(1390 / 2270);
  });

  it("works calories out from macros with 4/4/9, and keeps calories-only entries out of the macros", () => {
    expect(kcalOf(10, 10, 10)).toBe(170);
    expect(toEntry({ kind: "macros", proteinG: 30 })).toEqual({ kind: "macros", proteinG: 30, carbsG: 0, fatG: 0, kcal: 120 });
    expect(toEntry({ kind: "kcal", kcal: 450 })).toEqual({ kind: "kcal", proteinG: null, carbsG: null, fatG: null, kcal: 450 });
  });

  it("is full with nothing eaten and empty at the target", () => {
    expect(bar("kcal", 2000, 0)).toMatchObject({ fill: 1, text: "2,000 kcal left", tone: "left" });
    expect(bar("kcal", 2000, 2000)).toMatchObject({ fill: 0, left: 0, text: "On target", tone: "on" });
  });
});

describe("over and under", () => {
  it("says over calmly, once", () => {
    expect(bar("kcal", 2000, 2120)).toMatchObject({ tone: "over", over: 120, text: "Over by 120 kcal", fill: 0 });
    expect(bar("carbs", 200, 215)).toMatchObject({ tone: "over", text: "Over by 15g carbs" });
    expect(bar("fat", 70, 71).text).toBe("Over by 1g fat");
  });

  it("never says anything negative about protein past its target", () => {
    const b = bar("protein", 160, 210);
    expect(b.tone).toBe("on");
    expect(b.text).toBe("On target");
    expect(b.over).toBe(0);
  });

  it("never praises eating less: under target is just what's left, however far under", () => {
    for (const eaten of [0, 100, 900, 1500, 1999]) {
      const b = bar("kcal", 2000, eaten);
      expect(b.tone).toBe("left");
      expect(b.text).toMatch(/^[\d,]+ kcal left$/);
      expect(b.text).not.toMatch(/great|well done|nice|good|amazing|under|deficit|!/i);
    }
  });
});

describe("day type", () => {
  const base = { targets: T, weekday: 3, trainingDays: [1, 3, 5], trainedToday: false };
  it("uses the training target on a picked training day, rest otherwise", () => {
    expect(dayTypeFor(base)).toBe("training");
    expect(dayTypeFor({ ...base, weekday: 2 })).toBe("rest");
  });
  it("makes it a training day once a session's done or under way", () => {
    expect(dayTypeFor({ ...base, weekday: 2, trainedToday: true })).toBe("training");
  });
  it("defaults to the training target when no days are picked", () => {
    expect(dayTypeFor({ ...base, trainingDays: [] })).toBe("training");
  });
  it("uses the only day type Rhys set", () => {
    expect(dayTypeFor({ ...base, targets: { ...T, rest: { ...T.rest, daysPerWeek: 0 } }, weekday: 2 })).toBe("training");
    expect(dayTypeFor({ ...base, targets: { ...T, training: { ...T.training, daysPerWeek: 0 } } })).toBe("rest");
  });
  it("lets the client switch only when Rhys set both", () => {
    expect(canSwitchDay(T)).toBe(true);
    expect(canSwitchDay({ ...T, rest: { ...T.rest, daysPerWeek: 0 } })).toBe(false);
  });
});

describe("entry checks", () => {
  it("takes whole grams or whole calories only", () => {
    expect(entryProblems({ kind: "macros", proteinG: 30 })).toBeNull();
    expect(entryProblems({ kind: "macros" })).toMatch(/Add some/);
    expect(entryProblems({ kind: "macros", proteinG: 0, carbsG: 0, fatG: 0 })).toMatch(/Add some/);
    expect(entryProblems({ kind: "macros", proteinG: -1 })).toMatch(/whole grams/);
    expect(entryProblems({ kind: "macros", proteinG: 2.5 })).toMatch(/whole grams/);
    expect(entryProblems({ kind: "macros", fatG: 2001 })).toMatch(/whole grams/);
    expect(entryProblems({ kind: "kcal", kcal: 450 })).toBeNull();
    expect(entryProblems({ kind: "kcal", kcal: 0 })).toMatch(/Calories/);
    expect(entryProblems({ kind: "kcal", kcal: 10001 })).toMatch(/Calories/);
  });
});
