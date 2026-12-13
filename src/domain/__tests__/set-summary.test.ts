import { describe, expect, it } from "vitest";
import { restWords, summariseSets } from "@/domain/training/set-summary";

const s = (type: "warmup" | "straight" | "top" | "backoff", repsMin: number, repsMax: number, restSeconds?: number) => ({ type, repsMin, repsMax, restSeconds });

describe("summariseSets", () => {
  it("counts each kind in the order they're done, and reads reps and rest off the working sets", () => {
    const r = summariseSets([s("warmup", 10, 10, 60), s("straight", 8, 10, 120), s("straight", 8, 10, 120), s("straight", 8, 10, 120)]);
    expect(r.kinds.map((k) => k.text)).toEqual(["1 warm-up", "3 working sets"]);
    expect(r.reps).toBe("8–10 reps");
    expect(r.rest).toBe("2 min rest");
  });

  it("puts a top set before the back-offs and covers the full rep range", () => {
    const r = summariseSets([s("backoff", 6, 8), s("top", 4, 6, 180), s("backoff", 6, 8)]);
    expect(r.kinds.map((k) => k.text)).toEqual(["1 top set", "2 back-off sets"]);
    expect(r.reps).toBe("4–8 reps");
    expect(r.rest).toBe("3 min rest");
  });

  it("says nothing it doesn't know", () => {
    const r = summariseSets([s("warmup", 10, 10)]);
    expect(r.reps).toBeNull();
    expect(r.rest).toBeNull();
    expect(summariseSets([s("straight", 5, 5)]).reps).toBe("5 reps");
    expect(summariseSets([s("straight", 1, 1)]).reps).toBe("1 rep");
  });
});

describe("restWords", () => {
  it("uses minutes when it's clean, seconds otherwise", () => {
    expect(restWords(120)).toBe("2 min");
    expect(restWords(90)).toBe("90 sec");
    expect(restWords(150)).toBe("2.5 min");
    expect(restWords(45)).toBe("45 sec");
    expect(restWords(75)).toBe("75 sec");
  });
});
