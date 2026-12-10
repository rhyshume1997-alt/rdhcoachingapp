import { describe, expect, it } from "vitest";
import { PIECES, biggestMoment, celebrationFor, momentFromHighlight, type CelebrationMoment } from "@/domain/engagement/celebrations";

const ALL: CelebrationMoment[] = ["pr", "badge", "levelUp", "goalStep", "goalHit", "milestone", "checkIn"];

describe("celebrationFor", () => {
  it("gives a check-in a small burst from one cannon and a thumbs-up", () => {
    const c = celebrationFor("checkIn", { reduced: false });
    expect(c).toMatchObject({ size: "small", cannons: "one", pieces: PIECES.small, mascot: "thumbsUp", flash: false, still: false });
  });

  it("fires both cannons, full size, for a PR, a goal hit and a level-up", () => {
    expect(celebrationFor("pr", { reduced: false })).toMatchObject({ size: "large", cannons: "both", mascot: "fistPump" });
    expect(celebrationFor("goalHit", { reduced: false })).toMatchObject({ size: "large", cannons: "both", mascot: "jump" });
    expect(celebrationFor("levelUp", { reduced: false })).toMatchObject({ size: "large", cannons: "both", mascot: "overhead" });
  });

  it("keeps badges, goal steps and milestones in the middle", () => {
    expect(celebrationFor("badge", { reduced: false })).toMatchObject({ size: "medium", cannons: "both", mascot: "badge" });
    expect(celebrationFor("goalStep", { reduced: false })).toMatchObject({ size: "medium", mascot: null });
    expect(celebrationFor("milestone", { reduced: false })).toMatchObject({ size: "medium", mascot: null });
  });

  it("swaps confetti for a soft flash and the clip for a still under reduced motion", () => {
    for (const m of ALL) {
      const c = celebrationFor(m, { reduced: true });
      expect(c.pieces).toBe(0);
      expect(c.flash).toBe(true);
      expect(c.still).toBe(true);
    }
  });

  it("scales the confetti with the moment", () => {
    expect(PIECES.small).toBeLessThan(PIECES.medium);
    expect(PIECES.medium).toBeLessThan(PIECES.large);
  });
});

describe("biggestMoment", () => {
  it("plays only the biggest when several land together", () => {
    expect(biggestMoment(["badge", "levelUp", "pr"])).toBe("levelUp");
    expect(biggestMoment(["milestone", "pr"])).toBe("pr");
    expect(biggestMoment(["goalStep", "badge"])).toBe("badge");
    expect(biggestMoment(["checkIn"])).toBe("checkIn");
    expect(biggestMoment([])).toBeNull();
  });
});

describe("momentFromHighlight", () => {
  it("celebrates goal hits, goal steps and milestones", () => {
    expect(momentFromHighlight("goal_hit")).toBe("goalHit");
    expect(momentFromHighlight("goal_step")).toBe("goalStep");
    expect(momentFromHighlight("milestone")).toBe("milestone");
  });

  it("never celebrates volume, extra sessions, bodyweight or the rest of the highlights", () => {
    for (const k of ["all_sets", "week", "short_day", "beat_last", "held", "projection", "since_start", "near_best", "volume", "extra_session", "bodyweight"]) {
      expect(momentFromHighlight(k)).toBeNull();
    }
  });
});
