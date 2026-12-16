import { describe, expect, it } from "vitest";
import {
  applyHabitEdit, currentHabitTweak, EMPTY_HABIT_TWEAK, habitTweakProblems, isHabitTweak, mergeHabits, pruneHabitEdits, staleHabitChanges, tidyHabitTweak,
  type HabitTweak,
} from "../coaching/client-habits";
import { copyPreview, copyProblems, copyToTiers, idsOf, publishTiers } from "../coaching/copy-plans";
import { EMPTY_CHECKIN, MAX_HABITS, working, type CoachSetup, type HabitDef } from "../coaching/plans";
import { STARTER_PLANS, STARTER_TIERS } from "@/data/starter-setup";

const tier: HabitDef[] = [
  { id: "h_weigh", label: "Weigh in", kind: "tick", days: [] },
  { id: "h_steps", label: "Steps", kind: "target", target: 8000, unit: "steps", days: [] },
  { id: "h_bed", label: "In bed by 23:00", kind: "tick", days: [7, 1, 2, 3, 4] },
];
const knee: HabitDef = { id: "h_x_knee", label: "Knee rehab", detail: "10 minutes", kind: "tick", days: [] };
const tw = (t: Partial<HabitTweak>): HabitTweak => ({ ...EMPTY_HABIT_TWEAK, ...t });
const NOW = "2026-12-10T10:00:00Z";
const setup = (): CoachSetup => ({ tiers: structuredClone(STARTER_TIERS), plans: structuredClone(STARTER_PLANS), clientTier: { c1: "tier_1", c2: "tier_2", c3: "tier_2" } });

describe("habits just for one client", () => {
  it("hides, changes and adds, and the tier list stays the source", () => {
    const out = mergeHabits(tier, tw({ hidden: ["h_bed"], edits: { h_steps: { target: 6000, label: "Steps, any kind" } }, extra: [knee] }));
    expect(out.map((h) => h.id)).toEqual(["h_weigh", "h_steps", "h_x_knee"]);
    expect(out[1]).toEqual({ id: "h_steps", label: "Steps, any kind", kind: "target", target: 6000, unit: "steps", days: [] });
    expect(mergeHabits(tier, null)).toBe(tier);
  });

  it("never changes a habit's id, kind or days, and a tick habit ignores a target", () => {
    const e = { label: "Scales", kind: "target", id: "x", days: [1], target: 9 } as never;
    expect(applyHabitEdit(tier[0]!, e)).toEqual({ id: "h_weigh", label: "Scales", kind: "tick", days: [] });
    expect(isHabitTweak(tw({ edits: { h_weigh: { kind: "target" } as never } }))).toBe(false);
    expect(isHabitTweak(tw({ edits: { h_weigh: { days: [1] } as never } }))).toBe(false);
    expect(isHabitTweak(tw({ edits: { h_steps: { target: 6000 } } }))).toBe(true);
  });

  it("leaves out an extra that clashes with a tier habit's id, so a tick never lands on the wrong one", () => {
    const clash = { ...knee, id: "h_steps" };
    expect(mergeHabits(tier, tw({ extra: [clash] })).filter((h) => h.id === "h_steps")).toHaveLength(1);
    expect(habitTweakProblems(tier, tw({ extra: [clash] }))).toContain("An extra habit has the same id as one on the tier. Delete it and add it again.");
  });

  it("checks what Rhys changed and added, and keeps the list within the limit", () => {
    expect(habitTweakProblems(tier, tw({ hidden: ["nope"] }))[0]).toMatch(/isn't on the tier/);
    expect(habitTweakProblems(tier, tw({ edits: { nope: { label: "x" } } }))[0]).toMatch(/isn't on the tier/);
    expect(habitTweakProblems(tier, tw({ edits: { h_steps: { target: 0 } } }))).toContain('"Steps" needs a target above 0.');
    expect(habitTweakProblems(tier, tw({ extra: [{ ...knee, label: " " }] }))).toContain("Habit 1 has no wording.");
    const many = Array.from({ length: MAX_HABITS - 2 }, (_, i) => ({ ...knee, id: `h_x_${i}` }));
    expect(habitTweakProblems(tier, tw({ extra: many }))).toEqual([`That's ${MAX_HABITS + 1} habits. Keep it to ${MAX_HABITS} or fewer.`]);
    expect(habitTweakProblems(tier, tw({ extra: many, hidden: ["h_bed"] }))).toEqual([]);
    expect(habitTweakProblems(tier, tw({ hidden: ["h_bed"], edits: { h_steps: { target: 6000 } }, extra: [knee] }))).toEqual([]);
  });

  it("keeps only real changes, and drops what isn't on a new tier list while extras stay", () => {
    expect(pruneHabitEdits(tier, tw({ edits: { h_steps: { label: "Steps", target: 6000 }, h_bed: { label: "x" } }, hidden: ["h_bed"] })).edits).toEqual({ h_steps: { target: 6000 } });
    const t = tw({ hidden: ["h_bed"], edits: { h_steps: { target: 6000 } }, extra: [knee] });
    const newList = tier.filter((h) => h.id !== "h_bed");
    expect(currentHabitTweak(newList, t)).toEqual({ hidden: [], edits: { h_steps: { target: 6000 } }, extra: [knee] });
    expect(staleHabitChanges(newList, t)).toBe(1);
    expect(staleHabitChanges(tier, t)).toBe(0);
    expect(tidyHabitTweak(tw({ hidden: ["a", "a"], extra: [{ ...knee, label: " Knee " }] }))).toMatchObject({ hidden: ["a"], extra: [{ label: "Knee" }] });
  });
});

describe("copying a tier's check-in or habits to other tiers", () => {
  it("previews which tiers change, with what", () => {
    const s = setup();
    const rows = copyPreview(s, "habits", "tier_1", ["tier_2", "tier_3", "tier_1"]);
    expect(rows.map((r) => r.tierId)).toEqual(["tier_2", "tier_3"]);
    expect(rows[0]).toMatchObject({ name: "The Standard", clients: 2, change: "changes" });
    expect(rows[0]!.diff.added).toContain("Water");
    expect(rows[0]!.diff.removed).toContain("Creatine");
    const same = copyToTiers(s, "habits", "tier_1", ["tier_2"]);
    expect(copyPreview(same, "habits", "tier_1", ["tier_2"])[0]!.change).toBe("same");
  });

  it("only ever lands in drafts: what's live stays the same until it's published", () => {
    const s = setup();
    const out = copyToTiers(s, "checkin", "tier_3", ["tier_1", "tier_2"]);
    for (const id of ["tier_1", "tier_2"]) {
      expect(out.plans[id]!.checkin.published).toEqual(s.plans[id]!.checkin.published);
      expect(out.plans[id]!.checkin.draft).toEqual(s.plans.tier_3!.checkin.published!.body);
    }
    expect(out.plans.tier_3).toEqual(s.plans.tier_3);
    // ids come across as they are, so answers to the same question still line up
    expect(idsOf("checkin", working(out.plans.tier_1!.checkin, EMPTY_CHECKIN))).toEqual(idsOf("checkin", s.plans.tier_3!.checkin.published!.body));
  });

  it("publishes them all, and leaves a tier that can't be published as a draft", () => {
    let s = copyToTiers(setup(), "habits", "tier_3", ["tier_1", "tier_2"]);
    s = { ...s, plans: { ...s.plans, tier_2: { ...s.plans.tier_2!, habits: { ...s.plans.tier_2!.habits, draft: [{ id: "h1", label: "", kind: "tick", days: [] }] } } } };
    const r = publishTiers(s, "habits", ["tier_1", "tier_2", "tier_4"], NOW);
    expect(r.published).toEqual(["tier_1"]);
    expect(r.skipped).toEqual([{ tierId: "tier_2", problem: "Habit 1 has no wording." }]);
    expect(r.setup.plans.tier_1!.habits).toMatchObject({ draft: null, published: { version: 2, publishedAt: NOW } });
    expect(r.setup.plans.tier_2!.habits.draft).not.toBeNull();
    expect(copyProblems(r.setup, "habits", "tier_3")).toEqual([]);
  });
});

describe("a habit shows once a day", () => {
  const sleep: HabitDef = { id: "h_sleep", label: "Sleep", kind: "tick", days: [] };
  const ids = (hs: HabitDef[]) => hs.map((h) => h.id);
  it("never lists the same habit id twice, whether it came from the tier, extras or both", () => {
    expect(ids(mergeHabits([...tier, sleep, sleep], null))).toEqual(["h_weigh", "h_steps", "h_bed", "h_sleep"]);
    expect(ids(mergeHabits([...tier, sleep], tw({ extra: [sleep, sleep] })))).toEqual(["h_weigh", "h_steps", "h_bed", "h_sleep"]);
    expect(ids(mergeHabits(tier, tw({ extra: [sleep, { ...sleep, label: "Sleep 7h" }] })))).toEqual(["h_weigh", "h_steps", "h_bed", "h_sleep"]);
  });
});
