import { describe, expect, it } from "vitest";
import { allDrafts, copyToTiers, publishAllDrafts } from "../coaching/copy-plans";
import { type CoachSetup } from "../coaching/plans";
import { setDailyDraft } from "../coaching/daily-questions";
import { STARTER_PLANS, STARTER_TIERS } from "@/data/starter-setup";

const NOW = "2026-12-14T10:00:00Z";
const setup = (): CoachSetup => ({ tiers: structuredClone(STARTER_TIERS), plans: structuredClone(STARTER_PLANS), clientTier: { c1: "tier_1", c2: "tier_2", c3: "tier_2" } });

describe("Publish all changes", () => {
  it("has nothing to do when nothing's been changed", () => {
    expect(allDrafts(setup())).toEqual([]);
    const r = publishAllDrafts(setup(), NOW);
    expect(r.published).toEqual([]);
    expect(r.setup).toEqual(setup());
  });

  it("lists every draft by tier and kind, and publishes them all in one go", () => {
    let s = copyToTiers(setup(), "habits", "tier_3", ["tier_1", "tier_2"]);
    s = copyToTiers(s, "checkin", "tier_3", ["tier_1"]);
    s = setDailyDraft(s, "tier_2", { questions: [{ id: "d1", kind: "scale", label: "Sleep", required: false, low: "Bad", high: "Great" }] });
    const rows = allDrafts(s);
    expect(rows.map((r) => `${r.tierId}:${r.kind}`).sort()).toEqual(["tier_1:checkin", "tier_1:habits", "tier_2:daily", "tier_2:habits"]);
    expect(rows.find((r) => r.tierId === "tier_2")!.clients).toBe(2);
    expect(rows.every((r) => r.problem === null)).toBe(true);

    const r = publishAllDrafts(s, NOW);
    expect(r.skipped).toEqual([]);
    expect(r.published).toHaveLength(4);
    expect(allDrafts(r.setup)).toEqual([]);
    expect(r.setup.plans.tier_1!.habits.published!.publishedAt).toBe(NOW);
    expect(r.setup.plans.tier_1!.checkin.published!.body).toEqual(s.plans.tier_1!.checkin.draft);
  });

  it("leaves anything with a problem as a draft and says why", () => {
    let s = copyToTiers(setup(), "habits", "tier_3", ["tier_1"]);
    s = { ...s, plans: { ...s.plans, tier_2: { ...s.plans.tier_2!, habits: { ...s.plans.tier_2!.habits, draft: [{ id: "h1", label: "", kind: "tick", days: [] }] } } } };
    expect(allDrafts(s).find((r) => r.tierId === "tier_2")!.problem).toBe("Habit 1 has no wording.");
    const r = publishAllDrafts(s, NOW);
    expect(r.published).toEqual([{ tierId: "tier_1", kind: "habits" }]);
    expect(r.skipped).toEqual([{ tierId: "tier_2", kind: "habits", problem: "Habit 1 has no wording." }]);
    expect(r.setup.plans.tier_2!.habits.draft).not.toBeNull();
  });
});
