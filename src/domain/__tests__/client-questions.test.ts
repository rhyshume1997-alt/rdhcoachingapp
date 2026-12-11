import { describe, expect, it } from "vitest";
import {
  applyEdit, cleanAnswers, currentTweak, EMPTY_TWEAK, fitAnswer, intakeProblems, isIntake, isTweak, mergeForm, missingAnswers, pruneEdits,
  snapshotFor, tidyTweak, tweakProblems, type QuestionTweak,
} from "../coaching/client-questions";
import { MAX_QUESTIONS, type CheckinTemplate, type Question } from "../coaching/plans";

const q = (id: string, rest: Partial<Question> = {}): Question => ({ id, kind: "text", label: `Q ${id}`, required: false, ...rest });
const tier: CheckinTemplate = {
  title: "Weekly check-in", dueDay: 7, photos: { slots: [], extras: 0 },
  sections: [
    { id: "s1", title: "Numbers", questions: [q("weight", { kind: "number", unit: "kg", required: true, prefillFrom: "weight_avg" }), q("steps", { kind: "number", unit: "steps" })] },
    { id: "s2", title: "Your week", questions: [q("energy", { kind: "scale", label: "Energy", low: "Flat", high: "Flying", required: true }), q("mood", { kind: "choice", label: "Mood", options: ["Good", "Bad"] })] },
    { id: "s3", title: "Words", questions: [q("win", { label: "Best thing?", required: true })] },
  ],
};
const extra = (qs: Question[], title = "A few more") => ({ id: "x", title, questions: qs });
const ids = (f: { sections: { questions: Question[] }[] }) => f.sections.flatMap((s) => s.questions.map((x) => x.id));

describe("one client's check-in", () => {
  it("is the tier's questions less the hidden ones, plus theirs at the end", () => {
    const m = mergeForm(tier, { hidden: ["steps", "win"], extra: extra([q("job", { label: "How's the new job?" })]) });
    expect(ids(m)).toEqual(["weight", "energy", "mood", "job"]);
    // a section left empty goes, the extra section comes last with Rhys's title
    expect(m.sections.map((s) => s.title)).toEqual(["Numbers", "Your week", "A few more"]);
    // the rest of the template is untouched
    expect(m.title).toBe("Weekly check-in");
    expect(m.dueDay).toBe(7);
    expect(mergeForm(tier, null)).toBe(tier);
    expect(mergeForm(tier, EMPTY_TWEAK)).toEqual(tier);
  });

  it("never lets an extra question take a tier question's id", () => {
    const m = mergeForm(tier, { hidden: [], extra: extra([q("energy", { label: "Clash" }), q("new1")]) });
    expect(ids(m).filter((x) => x === "energy")).toHaveLength(1);
    expect(ids(m).at(-1)).toBe("new1");
    expect(tweakProblems(tier, { hidden: [], extra: extra([q("energy", { label: "Clash" })]) })).toContain("An extra question has the same id as one on the form. Delete it and add it again.");
  });

  it("rewords a tier question for them, keeping its id, kind and whether it's required", () => {
    const t: QuestionTweak = { hidden: [], extra: null, edits: { energy: { label: "Energy at work", low: "Dead", kind: "text" } as never, mood: { options: ["Up", "Down", "Meh"] } } };
    const m = mergeForm(tier, t);
    const energy = m.sections[1]!.questions[0]!;
    expect(energy).toMatchObject({ id: "energy", kind: "scale", label: "Energy at work", low: "Dead", high: "Flying", required: true });
    expect(m.sections[1]!.questions[1]!.options).toEqual(["Up", "Down", "Meh"]);
    // fields a kind doesn't use are ignored, so a stale edit can't break a question
    expect(applyEdit(q("w", { kind: "number", unit: "kg" }), { options: ["a", "b"], unit: "lb" })).toEqual(q("w", { kind: "number", unit: "lb" }));
    // the shape check refuses changing the kind or the id outright
    expect(isTweak({ hidden: [], extra: null, edits: { energy: { kind: "text" } } })).toBe(false);
    expect(isTweak({ hidden: [], extra: null, edits: { energy: { id: "other" } } })).toBe(false);
    expect(isTweak({ hidden: [], extra: null, edits: { energy: { label: "Energy at work" } } })).toBe(true);
  });

  it("checks reworded questions like Rhys's own, and refuses ones that aren't on the form", () => {
    expect(tweakProblems(tier, { hidden: [], extra: null, edits: { energy: { label: "  " } } })).toContain("Question 1 has no wording.");
    expect(tweakProblems(tier, { hidden: [], extra: null, edits: { mood: { options: ["Only one"] } } })).toContain('"Mood" needs at least two answers to pick from.');
    expect(tweakProblems(tier, { hidden: [], extra: null, edits: { gone: { label: "x" } } })[0]).toMatch(/reworded isn't on the form/);
    expect(tweakProblems(tier, { hidden: [], extra: null, edits: { weight: { unit: "" } } })).toContain('"Q weight" needs a unit (kg, cm, steps).');
  });

  it("keeps only what's really changed, and nothing for hidden questions", () => {
    const t = pruneEdits(tier, { hidden: ["win"], extra: null, edits: { energy: { label: "Energy", low: "Low" }, mood: { label: "Mood" }, win: { label: "x" } } });
    expect(t.edits).toEqual({ energy: { low: "Low" } });
  });

  it("checks hidden ids, extras, and the total", () => {
    expect(tweakProblems(tier, { hidden: ["steps"], extra: extra([q("job", { label: "Job?" })]) })).toEqual([]);
    expect(tweakProblems(tier, { hidden: ["nope"], extra: null })[0]).toMatch(/isn't on the form/);
    expect(tweakProblems(tier, { hidden: ["steps", "steps"], extra: null })).toContain("A question is taken away twice.");
    expect(tweakProblems(tier, { hidden: [], extra: extra([q("a", { label: "" })]) })).toContain("Question 1 has no wording.");
    expect(tweakProblems(tier, { hidden: [], extra: extra([q("a", { kind: "choice", label: "Pick", options: ["One", ""] })]) })).toContain('"Pick" needs at least two answers to pick from.');
    expect(tweakProblems(tier, { hidden: [], extra: extra([q("a", { kind: "number", label: "Waist" })]) })).toContain('"Waist" needs a unit (kg, cm, steps).');
    expect(tweakProblems(tier, { hidden: [], extra: extra([q("a"), q("a")]) })).toContain("Two of the extra questions share an id. Delete one and add it again.");
    expect(tweakProblems(tier, { hidden: [], extra: extra([q("a")], " ") })).toContain("Give your extra questions a title.");
    const many = Array.from({ length: MAX_QUESTIONS }, (_, i) => q(`e${i}`));
    expect(tweakProblems(tier, { hidden: [], extra: extra(many) }).at(-1)).toMatch(/Keep it to 40 or fewer/);
    expect(tweakProblems(tier, { hidden: ["steps", "weight", "energy", "mood", "win"], extra: extra(many) })).toEqual([]);
    expect(tweakProblems(tier, { hidden: ["steps", "weight", "energy", "mood", "win"], extra: null })).toContain("That takes every question away. Leave at least one.");
  });

  it("tidies Rhys's typing and fills in the section title", () => {
    const t = tidyTweak({ hidden: ["steps", "steps"], extra: { id: "x", title: " ", questions: [q("a", { label: " Job? ", kind: "choice", options: ["Yes ", "", "No"] })] }, edits: { energy: { label: " Energy at work " } } });
    expect(t.hidden).toEqual(["steps"]);
    expect(t.extra).toMatchObject({ title: "A few more", questions: [{ label: "Job?", options: ["Yes", "No"] }] });
    expect(t.edits).toEqual({ energy: { label: "Energy at work" } });
    expect(tidyTweak({ hidden: [], extra: { id: "x", title: "Hi", questions: [] } }).extra).toBeNull();
  });

  it("forgets hidden ids and rewording for questions Rhys has since taken off the tier", () => {
    expect(currentTweak(tier, { hidden: ["steps", "old"], extra: null, edits: { old: { label: "x" }, mood: { label: "y" } } })).toEqual({ hidden: ["steps"], extra: null, edits: { mood: { label: "y" } } });
  });

  it("keeps only answers to questions on their form, that fit", () => {
    const form = mergeForm(tier, { hidden: ["steps"], extra: extra([q("job", { label: "Job?" })]) });
    const a = cleanAnswers(form, { weight: "82.4", steps: 9000, energy: 7, mood: "Meh", win: "  PB  ", job: "Fine", junk: "x" });
    expect(a).toEqual({ weight: 82.4, energy: 7, win: "PB", job: "Fine" });
    expect(fitAnswer(tier.sections[1]!.questions[0]!, 11)).toBeUndefined();
    expect(fitAnswer(tier.sections[1]!.questions[0]!, 3.5)).toBeUndefined();
    // a hidden required question simply isn't asked
    expect(missingAnswers(mergeForm(tier, { hidden: ["win"], extra: null }), { weight: 80, energy: 5 })).toEqual([]);
    expect(missingAnswers(tier, { weight: 80, energy: 5 }).map((x) => x.id)).toEqual(["win"]);
  });

  it("records what the phone really asked", () => {
    const t: QuestionTweak = { hidden: ["steps"], extra: extra([q("job", { label: "Job?" }), q("late", { label: "Added later" })]), edits: { energy: { label: "Energy at work" }, win: { label: "Proudest moment?" } } };
    // opened before Rhys hid "win" and added "late": win was asked, late wasn't
    const asked = ["weight", "energy", "mood", "win", "job"];
    const { merged, snapshot } = snapshotFor(tier, { ...t, hidden: ["steps", "win"] }, asked);
    expect(ids(merged)).toEqual(asked);
    expect(snapshot.hidden).toEqual(["steps"]);
    expect(snapshot.extra?.questions.map((x) => x.id)).toEqual(["job"]);
    expect(snapshot.edits).toEqual({ energy: { label: "Energy at work" }, win: { label: "Proudest moment?" } });
    // Rhys reads it later against the snapshot, whatever the tweak says by then
    expect(mergeForm(tier, snapshot).sections[1]!.questions[0]!.label).toBe("Energy at work");
    // without a list from the phone, it's the tweak as it is now
    expect(ids(snapshotFor(tier, t, null).merged)).toEqual(["weight", "energy", "mood", "win", "job", "late"]);
  });
});

describe("the Initial Q&A", () => {
  it("needs a name, questions and the usual checks", () => {
    expect(intakeProblems({ title: "", sections: [] })).toEqual(["The Q&A needs a name.", "Add at least one question."]);
    expect(intakeProblems({ title: "Before we start", sections: [{ id: "s", title: "You", questions: [q("goal", { label: "What do you want from this?" })] }] })).toEqual([]);
    expect(intakeProblems({ title: "Q&A", sections: [{ id: "s", title: "", questions: [] }] })).toEqual(expect.arrayContaining(["Section 1 needs a title."]));
  });

  it("only takes the right shape from the wire", () => {
    expect(isIntake({ title: "Q&A", sections: [{ id: "s", title: "You", questions: [q("a")] }] })).toBe(true);
    expect(isIntake({ title: "Q&A", sections: [{ id: "s", title: "You", questions: [{ ...q("a"), kind: "photo" }] }] })).toBe(false);
    expect(isIntake({ title: "Q&A", sections: [{ id: "s", title: "You", questions: [q("bad id!")] }] })).toBe(false);
    expect(isTweak({ hidden: "x", extra: null })).toBe(false);
  });
});
