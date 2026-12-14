import { describe, expect, it } from "vitest";
import type { HabitDef, Question } from "../coaching/plans";
import { answerRows, insertAt, snippetProblem, weekNumbers, type WeekFacts } from "../coaching/review";

const q = (id: string, kind: Question["kind"], label: string, unit?: string): Question => ({ id, kind, label, required: false, ...(unit ? { unit } : {}) });

describe("this week's answers beside last week's", () => {
  it("lines answers up by question and works out number changes; a question they're not asked now doesn't come back", () => {
    const rows = answerRows(
      { questions: [q("w", "number", "Average weight", "kg"), q("mood", "scale", "Mood"), q("note", "text", "Anything else?")], answers: { w: 81.6, mood: 7, note: "Good week" } },
      { questions: [q("w", "number", "Weight", "kg"), q("mood", "scale", "Mood"), q("sleep", "number", "Sleep", "h")], answers: { w: 82, mood: 6, sleep: 7 } },
    );
    expect(rows.map((r) => [r.id, r.now, r.then, r.change])).toEqual([
      ["w", 81.6, 82, "−0.4"],
      ["mood", 7, 6, null],
      ["note", "Good week", undefined, null],
    ]);
    // the label is the one they were asked this week
    expect(rows[0]!.label).toBe("Average weight");
  });

  it("with no check-in before, there's nothing to compare", () => {
    const rows = answerRows({ questions: [q("w", "number", "Weight", "kg")], answers: { w: 80 } }, null);
    expect(rows).toEqual([{ id: "w", label: "Weight", kind: "number", unit: "kg", now: 80, then: undefined, change: null }]);
  });
});

const weigh: HabitDef = { id: "kg", label: "Weigh in", kind: "log", unit: "kg", days: [] };
const steps: HabitDef = { id: "st", label: "Walk", kind: "target", target: 8000, unit: "steps", days: [] };
const water: HabitDef = { id: "wa", label: "Water", kind: "tick", days: [1, 3, 5] };
const target = { proteinG: 180, carbsG: 200, fatG: 60 };
// Sunday 13 December 2026: the week is Monday 7th to Sunday 13th
const base: WeekFacts = {
  end: "2026-12-13", startedOn: "2026-10-01", plannedPerWeek: 3, sessionDates: [], habits: [], habitDone: [], habitValues: [],
  food: [], targets: null, steps: {},
};

describe("the week's numbers", () => {
  it("is the 7 days up to the day they sent it", () => {
    const w = weekNumbers(base);
    expect([w.from, w.to, w.days]).toEqual(["2026-12-07", "2026-12-13", 7]);
  });

  it("caps sessions at planned and leaves them out when nothing's planned", () => {
    const f = { ...base, sessionDates: ["2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-14"] };
    expect(weekNumbers(f).sessions).toEqual({ done: 3, planned: 3 });
    expect(weekNumbers({ ...f, sessionDates: ["2026-12-08"] }).sessions).toEqual({ done: 1, planned: 3 });
    expect(weekNumbers({ ...f, plannedPerWeek: 0 }).sessions).toBeNull();
  });

  it("doesn't count days before they started, and doesn't judge sessions in a part week", () => {
    const w = weekNumbers({ ...base, startedOn: "2026-12-10", habits: [water], sessionDates: ["2026-12-11"] });
    expect(w.days).toBe(4);
    expect(w.sessions).toBeNull();
    // water is Mon, Wed, Fri: only Friday 11th is after they started
    expect(w.habits).toEqual({ done: 0, due: 1 });
  });

  it("counts habit days ticked against the days each habit is on", () => {
    const w = weekNumbers({ ...base, habits: [water], habitDone: [{ day: "2026-12-07", key: "wa" }, { day: "2026-12-09", key: "wa" }, { day: "2026-12-08", key: "wa" }, { day: "2026-12-01", key: "wa" }] });
    // due Mon 7, Wed 9, Fri 11; the Tuesday tick isn't a due day and the 1st is last week
    expect(w.habits).toEqual({ done: 2, due: 3 });
    expect(weekNumbers(base).habits).toBeNull();
  });

  it("averages the weigh-in habit (one number a day) beside last week's average, and is null with no weigh-in habit", () => {
    const f = {
      ...base, habits: [weigh],
      habitValues: [
        { day: "2026-12-07", key: "kg", value: 82 }, { day: "2026-12-09", key: "kg", value: 81.5 }, { day: "2026-12-12", key: "kg", value: 81.2 },
        { day: "2026-12-02", key: "kg", value: 82.6 }, { day: "2026-12-04", key: "kg", value: 82.4 },
      ],
    };
    expect(weekNumbers(f).weighIn).toEqual({ avgKg: 81.6, logged: 3, prevAvgKg: 82.5 });
    expect(weekNumbers({ ...f, habitValues: [] }).weighIn).toEqual({ avgKg: null, logged: 0, prevAvgKg: null });
    expect(weekNumbers(base).weighIn).toBeNull();
    // a log habit in something other than kg isn't a weigh-in
    expect(weekNumbers({ ...f, habits: [{ ...weigh, unit: "cm" }] }).weighIn).toBeNull();
  });

  it("counts days on their food numbers against the training or rest target for that day", () => {
    const f: WeekFacts = {
      ...base, targets: { training: target, rest: { ...target, carbsG: 120 } }, sessionDates: ["2026-12-08"],
      food: [
        { day: "2026-12-07", proteinG: 182, carbsG: 125, fatG: 58 }, // rest day, on
        { day: "2026-12-08", proteinG: 178, carbsG: 210, fatG: 62 }, // training day, on
        { day: "2026-12-09", proteinG: 150, carbsG: 120, fatG: 60 }, // protein short
        { day: "2026-12-10", proteinG: 180, carbsG: null, fatG: 60 }, // not all logged
        { day: "2026-12-01", proteinG: 180, carbsG: 120, fatG: 60 }, // last week
      ],
    };
    expect(weekNumbers(f).food).toEqual({ on: 2, logged: 4 });
    expect(weekNumbers({ ...f, targets: null }).food).toBeNull();
  });

  it("averages steps when there's a steps habit, the phone's number first and the habit filling gaps", () => {
    const f = {
      ...base, habits: [steps], steps: { "2026-12-07": 9000, "2026-12-01": 20000 },
      habitValues: [{ day: "2026-12-07", key: "st", value: 1 }, { day: "2026-12-08", key: "st", value: 7000 }],
    };
    expect(weekNumbers(f).steps).toEqual({ avg: 8000, logged: 2 });
    expect(weekNumbers({ ...base, steps: { "2026-12-07": 9000 } }).steps).toBeNull();
  });
});

describe("saved replies", () => {
  it("needs a name and some words", () => {
    expect(snippetProblem("", "x")).toMatch(/name/);
    expect(snippetProblem("Deload", " ")).toMatch(/nothing/);
    expect(snippetProblem("x".repeat(61), "y")).toMatch(/60/);
    expect(snippetProblem("Deload", "Easy week this week.")).toBeNull();
  });

  it("goes in at the cursor, replacing a selection, with spaces where it would run into a word", () => {
    expect(insertAt("", 0, 0, "Hi")).toEqual({ text: "Hi", cursor: 2 });
    expect(insertAt("Good week.", 10, 10, "Keep going.")).toEqual({ text: "Good week. Keep going.", cursor: 22 });
    expect(insertAt("Good week.\n", 11, 11, "Keep going.")).toEqual({ text: "Good week.\nKeep going.", cursor: 22 });
    expect(insertAt("AB", 1, 1, "x")).toEqual({ text: "A x B", cursor: 3 });
    expect(insertAt("Hello there", 6, 11, "Sam")).toEqual({ text: "Hello Sam", cursor: 9 });
    // a cursor past the end is the end
    expect(insertAt("Hi", 9, 9, "x").text).toBe("Hi x");
  });
});
