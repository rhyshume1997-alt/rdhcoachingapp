import { describe, expect, it } from "vitest";
import { alignHistory, musclesLabel, pickCandidates, swapOptions, techniquesInUse, type LibraryExercise } from "../training/swaps";
import type { SetPrescription } from "../training/types";
import { DEFAULT_SWAP_RULES, LIBRARY, LIBRARY_LIST, lib } from "@/prototype/library";

const names = (xs: { ex: LibraryExercise }[]) => xs.map((x) => x.ex.name);

describe("exercise swaps", () => {
  it("squat rack taken: Rhys's picks first, in order, then other squats", () => {
    const opts = swapOptions(lib("ex_back_squat"), LIBRARY, DEFAULT_SWAP_RULES.ex_back_squat);
    expect(names(opts).slice(0, 3)).toEqual(["Hack Squat", "Pendulum Squat", "45° Leg Press"]);
    expect(opts.slice(0, 3).every((o) => o.source === "rhys")).toBe(true);
    const rest = names(opts.slice(3));
    expect(rest).toEqual(expect.arrayContaining(["Belt Squat", "Smith Squat", "Goblet Squat"]));
    expect(opts.slice(3).every((o) => o.source === "match")).toBe(true);
  });

  it("never suggests something that hits different muscles", () => {
    for (const ex of LIBRARY_LIST) {
      for (const o of swapOptions(ex, LIBRARY, { picks: [], matches: true })) {
        expect(o.ex.primary.some((m) => ex.primary.includes(m)), `${ex.name} -> ${o.ex.name}`).toBe(true);
        expect(o.ex.movement).toBe(ex.movement);
      }
    }
  });

  it("leaves out matches on the same kit, because that's the thing that's taken", () => {
    const smith = swapOptions(lib("ex_incline_smith"), LIBRARY, { picks: [], matches: true });
    expect(smith.every((o) => o.ex.kit !== "smith")).toBe(true);
    // but Rhys's own picks always show (a gym can have more than one cable)
    const rope = swapOptions(lib("ex_rope_pushdown"), LIBRARY, DEFAULT_SWAP_RULES.ex_rope_pushdown);
    expect(names(rope)[0]).toBe("Straight Bar Pushdown");
    expect(names(rope)).not.toContain("Rope Pushdown");
  });

  it("Rhys can turn suggestions off and only allow picks", () => {
    expect(names(swapOptions(lib("ex_pullup"), LIBRARY, DEFAULT_SWAP_RULES.ex_pullup))).toEqual(["Lat Pulldown", "Assisted Pull-up"]);
  });

  it("with rest-pause on the sets left, only offers exercises Rhys allows it on", () => {
    const needs = techniquesInUse([{ type: "restpause", repsMin: 8, repsMax: 10, technique: { kind: "restpause", miniSets: 2, pauseSeconds: 15 } }]);
    expect(needs).toEqual(["rest_pause"]);
    const opts = swapOptions(lib("ex_ct_row"), LIBRARY, DEFAULT_SWAP_RULES.ex_ct_row, { needs });
    expect(names(opts)).not.toContain("Chest Supported DB Row");
    expect(names(opts)).toContain("Seated Cable Row");
    expect(opts.every((o) => o.ex.techniques?.includes("rest_pause"))).toBe(true);
  });

  it("picks Rhys can add hit the same muscles, same movement first", () => {
    const c = pickCandidates(lib("ex_back_squat"), LIBRARY, ["ex_hack_squat"]);
    expect(c.map((x) => x.id)).not.toContain("ex_hack_squat");
    expect(c.map((x) => x.id)).toContain("ex_bss"); // a lunge, but it hits quads and glutes
    expect(c.map((x) => x.id)).not.toContain("ex_cable_lateral");
    expect(c.findIndex((x) => x.movement !== "squat")).toBeGreaterThan(c.findIndex((x) => x.movement === "squat"));
  });

  it("lines up last time's working sets with today's, warm-ups get nothing", () => {
    const today: SetPrescription[] = [
      { type: "warmup", repsMin: 8, repsMax: 8 }, { type: "top", repsMin: 6, repsMax: 8 },
      { type: "backoff", repsMin: 8, repsMax: 10 }, { type: "backoff", repsMin: 8, repsMax: 10 }, { type: "backoff", repsMin: 8, repsMax: 10 },
    ];
    const got = alignHistory(today, [{ loadKg: 32, reps: 9 }, { loadKg: 28, reps: 10 }]);
    expect(got).toEqual([undefined, { loadKg: 32, reps: 9 }, { loadKg: 28, reps: 10 }, { loadKg: 28, reps: 10 }, { loadKg: 28, reps: 10 }]);
    expect(alignHistory(today, [])).toEqual([undefined, undefined, undefined, undefined, undefined]);
  });

  it("every pick Rhys has set exists and isn't the exercise itself", () => {
    for (const [id, rule] of Object.entries(DEFAULT_SWAP_RULES)) {
      expect(LIBRARY[id]).toBeDefined();
      for (const p of rule.picks) { expect(LIBRARY[p], p).toBeDefined(); expect(p).not.toBe(id); }
    }
  });

  it("muscle labels read like a person wrote them", () => {
    expect(musclesLabel(lib("ex_incline_smith"))).toBe("Upper chest · front delts · triceps");
  });
});
