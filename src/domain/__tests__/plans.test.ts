import { describe, expect, it } from "vitest";
import {
  addTier, assignTier, blankQuestion, changeKind, checkinProblems, clientsInTier, daysLabel, diffCheckin, habitProblems,
  habitDoneBy, habitsForDay, moveItem, planForClient, publishCheckin, publishHabits, PublishError, removeTier, setCheckinDraft,
  setHabitsDraft, weekdayOf, working, EMPTY_CHECKIN, type CheckinTemplate,
} from "../coaching/plans";
import { DEFAULT_SETUP } from "@/prototype/coach-setup";

const NOW = "2026-12-05T10:00:00Z";
const t2 = () => structuredClone(DEFAULT_SETUP.plans.tier_2!.checkin.published!.body);

describe("tiers, check-ins and habits", () => {
  it("the starter templates are all publishable", () => {
    for (const p of Object.values(DEFAULT_SETUP.plans)) {
      expect(checkinProblems(p.checkin.published!.body)).toEqual([]);
      expect(habitProblems(p.habits.published!.body)).toEqual([]);
    }
  });

  it("higher tiers ask more", () => {
    const n = (id: string) => DEFAULT_SETUP.plans[id]!.checkin.published!.body.sections.flatMap((s) => s.questions).length;
    expect(n("tier_1")).toBeLessThan(n("tier_2"));
    expect(n("tier_2")).toBeLessThan(n("tier_3"));
  });

  it("a client gets their tier's published version, never the draft", () => {
    const draft = t2();
    draft.sections[0]!.questions.push({ ...blankQuestion("text"), label: "Secret new question" });
    const s = setCheckinDraft(DEFAULT_SETUP, "tier_2", draft);
    const plan = planForClient(s, "c1")!;
    expect(plan.tier.id).toBe("tier_2");
    expect(plan.checkin!.version).toBe(4);
    expect(JSON.stringify(plan.checkin!.body)).not.toContain("Secret new question");
  });

  it("publishing bumps the version, clears the draft and reaches the tier's clients", () => {
    const draft = t2();
    draft.sections[0]!.questions.push({ ...blankQuestion("number"), label: "Neck", unit: "cm" });
    const s = publishCheckin(setCheckinDraft(DEFAULT_SETUP, "tier_2", draft), "tier_2", NOW);
    expect(s.plans.tier_2!.checkin.published!.version).toBe(5);
    expect(s.plans.tier_2!.checkin.draft).toBeNull();
    expect(JSON.stringify(planForClient(s, "c1")!.checkin!.body)).toContain("Neck");
    // other tiers untouched
    expect(s.plans.tier_1).toBe(DEFAULT_SETUP.plans.tier_1);
  });

  it("an edit that puts things back as they were is not a draft", () => {
    expect(setCheckinDraft(DEFAULT_SETUP, "tier_2", t2()).plans.tier_2!.checkin.draft).toBeNull();
  });

  it("won't publish a broken form and says why in plain words", () => {
    const draft = t2();
    draft.sections[1]!.questions.push({ ...blankQuestion("choice"), label: "Pick one", options: ["Yes", ""] });
    draft.sections[1]!.questions.push(blankQuestion("text"));
    const s = setCheckinDraft(DEFAULT_SETUP, "tier_2", draft);
    try {
      publishCheckin(s, "tier_2", NOW);
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(PublishError);
      const msgs = (e as PublishError).problems.join(" | ");
      expect(msgs).toContain('"Pick one" needs at least two answers');
      expect(msgs).toContain("has no wording");
    }
  });

  it("blank choice options are tidied away on publish", () => {
    const draft = t2();
    draft.sections[1]!.questions.push({ ...blankQuestion("choice"), label: "Pick one", options: ["Yes ", "No", "  "] });
    const s = publishCheckin(setCheckinDraft(DEFAULT_SETUP, "tier_2", draft), "tier_2", NOW);
    const q = s.plans.tier_2!.checkin.published!.body.sections[1]!.questions.at(-1)!;
    expect(q.options).toEqual(["Yes", "No"]);
  });

  it("diff names what changed for the publish summary", () => {
    const before = t2();
    const after: CheckinTemplate = structuredClone(before);
    after.sections[0]!.questions = after.sections[0]!.questions.filter((q) => q.id !== "waist");
    after.sections[1]!.questions[0]!.label = "Energy levels";
    after.sections[3]!.questions.push({ ...blankQuestion("text"), label: "What's next week like?" });
    expect(diffCheckin(before, after)).toEqual({ added: ["What's next week like?"], removed: ["Waist at the belly button"], changed: ["Energy levels"] });
  });

  it("changing a question's type keeps the wording and the id", () => {
    const q = { ...blankQuestion("scale"), label: "Sleep", low: "Bad", high: "Good", required: true };
    const c = changeKind(q, "number");
    expect(c).toMatchObject({ id: q.id, label: "Sleep", required: true, kind: "number" });
    expect(c.low).toBeUndefined();
  });

  it("a new tier can start as a copy and stays unpublished until Rhys publishes it", () => {
    const { setup, tierId } = addTier(DEFAULT_SETUP, "Comp prep", "tier_3");
    expect(setup.plans[tierId]!.checkin.published).toBeNull();
    expect(working(setup.plans[tierId]!.checkin, EMPTY_CHECKIN).sections.length).toBe(DEFAULT_SETUP.plans.tier_3!.checkin.published!.body.sections.length);
    const moved = assignTier(setup, "c3", tierId);
    expect(planForClient(moved, "c3")!.checkin).toBeNull();
  });

  it("can't delete a tier that still has clients", () => {
    expect(() => removeTier(DEFAULT_SETUP, "tier_1")).toThrow(/Move the clients/);
    const { setup, tierId } = addTier(DEFAULT_SETUP, "Empty");
    expect(removeTier(setup, tierId).tiers.some((t) => t.id === tierId)).toBe(false);
  });

  it("moving a client changes which questions and habits they get", () => {
    const s = assignTier(DEFAULT_SETUP, "c1", "tier_3");
    expect(clientsInTier(s, "tier_3")).toContain("c1");
    expect(planForClient(s, "c1")!.habits!.body.map((h) => h.id)).toContain("h_mobility");
  });

  it("habits: target habits need a target and unit; day filters work", () => {
    expect(habitProblems([{ id: "x", label: "Steps", kind: "target", days: [] }]).join(" ")).toMatch(/target above 0.*unit/);
    const hs = DEFAULT_SETUP.plans.tier_3!.habits.published!.body;
    expect(habitsForDay(hs, 3).map((h) => h.id)).not.toContain("h_mobility"); // Wednesday
    expect(habitsForDay(hs, 1).map((h) => h.id)).toContain("h_mobility");
    expect(weekdayOf("2026-12-05")).toBe(6); // Saturday
    expect(weekdayOf("2026-12-06")).toBe(7);
    expect(daysLabel([])).toBe("Every day");
    expect(daysLabel([5, 4, 3, 2, 1])).toBe("Weekdays");
    expect(daysLabel([1, 3])).toBe("Mon, Wed");
  });

  it("habit publish works the same way", () => {
    const draft = [...DEFAULT_SETUP.plans.tier_1!.habits.published!.body, { id: "h_new", label: "Walk after dinner", kind: "tick" as const, days: [] }];
    const s = publishHabits(setHabitsDraft(DEFAULT_SETUP, "tier_1", draft), "tier_1", NOW);
    expect(s.plans.tier_1!.habits.published!.version).toBe(2);
    expect(planForClient(s, "c2")!.habits!.body.at(-1)!.label).toBe("Walk after dinner");
  });

  it("moveItem keeps everything and ignores moves off the end", () => {
    expect(moveItem([1, 2, 3], 0, 2)).toEqual([2, 3, 1]);
    expect(moveItem([1, 2, 3], 0, -1)).toEqual([1, 2, 3]);
  });
});

describe("habits with a number", () => {
  const steps = { id: "h_steps", label: "Steps", kind: "target" as const, target: 10000, unit: "steps", days: [] };
  const weigh = { id: "h_weigh", label: "Weigh in", kind: "log" as const, unit: "kg", days: [] };
  it("a target counts once it's reached, and going over earns nothing more", () => {
    expect(habitDoneBy(steps, 8000)).toBe(false);
    expect(habitDoneBy(steps, 10000)).toBe(true);
    expect(habitDoneBy(steps, 25000)).toBe(true);
    expect(habitDoneBy(steps, null)).toBe(false);
  });
  it("a weigh-in counts as soon as it's written down, whatever it says", () => {
    expect(habitDoneBy(weigh, 82.4)).toBe(true);
    expect(habitDoneBy(weigh, null)).toBe(false);
    expect(habitDoneBy(weigh, Number.NaN)).toBe(false);
  });
  it("a number to write down needs a unit, and no target", () => {
    expect(habitProblems([{ ...weigh, unit: "" }])).toEqual(['"Weigh in" needs a unit (kg, cm).']);
    expect(habitProblems([weigh])).toEqual([]);
  });
});
