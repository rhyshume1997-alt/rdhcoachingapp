import { describe, expect, it } from "vitest";
import { e1rm, explainE1rm, improvementPct, liftsProblem, rankBoard, resultProblem, testWindow } from "../coaching/strength-test";

describe("strength test", () => {
  it("works out an estimated one rep max", () => {
    expect(e1rm(100, 1)).toBe(100);
    expect(e1rm(100, 5)).toBe(116.7);
    expect(e1rm(100, 5, "brzycki")).toBe(112.5);
    expect(e1rm(60, 10)).toBe(80);
  });
  it("shows the working", () => {
    expect(explainE1rm(100, 5)).toBe("100 kg × 5 reps, Epley: 100 × (1 + 5 ÷ 30) = 116.7 kg");
    expect(explainE1rm(140, 1)).toContain("one rep max");
  });
  it("checks a result", () => {
    expect(resultProblem(100, 5)).toBeNull();
    expect(resultProblem(0, 5)).not.toBeNull();
    expect(resultProblem(100, 11)).toMatch(/10 reps/);
    expect(resultProblem(100, 2.5)).not.toBeNull();
  });
  it("needs 2 or 3 different lifts", () => {
    expect(liftsProblem(["Squat"])).toMatch(/2/);
    expect(liftsProblem(["Squat", "Bench press"])).toBeNull();
    expect(liftsProblem(["Squat", "Bench press", "Deadlift", "Row"])).toMatch(/3/);
    expect(liftsProblem(["Squat", "squat"])).toMatch(/different/);
  });
  it("knows the window", () => {
    const f = (t: string) => testWindow("2027-02-08", "2027-04-04", t);
    expect(f("2027-02-07")).toBe("before");
    expect(f("2027-02-08")).toBe("week1");
    expect(f("2027-02-14")).toBe("week1");
    expect(f("2027-02-15")).toBe("between");
    expect(f("2027-03-28")).toBe("between");
    expect(f("2027-03-29")).toBe("week8");
    expect(f("2027-04-04")).toBe("week8");
    expect(f("2027-04-05")).toBe("over");
  });
  it("percent improvement, and a beginner can win", () => {
    expect(improvementPct(50, 65)).toBe(30);
    expect(improvementPct(200, 210)).toBe(5);
    expect(improvementPct(0, 10)).toBeNull();
  });
  it("ranks by percent, names only for opt-ins, ties share a rank", () => {
    const r = rankBoard([
      { who: 1, pct: 5, name: null, isMe: false },
      { who: 2, pct: 30, name: "Jess", isMe: false },
      { who: 3, pct: 30, name: null, isMe: true },
      { who: 4, pct: 12, name: null, isMe: false },
    ]);
    expect(r.map((x) => [x.rank, x.label])).toEqual([[1, "Jess"], [1, "You"], [3, "Anonymous"], [4, "Anonymous"]]);
  });
});
