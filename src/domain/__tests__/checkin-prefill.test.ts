import { describe, expect, it } from "vitest";
import {
  fillRestFromLastWeek, lastWeekAnswer, prefillFromKnown, prefillFromLogs, startBoxes, stepsHabit, stepsQuestion,
  weekFromLogs, weekLines, weighInHabit, weightQuestion, type HabitDay, type WeekFacts,
} from "../coaching/checkin-prefill";
import type { HabitDef, Question } from "../coaching/plans";

// synthetic: a Sunday, so the window is Mon 7 to Sun 13 Dec
const today = "2026-12-13";
const weigh: HabitDef = { id: "h_weigh", label: "Weigh in", kind: "log", unit: "kg", days: [] };
const steps: HabitDef = { id: "h_steps", label: "Steps", kind: "target", target: 8000, unit: "steps", days: [] };
const water: HabitDef = { id: "h_water", label: "Water", kind: "target", target: 2, unit: "L", days: [] };
const bed: HabitDef = { id: "h_bed", label: "In bed by 23:00", kind: "tick", days: [1, 3] }; // Mon, Wed

const q = (id: string, kind: Question["kind"], label: string, more: Partial<Question> = {}): Question => ({ id, kind, label, required: false, ...more });
const facts = (more: Partial<WeekFacts> = {}): WeekFacts => ({ today, habits: [weigh, steps, water, bed], logs: [], sessionDates: [], plannedPerWeek: 3, ...more });
const log = (day: string, key: string, value: number | null = null, done = true): HabitDay => ({ day, key, value, done });

describe("finding the habits with numbers", () => {
  it("takes the kg log habit as the weigh-in and the steps number habit as steps", () => {
    expect(weighInHabit([water, steps, weigh])?.id).toBe("h_weigh");
    expect(stepsHabit([water, weigh, steps])?.id).toBe("h_steps");
    expect(weighInHabit([{ ...weigh, kind: "target" }])).toBeUndefined();
    expect(stepsHabit([{ ...steps, kind: "tick" }])).toBeUndefined();
    expect(stepsHabit([water])).toBeUndefined();
  });
});

describe("weekFromLogs", () => {
  it("averages the weigh-ins and steps written in the last 7 days, and says how many days", () => {
    const w = weekFromLogs(facts({
      logs: [log("2026-12-07", "h_weigh", 82.4), log("2026-12-09", "h_weigh", 82.0), log("2026-12-12", "h_weigh", 81.7),
        log("2026-12-06", "h_weigh", 90), // the day before the window
        log("2026-12-08", "h_steps", 9000), log("2026-12-09", "h_steps", 7000, false)],
    }));
    expect(w.from).toBe("2026-12-07");
    expect(w.weighIn).toEqual({ avgKg: 82.0, days: 3 });
    expect(w.steps).toEqual({ avg: 8000, days: 2 });
  });

  it("uses body_metric for a day with no habit number, never both", () => {
    const w = weekFromLogs(facts({
      logs: [log("2026-12-08", "h_weigh", 80)],
      body: [{ day: "2026-12-08", weightKg: 99, steps: null }, { day: "2026-12-10", weightKg: 82, steps: 5000 }],
    }));
    expect(w.weighIn).toEqual({ avgKg: 81, days: 2 });
    expect(w.steps).toEqual({ avg: 5000, days: 1 });
  });

  it("caps sessions at planned, and leaves them out with nothing planned", () => {
    const dates = ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-01"];
    expect(weekFromLogs(facts({ sessionDates: dates })).sessions).toEqual({ done: 3, planned: 3 });
    expect(weekFromLogs(facts({ sessionDates: dates.slice(0, 2) })).sessions).toEqual({ done: 2, planned: 3 });
    expect(weekFromLogs(facts({ plannedPerWeek: 0, sessionDates: dates })).sessions).toBeNull();
  });

  it("counts due habit-days ticked, today only once ticked, nothing before they started", () => {
    // 3 daily habits x 7 days + bed on Mon and Wed = 23 due; today's 4 aren't ticked, so 19
    const w = weekFromLogs(facts({ habits: [weigh, steps, water, bed], logs: [log("2026-12-07", "h_bed"), log("2026-12-08", "h_water"), log("2026-12-08", "h_steps", 7000, false)] }));
    expect(w.habits).toEqual({ ticked: 2, due: 3 * 6 + 2 });
    const t = weekFromLogs(facts({ habits: [water], logs: [log(today, "h_water")] }));
    expect(t.habits).toEqual({ ticked: 1, due: 7 });
    const late = weekFromLogs(facts({ habits: [water], startOn: "2026-12-11", logs: [log("2026-12-11", "h_water")] }));
    expect(late.habits).toEqual({ ticked: 1, due: 2 });
    expect(weekFromLogs(facts({ habits: [] })).habits).toBeNull();
  });

  it("reads as plain lines, weight neutral", () => {
    const w = weekFromLogs(facts({
      logs: [log("2026-12-07", "h_weigh", 82.4), log("2026-12-08", "h_weigh", 82.4), log("2026-12-09", "h_weigh", 82.4), log("2026-12-10", "h_weigh", 82.4), log("2026-12-11", "h_weigh", 82.4),
        log("2026-12-08", "h_steps", 8740)],
      sessionDates: ["2026-12-08"], habits: [weigh, steps],
    }));
    expect(weekLines(w)).toEqual([
      { id: "weighIn", label: "Average weigh-in", value: "82.4 kg", note: "5 days" },
      { id: "steps", label: "Average steps", value: "8,740", note: "1 day" },
      { id: "sessions", label: "Sessions", value: "1 of 3", note: "planned" },
      { id: "habits", label: "Habits ticked", value: "6 of 12" },
    ]);
  });
});

describe("which number questions the logs answer", () => {
  it("matches kg questions about weight and questions about steps", () => {
    expect(weightQuestion(q("a", "number", "Average weight this week", { unit: "kg" }))).toBe(true);
    expect(weightQuestion(q("a", "number", "Body weight", { unit: "KG" }))).toBe(true);
    expect(weightQuestion(q("a", "number", "Average weight", { unit: "lb" }))).toBe(false);
    expect(weightQuestion(q("a", "number", "Heaviest squat weight", { unit: "kg" }))).toBe(false);
    expect(weightQuestion(q("a", "number", "Goal weight", { unit: "kg" }))).toBe(false);
    expect(weightQuestion(q("a", "scale", "Weight", { unit: "kg" }))).toBe(false);
    expect(stepsQuestion(q("s", "number", "Average daily steps", { unit: "steps" }))).toBe(true);
    expect(stepsQuestion(q("s", "number", "Steps a day"))).toBe(true);
    expect(stepsQuestion(q("s", "number", "Step goal for next week"))).toBe(false);
    expect(stepsQuestion(q("s", "number", "Steps walked", { unit: "km" }))).toBe(false);
  });

  it("follows Rhys's own choice of source first", () => {
    expect(weightQuestion(q("a", "number", "This week", { prefillFrom: "weight_avg" }))).toBe(true);
    expect(stepsQuestion(q("a", "number", "Steps", { prefillFrom: "weight_avg" }))).toBe(false);
  });

  it("fills only with 3+ days of data", () => {
    const qs = [q("w", "number", "Average weight", { unit: "kg" }), q("s", "number", "Daily steps", { unit: "steps" }), q("x", "number", "Waist", { unit: "cm" })];
    const base = { from: "2026-12-07", to: today, sessions: null, habits: null };
    expect(prefillFromLogs(qs, { ...base, weighIn: { avgKg: 82.4, days: 3 }, steps: { avg: 8740, days: 2 } })).toEqual({ w: { value: 82.4, days: 3 } });
    expect(prefillFromLogs(qs, { ...base, weighIn: { avgKg: 82.4, days: 2 }, steps: { avg: 8740, days: 6 } })).toEqual({ s: { value: 8740, days: 6 } });
    expect(prefillFromLogs(qs, { ...base, weighIn: null, steps: null })).toEqual({});
  });

  it("keeps the demo's numbers-by-source shape working", () => {
    const qs = [q("w", "number", "Average weight", { unit: "kg", prefillFrom: "weight_avg" }), q("s", "number", "Steps", { prefillFrom: "steps_avg" })];
    expect(prefillFromKnown(qs, { weight_avg: 82.1, steps_avg: null })).toEqual({ w: { value: 82.1, days: null } });
  });
});

describe("starting the boxes", () => {
  const fills = { w: { value: 82.4, days: 4 } };
  it("fills an empty box once", () => {
    expect(startBoxes({}, fills, {})).toEqual({ set: { w: 82.4 }, offered: { w: 82.4 } });
  });
  it("never writes over something typed", () => {
    expect(startBoxes({ w: 81 }, fills, {})).toEqual({ set: {}, offered: {} });
    expect(startBoxes({ w: 81 }, fills, { w: 82.0 })).toEqual({ set: {}, offered: { w: 82.0 } });
  });
  it("leaves a box they cleared clear", () => {
    expect(startBoxes({ w: null }, fills, { w: 82.0 }).set).toEqual({});
    expect(startBoxes({ w: "" }, fills, { w: 82.0 }).set).toEqual({});
  });
  it("moves an untouched number on as the week fills in", () => {
    expect(startBoxes({ w: 82.0 }, fills, { w: 82.0 })).toEqual({ set: { w: 82.4 }, offered: { w: 82.4 } });
  });
  it("notes a new draft that was started with the number already in", () => {
    expect(startBoxes({ w: 82.4 }, fills, {})).toEqual({ set: {}, offered: { w: 82.4 } });
  });
});

describe("same as last week", () => {
  const energy = q("energy", "scale", "Energy");
  const adh = q("adherence", "choice", "How close?", { options: ["Bang on", "Close", "Rough"] });
  const win = q("win", "text", "Best thing?");
  const waist = q("waist", "number", "Waist", { unit: "cm" });

  it("only copies scale and choice answers that still fit the question", () => {
    expect(lastWeekAnswer(energy, 7)).toBe(7);
    expect(lastWeekAnswer(energy, 11)).toBeNull();
    expect(lastWeekAnswer(energy, "7")).toBeNull();
    expect(lastWeekAnswer(adh, "Close")).toBe("Close");
    expect(lastWeekAnswer(adh, "Gone")).toBeNull();
    expect(lastWeekAnswer(win, "Hit a PB")).toBeNull();
    expect(lastWeekAnswer(waist, 90)).toBeNull();
  });

  it("fills the rest: empty choice and scale answers only, never text or numbers", () => {
    const last = { energy: 7, adherence: "Close", win: "Hit a PB", waist: 90 };
    expect(fillRestFromLastWeek([energy, adh, win, waist], {}, last)).toEqual({ energy: 7, adherence: "Close" });
    expect(fillRestFromLastWeek([energy, adh, win, waist], { energy: 4, adherence: "" }, last)).toEqual({ adherence: "Close" });
    expect(fillRestFromLastWeek([energy, adh], {}, null)).toEqual({});
  });
});
