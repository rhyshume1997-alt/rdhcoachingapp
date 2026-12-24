import { describe, expect, it } from "vitest";
import { activityWords, dayWord, habitAlert, type HabitChange } from "../coaching/coach-alerts";
import { AUTO_META, buildMessage, DEFAULT_RULES, EXAMPLE_VARS, fillLine, lineProblems, needsRhys, pbFacts, pickLine, ruleProblems, weekGoalReached } from "../coaching/auto-messages";

const T = "2026-12-24"; // a Thursday
const h = (p: Partial<HabitChange>): HabitChange => ({ day: T, ticks: 1, measures: 0, done: 2, due: 5, wasAll: false, ...p });

describe("who did what", () => {
  it("tells partial, finished, measured and changed apart", () => {
    expect(habitAlert(h({}))).toBe("habits");
    expect(habitAlert(h({ done: 5 }))).toBe("habits_done");
    expect(habitAlert(h({ done: 5, wasAll: true }))).toBe("habits_edit");
    expect(habitAlert(h({ done: 4, wasAll: true }))).toBe("habits_edit");
    expect(habitAlert(h({ ticks: 0, measures: 1, done: 1 }))).toBe("measure");
    expect(habitAlert(h({ ticks: 0, measures: 1, done: 5 }))).toBe("habits_done"); // the weigh-in was the last one
    expect(habitAlert(h({ ticks: 0 }))).toBeNull();
    expect(habitAlert(h({ done: 0 }))).toBeNull(); // everything unticked
  });
  it("names the day it's for", () => {
    expect(["2026-12-24", "2026-12-23", "2026-12-21", "2026-12-10"].map((d) => dayWord(d, T))).toEqual(["today", "yesterday", "Monday", "Thursday 10 December"]);
  });
  it("uses their whole preferred name, and shortens a long name rather than what they did", () => {
    expect(activityWords("Mary Jane", { kind: "food" }, T).title).toBe("Mary Jane logged food.");
    const long = activityWords("Bartholomew-Alexander Featherstonehaugh", { kind: "habits_done", habits: h({ done: 5 }) }, T).title;
    expect(long.length).toBeLessThanOrEqual(60);
    expect(long).toMatch(/… completed all their habits for today\.$/);
  });
});

describe("automatic messages", () => {
  it("quotes the real set and the right thing it beat", () => {
    expect(pbFacts({ kind: "reps_at_load", exerciseId: "a", setId: "b", loadKg: 41.25, reps: 9, previous: 7, value: 9 })).toEqual({ set: "41.25 kg for 9 reps", change: "Your previous best was 7 reps." });
    expect(pbFacts({ kind: "e1rm", exerciseId: "a", setId: "b", loadKg: 40, reps: 1, previous: 50, value: 51 })).toEqual({ set: "40 kg for 1 rep", change: "That's your strongest set yet." });
  });
  it("reads right for one, two and three sessions", () => {
    const line = DEFAULT_RULES.find((r) => r.trigger === "week_goal")!.lines[0]!;
    expect([1, 2, 3].map((n) => fillLine(line, { first: "Sam", sessions: n }))).toEqual([
      "That's your session in this week, Sam. Which one felt best?", "That's both sessions in this week, Sam. Which one felt best?", "That's all three sessions in this week, Sam. Which one felt best?"]);
  });
  it("puts the PB first, and leaves a sentence off rather than cutting it", () => {
    const hits = [{ trigger: "week_goal" as const, line: "week" }, { trigger: "pb" as const, line: "{lift} PB, {first}. {set}." }];
    expect(buildMessage(hits, EXAMPLE_VARS, 1)).toBe("Incline DB Press PB, Sam. 32.5 kg for 8 reps. That's all three sessions in for the week too.");
    const long = buildMessage([hits[0]!, { trigger: "pb", line: `{lift} {set} ${"a".repeat(140)}` }], EXAMPLE_VARS, 3);
    expect(long.length).toBeLessThanOrEqual(200);
    expect(long).not.toMatch(/session/);
  });
  it("the built-in lines pass their own checks, and the same event gets the same line", () => {
    for (const r of DEFAULT_RULES) expect([r.trigger, ruleProblems(r)]).toEqual([r.trigger, []]);
    expect(Object.keys(AUTO_META)).toHaveLength(DEFAULT_RULES.length);
    expect(pickLine(["a", "b", "c"], "x1")).toBe(pickLine(["a", "b", "c"], "x1"));
  });
  it("refuses lines that pretend Rhys watched, push for more, or give health advice", () => {
    const p = (s: string) => lineProblems("week_goal", s).length > 0;
    for (const s of ["I've just seen your week", "I noticed you trained", "Watching you train is great", "Fancy one more session?", "Don't break your streak", "How's the knee pain?", "Down on bodyweight too", "See https://x.test", "{kg} done", ""]) expect([s, p(s)]).toEqual([s, true]);
    expect(p("All your sessions are in, {first}. How are you feeling?")).toBe(false);
  });
  it("spots what needs Rhys", () => {
    for (const s of ["my shoulder hurts", "Bit of a twinge", "been really anxious", "off sick", "I gave up on Tuesday"]) expect([s, needsRhys([s])]).toEqual([s, true]);
    for (const s of ["I'll go heavier", "no pain at all", "each set felt good", "pain-free", null, undefined]) expect([s, needsRhys([s])]).toEqual([s, false]);
  });
  it("counts a week's goal by day, up to the plan", () => {
    const s = (day: string, n = 0) => ({ id: day + n, day, finishedAt: `${day}T1${n}:00:00Z` });
    const wk = [s("2026-12-21"), s("2026-12-21", 1), s("2026-12-23"), s("2026-12-24"), s("2026-12-25")];
    expect(weekGoalReached(wk, 3, "2026-12-24")).toBe("2026-12-24T10:00:00Z");
    expect(weekGoalReached(wk, 3, "2026-12-25")).toBeNull(); // extra
    expect(weekGoalReached(wk.slice(0, 3), 3, "2026-12-23")).toBeNull();
    expect(weekGoalReached(wk, 0, "2026-12-21")).toBeNull();
  });
});
