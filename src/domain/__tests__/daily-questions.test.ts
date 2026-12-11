import { describe, expect, it } from "vitest";
import {
  answerableDays, canAnswerFor, cleanDaily, dailyProblems, dailySeries, diffDaily, discardDailyDraft, isDailyBody, MAX_DAILY,
  publishDaily, setDailyDraft, tidyDaily, DAILY_TEXT_MAX,
} from "../coaching/daily-questions";
import { copyPreview, copyToTiers, publishTiers } from "../coaching/copy-plans";
import { addTier, blankQuestion, dailyOf, planForClient, PublishError, type DailyQuestions, type Question } from "../coaching/plans";
import { DEFAULT_SETUP } from "@/prototype/coach-setup";

const NOW = "2026-12-05T10:00:00Z";
const q = (id: string, kind: Question["kind"], extra: Partial<Question> = {}): Question => ({ id, kind, label: id, required: false, ...extra });
const BODY: DailyQuestions = {
  questions: [
    q("sleep", "scale", { low: "Bad", high: "Great" }),
    q("mood", "choice", { options: ["Happy", "Decent", "Low"] }),
    q("well", "text"),
    q("kcal", "number", { unit: "kcal" }),
  ],
};

describe("daily questions: checks", () => {
  it("the demo's placeholder list is publishable, and an empty list is fine (it switches them off)", () => {
    expect(dailyProblems(dailyOf(DEFAULT_SETUP.plans.tier_2).published!.body)).toEqual([]);
    expect(dailyProblems({ questions: [] })).toEqual([]);
  });

  it(`keeps it to ${MAX_DAILY} questions`, () => {
    const many = { questions: Array.from({ length: MAX_DAILY + 1 }, (_, i) => q(`q${i}`, "scale")) };
    expect(dailyProblems(many)[0]).toMatch(/8 questions or fewer/);
    expect(isDailyBody(many)).toBe(false);
  });

  it("uses the same wording rules as the check-in", () => {
    const p = dailyProblems({ questions: [q("a", "choice", { label: "Mood", options: ["Happy", ""] }), q("b", "number", { label: "Calories", unit: "" }), q("c", "text", { label: " " })] });
    expect(p).toContain('"Mood" needs at least two answers to pick from.');
    expect(p).toContain('"Calories" needs a unit (kg, cm, steps).');
    expect(p).toContain("Question 3 has no wording.");
    expect(dailyProblems({ questions: [q("a", "scale"), q("a", "text")] })).toContain("Two questions share an id. Delete one and add it again.");
  });

  it("only takes the right shape from the editor", () => {
    expect(isDailyBody(BODY)).toBe(true);
    expect(isDailyBody({ questions: [{ id: "x", label: "x", kind: "photo" }] })).toBe(false);
    expect(isDailyBody([])).toBe(false);
    expect(isDailyBody(null)).toBe(false);
  });

  it("tidying makes everything optional, drops prefill and blank answers", () => {
    const t = tidyDaily({ questions: [
      { ...q("a", "number", { unit: " kcal " }), required: true, prefillFrom: "steps_avg", help: "  " },
      q("b", "choice", { label: " Mood ", options: [" Happy ", "", "Low"] }),
    ] });
    expect(t.questions[0]).toEqual({ id: "a", kind: "number", label: "a", required: false, unit: "kcal" });
    expect(t.questions[1]).toEqual({ id: "b", kind: "choice", label: "Mood", required: false, options: ["Happy", "Low"] });
  });
});

describe("daily questions: draft and publish", () => {
  it("a draft that matches what's live isn't a draft", () => {
    const live = dailyOf(DEFAULT_SETUP.plans.tier_2).published!.body;
    expect(dailyOf(setDailyDraft(DEFAULT_SETUP, "tier_2", structuredClone(live)).plans.tier_2).draft).toBeNull();
    // no list yet and nothing in the draft: nothing to publish
    expect(dailyOf(setDailyDraft(DEFAULT_SETUP, "tier_1", { questions: [] }).plans.tier_1).draft).toBeNull();
  });

  it("publishing makes a new version, and clients only get what's published", () => {
    const draft = { questions: [...BODY.questions, { ...blankQuestion("text"), label: "Secret" }] };
    const s1 = setDailyDraft(DEFAULT_SETUP, "tier_2", draft);
    expect(planForClient(s1, "c1")!.daily!.body.questions.map((x) => x.label)).not.toContain("Secret");
    const s2 = publishDaily(s1, "tier_2", NOW);
    const v = dailyOf(s2.plans.tier_2);
    expect(v.draft).toBeNull();
    expect(v.published!.version).toBe(2);
    expect(planForClient(s2, "c1")!.daily!.body.questions.map((x) => x.label)).toContain("Secret");
    // a tier with none has none
    expect(planForClient(DEFAULT_SETUP, "c2")!.daily).toBeNull();
  });

  it("won't publish something broken, and throwing away goes back to what's live", () => {
    const s = setDailyDraft(DEFAULT_SETUP, "tier_1", { questions: [q("a", "choice", { label: "Mood", options: ["Only one"] })] });
    expect(() => publishDaily(s, "tier_1", NOW)).toThrow(PublishError);
    expect(dailyOf(discardDailyDraft(s, "tier_1").plans.tier_1)).toEqual({ published: null, draft: null });
  });

  it("works on setups saved before daily questions existed", () => {
    const old = structuredClone(DEFAULT_SETUP);
    delete old.plans.tier_2!.daily;
    expect(dailyOf(old.plans.tier_2)).toEqual({ published: null, draft: null });
    expect(planForClient(old, "c1")!.daily).toBeNull();
    const s = publishDaily(setDailyDraft(old, "tier_2", BODY), "tier_2", NOW);
    expect(dailyOf(s.plans.tier_2).published!.version).toBe(1);
  });

  it("says what changed", () => {
    const d = diffDaily(BODY, { questions: [{ ...BODY.questions[0]!, label: "Sleep quality" }, BODY.questions[1]!, q("new", "text", { label: "Tomorrow" })] });
    expect(d).toEqual({ added: ["Tomorrow"], removed: ["well", "kcal"], changed: ["Sleep quality"] });
  });

  it("copies to other tiers as drafts only, then publishes them together", () => {
    const rows = copyPreview(DEFAULT_SETUP, "daily", "tier_2", ["tier_1", "tier_3"]);
    expect(rows.map((r) => r.change)).toEqual(["changes", "changes"]);
    const copied = copyToTiers(DEFAULT_SETUP, "daily", "tier_2", ["tier_1", "tier_3"]);
    expect(dailyOf(copied.plans.tier_1).published).toBeNull();
    expect(dailyOf(copied.plans.tier_1).draft!.questions).toHaveLength(5);
    expect(planForClient(copied, "c2")!.daily).toBeNull();
    const r = publishTiers(copied, "daily", ["tier_1", "tier_3"], NOW);
    expect(r.published).toEqual(["tier_1", "tier_3"]);
    expect(planForClient(r.setup, "c2")!.daily!.body.questions).toHaveLength(5);
  });

  it("a new tier copied from one with daily questions starts with them as a draft", () => {
    const { setup, tierId } = addTier(DEFAULT_SETUP, "Comp prep", "tier_2");
    expect(dailyOf(setup.plans[tierId]).draft!.questions).toHaveLength(5);
    expect(dailyOf(setup.plans[tierId]).published).toBeNull();
  });
});

describe("daily questions: answers", () => {
  it("keeps only answers to questions on this version that fit them", () => {
    expect(cleanDaily(BODY, {
      sleep: 7, mood: "Decent", well: "  Hit protein  ", kcal: "2150", gone: "old question", extra: 3,
    })).toEqual({ sleep: 7, mood: "Decent", well: "Hit protein", kcal: 2150 });
    expect(cleanDaily(BODY, { sleep: 11, mood: "Ecstatic", well: "   ", kcal: -5 })).toEqual({});
    expect(cleanDaily(BODY, { sleep: 7.5, kcal: 1e9 })).toEqual({});
    expect(cleanDaily(BODY, null)).toEqual({});
    expect(cleanDaily(BODY, ["sleep"])).toEqual({});
  });

  it("keeps written answers short", () => {
    expect((cleanDaily(BODY, { well: "x".repeat(DAILY_TEXT_MAX + 50) }).well as string).length).toBe(DAILY_TEXT_MAX);
  });

  it("answers go on today or yesterday only", () => {
    expect(answerableDays("2026-12-01")).toEqual(["2026-12-01", "2026-11-30"]);
    expect(canAnswerFor("2026-12-01", "2026-11-30")).toBe(true);
    expect(canAnswerFor("2026-12-01", "2026-11-29")).toBe(false);
    expect(canAnswerFor("2026-12-01", "2026-12-02")).toBe(false);
  });
});

describe("daily questions: Rhys's view", () => {
  it("one series per question over the window, gaps as null, newest wording", () => {
    const v1 = BODY.questions;
    const v2 = [{ ...v1[0]!, label: "Sleep quality" }, v1[1]!];
    const s = dailySeries([
      { day: "2026-11-20", answers: { sleep: 9 }, questions: v1 }, // outside the window
      { day: "2026-12-03", answers: { sleep: 5, well: "Walked", kcal: 2000 }, questions: v1 },
      { day: "2026-12-05", answers: { sleep: 7, mood: "Happy" }, questions: v2 },
    ], "2026-12-05", 14);
    expect(s.map((x) => x.label)).toEqual(["Sleep quality", "mood", "well", "kcal"]);
    const sleep = s[0]!;
    expect(sleep.days).toHaveLength(14);
    expect(sleep.days[0]!.d).toBe("2026-11-22");
    expect(sleep.days.at(-1)).toEqual({ d: "2026-12-05", v: 7 });
    expect(sleep.days.filter((d) => d.v != null)).toEqual([{ d: "2026-12-03", v: 5 }, { d: "2026-12-05", v: 7 }]);
    expect(s[3]!.unit).toBe("kcal");
  });

  it("nothing answered in the window means nothing to show", () => {
    expect(dailySeries([{ day: "2026-10-01", answers: { sleep: 3 }, questions: BODY.questions }], "2026-12-05")).toEqual([]);
  });
});
