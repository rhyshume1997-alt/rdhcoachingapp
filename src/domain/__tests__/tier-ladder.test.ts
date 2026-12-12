import { describe, expect, it } from "vitest";
import {
  adherenceParts, checkinsNeeded, cleanSettings, DEFAULT_RULES, DEFAULT_SETTINGS, ladderStatus, moveReasons, movedUpLine, picksFor, readSettings, rulesProblem, scoreAnswer,
  type LadderFacts, type LadderSettings,
} from "../coaching/tier-ladder";
import type { Question } from "../coaching/plans";

// Saturday 12 December 2026. The last 4 full weeks are 9 Nov to 6 Dec; check-in day is Sunday.
const TODAY = "2026-12-12";
const SUNDAYS = ["2026-12-06", "2026-11-29", "2026-11-22", "2026-11-15", "2026-11-08", "2026-11-01", "2026-10-25", "2026-10-18"];
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const between = (from: string, to: string) => { const out: string[] = []; for (let d = from; d <= to; d = addDays(d, 1)) out.push(d); return out; };

const onPlan: Question = { id: "d_adherence", kind: "choice", label: "On plan today?", required: false, options: ["On plan", "Mostly", "Off"] };
const weekly: Question = { id: "adherence", kind: "choice", label: "Adherence to the plan?", required: true, options: ["Fully", "Mostly", "Off"] };
const daysOn: Question = { id: "days_on_plan", kind: "choice", label: "Days on plan", required: true, options: ["7", "6", "5", "4", "3 or fewer"] };
const energy: Question = { id: "energy", kind: "scale", label: "Energy", required: true, low: "Flat", high: "Flying" };

/** Someone who's done everything: 10 weeks on the tier, every check-in on time, 3 sessions a week, every habit, all "On plan". */
function facts(over: Partial<LadderFacts> = {}): LadderFacts {
  const days = between("2026-10-01", "2026-12-11");
  return {
    status: "active", joined: true, joinedOn: "2026-09-01", tierSince: "2026-10-01",
    tier: { id: "t1", name: "The Foundation" }, next: { id: "t2", name: "The Standard" },
    understands: true, plannedPerWeek: 3,
    sessionDates: days.filter((d) => [1, 3, 5].includes(new Date(`${d}T12:00:00Z`).getUTCDay())),
    habits: [{ id: "water", label: "Water", kind: "tick", days: [] }, { id: "walk", label: "Walk", kind: "tick", days: [1, 3, 5] }],
    habitDone: days.flatMap((d) => [{ day: d, key: "water" }, { day: d, key: "walk" }]),
    checkinDueDay: 7,
    checkins: SUNDAYS.map((d) => ({ dueOn: d, sentOn: d, answers: { adherence: "Fully" }, questions: [weekly] })),
    daily: days.map((d) => ({ day: d, answers: { d_adherence: "On plan" }, questions: [onPlan] })),
    picks: { daily: ["d_adherence"], checkin: ["adherence"] },
    food: [], targets: null,
    ...over,
  };
}
const status = (f: LadderFacts, s: LadderSettings = DEFAULT_SETTINGS) => ladderStatus(f, s, TODAY);
const rule = (f: LadderFacts, id: string, s?: LadderSettings) => status(f, s).rules.find((r) => r.id === id)!;

describe("the ladder", () => {
  it("is ready when every rule passes, with a plain line for each", () => {
    const s = status(facts());
    expect(s.ready).toBe(true);
    expect(s.blocked).toBeNull();
    expect(s.rules.map((r) => r.text)).toEqual([
      "Time on The Foundation: 10 weeks. Needs 8.",
      "Check-ins on time: 8 of the last 8. Needs 7.",
      "Planned sessions done: 12 of 12 over the last 4 weeks. Needs 11.",
      "Daily habits: 100% ticked over the last 4 weeks. Needs 80%.",
      "Adherence: 100% over the last 4 weeks. Needs 80%.",
      "Understands this level: ticked.",
    ]);
    expect(moveReasons(s)[4]).toBe("Adherence: 100% over the last 4 weeks. Needs 80%. Daily answers 100% (28), check-in answers 100% (4).");
  });

  it("needs 8 weeks on the tier, counted from the later of joining and reaching it", () => {
    expect(rule(facts({ tierSince: "2026-10-20" }), "time")).toMatchObject({ state: "fail", text: "Time on The Foundation: 7 weeks. Needs 8." });
    // reached the tier long ago, but only joined the app 6 weeks back
    const late = facts({ tierSince: "2026-01-01", joinedOn: "2026-10-31" });
    expect(rule(late, "time")).toMatchObject({ state: "fail", text: "Time on The Foundation: 6 weeks. Needs 8." });
    expect(status(late).countsFrom).toBe("2026-10-31");
  });

  it("takes 7 of the last 8 check-ins on time (a floor), and late ones don't count", () => {
    const sevenOnTime = facts({ checkins: facts().checkins.map((c, i) => (i === 3 ? { ...c, sentOn: addDays(c.dueOn, 1) } : c)) });
    expect(rule(sevenOnTime, "checkins")).toMatchObject({ state: "pass", text: "Check-ins on time: 7 of the last 8. Needs 7." });
    const sixOnTime = facts({ checkins: facts().checkins.slice(2) });
    expect(rule(sixOnTime, "checkins")).toMatchObject({ state: "fail", text: "Check-ins on time: 6 of the last 8. Needs 7." });
    // sent early is on time
    const early = facts({ checkins: facts().checkins.map((c) => ({ ...c, sentOn: addDays(c.dueOn, -1) })) });
    expect(rule(early, "checkins").state).toBe("pass");
    expect(checkinsNeeded({ checkinsPct: 90, checkinsOf: 8 })).toBe(7);
    expect(checkinsNeeded({ checkinsPct: 100, checkinsOf: 8 })).toBe(8);
    expect(checkinsNeeded({ checkinsPct: 75, checkinsOf: 4 })).toBe(3);
  });

  it("doesn't judge today's check-in until it's in, and never counts weeks before the tier", () => {
    // Sunday 13th: today's isn't in yet, so last week's is the newest looked at
    const sun = ladderStatus(facts(), DEFAULT_SETTINGS, "2026-12-13").rules.find((r) => r.id === "checkins")!;
    expect(sun.text).toBe("Check-ins on time: 8 of the last 8. Needs 7.");
    const sent = facts({ checkins: [{ dueOn: "2026-12-13", sentOn: "2026-12-13", answers: {}, questions: [] }, ...facts().checkins] });
    expect(ladderStatus(sent, DEFAULT_SETTINGS, "2026-12-13").rules.find((r) => r.id === "checkins")!.text).toBe("Check-ins on time: 8 of the last 8. Needs 7.");
    // on the tier since 1 Nov: only 6 Sundays count, so 7 can't be reached yet
    const newer = facts({ tierSince: "2026-11-01" });
    expect(rule(newer, "checkins")).toMatchObject({ state: "fail", text: "Check-ins on time: 6 of 6 so far. Needs 7 of the last 8." });
  });

  it("caps sessions at planned each week, so extra never makes up for a missed week", () => {
    const weeks = [["2026-11-09", 5], ["2026-11-16", 1], ["2026-11-23", 3], ["2026-11-30", 3]] as const;
    const sessionDates = weeks.flatMap(([mon, n]) => Array.from({ length: n }, (_, i) => addDays(mon, i)));
    expect(rule(facts({ sessionDates }), "sessions")).toMatchObject({ state: "fail", text: "Planned sessions done: 10 of 12 over the last 4 weeks. Needs 11." });
    // a rest day is never a miss: three sessions on any days of the week is the full week
    expect(rule(facts({ sessionDates: weeks.flatMap(([mon]) => [addDays(mon, 4), addDays(mon, 5), addDays(mon, 6)]) }), "sessions").state).toBe("pass");
    expect(rule(facts({ plannedPerWeek: 0 }), "sessions")).toMatchObject({ state: "skip" });
    // new to the tier this week: no full weeks yet, and it says so plainly
    expect(rule(facts({ tierSince: "2026-12-08" }), "sessions")).toMatchObject({ state: "fail", text: "Planned sessions done: no full weeks on this tier yet. Needs 11 of 12 over 4 weeks." });
  });

  it("counts habit days only on the days each habit is due", () => {
    // the walk is Monday, Wednesday and Friday: missing it on the other days is no miss
    const f = facts({ habitDone: facts().habitDone.filter((h) => h.key === "water" || [1, 3, 5].includes(new Date(`${h.day}T12:00:00Z`).getUTCDay())) });
    expect(rule(f, "habits").state).toBe("pass");
    // 28 water days and 12 walk days. Water missed on 9 days: 31 of 40 is 77.5%, shown as 77
    const missed = new Set(between("2026-11-09", "2026-11-17"));
    const g = facts({ habitDone: facts().habitDone.filter((h) => !(h.key === "water" && missed.has(h.day))) });
    expect(rule(g, "habits")).toMatchObject({ state: "fail", text: "Daily habits: 77% ticked over the last 4 weeks. Needs 80%." });
    // missed on 8: 32 of 40 is exactly 80%, which passes
    const h = facts({ habitDone: facts().habitDone.filter((x) => !(x.key === "water" && missed.has(x.day) && x.day !== "2026-11-17")) });
    expect(rule(h, "habits")).toMatchObject({ state: "pass", text: "Daily habits: 80% ticked over the last 4 weeks. Needs 80%." });
    expect(rule(facts({ habitDone: [] }), "habits")).toMatchObject({ state: "fail", text: "Daily habits: 0% ticked over the last 4 weeks. Needs 80%." });
    expect(rule(facts({ habits: [] }), "habits").state).toBe("skip");
  });

  it("scores a choice by its place in the list and a scale by where it sits", () => {
    expect([scoreAnswer(onPlan, "On plan"), scoreAnswer(onPlan, "Mostly"), scoreAnswer(onPlan, "Off")]).toEqual([1, 0.5, 0]);
    expect(daysOn.options!.map((o) => scoreAnswer(daysOn, o))).toEqual([1, 0.75, 0.5, 0.25, 0]);
    expect([scoreAnswer(energy, 1), scoreAnswer(energy, 10), scoreAnswer(energy, 4)]).toEqual([0, 1, 1 / 3]);
    expect(scoreAnswer(onPlan, "Something else")).toBeNull();
    expect(scoreAnswer({ ...onPlan, kind: "text" }, "On plan")).toBeNull();
    expect(scoreAnswer(undefined, "On plan")).toBeNull();
  });

  it("averages the adherence parts that have data, and skips the rule with none", () => {
    // daily all "Mostly" (50%), weekly all "Fully" (100%): 75%, under 80
    const f = facts({ daily: facts().daily.map((d) => ({ ...d, answers: { d_adherence: "Mostly" } })) });
    expect(rule(f, "adherence")).toMatchObject({ state: "fail", text: "Adherence: 75% over the last 4 weeks. Needs 80%." });
    // nothing picked and no food: not counted, and it doesn't hold them back
    const none = facts({ picks: { daily: [], checkin: [] } });
    expect(rule(none, "adherence")).toMatchObject({ state: "skip", text: "Adherence: nothing to go on yet, so this isn't counted." });
    expect(status(none).ready).toBe(true);
    // only the weekly question picked: the daily part is left out, not counted as zero
    expect(adherenceParts(facts({ picks: { daily: [], checkin: ["adherence"] } }), "2026-10-01", TODAY, 4).parts).toEqual({ daily: null, checkin: 1, food: null });
  });

  it("counts food targets hit when there are targets and macros logged, training or rest by the day", () => {
    const targets = { training: { proteinG: 160, carbsG: 250, fatG: 70, daysPerWeek: 3 }, rest: { proteinG: 160, carbsG: 180, fatG: 70, daysPerWeek: 4 } };
    const f = facts({
      picks: { daily: [], checkin: [] }, targets, sessionDates: ["2026-11-30"],
      food: [
        { day: "2026-11-30", proteinG: 160, carbsG: 250, fatG: 70 }, // training day, on numbers
        { day: "2026-12-01", proteinG: 160, carbsG: 180, fatG: 70 }, // rest day, on numbers
        { day: "2026-12-02", proteinG: 160, carbsG: 250, fatG: 70 }, // rest day with training numbers: off
        { day: "2026-12-03", proteinG: null, carbsG: null, fatG: null }, // calories only: can't be judged
        { day: "2026-10-10", proteinG: 160, carbsG: 180, fatG: 70 }, // outside the 4 weeks
      ],
    });
    const p = adherenceParts(f, "2026-10-01", TODAY, 4);
    expect(p.counts.food).toBe(3);
    expect(p.parts.food).toBeCloseTo(2 / 3);
    expect(rule(f, "adherence")).toMatchObject({ state: "fail", text: "Adherence: 66% over the last 4 weeks. Needs 80%.", more: "Food targets hit 66% (3 days)." });
    // no targets: food isn't part of it
    expect(adherenceParts(facts({ targets: null, food: f.food }), "2026-10-01", TODAY, 4).parts.food).toBeNull();
  });

  it("needs Rhys's tick before anyone moves", () => {
    const s = status(facts({ understands: false }));
    expect(s.ready).toBe(false);
    expect(s.rules.find((r) => r.id === "understands")!.text).toBe("Understands this level: not ticked yet.");
  });

  it("never moves someone who hasn't joined, is paused or archived, or is at the top", () => {
    expect(status(facts({ status: "paused" }))).toMatchObject({ ready: false, blocked: "Their coaching's paused." });
    expect(status(facts({ status: "archived" }))).toMatchObject({ ready: false, blocked: "They're archived." });
    expect(status(facts({ joined: false, joinedOn: null }))).toMatchObject({ ready: false, blocked: "They haven't joined the app yet.", rules: [] });
    expect(status(facts({ next: null }))).toMatchObject({ ready: false, blocked: "The Foundation is the top tier." });
    expect(status(facts({ tier: null }))).toMatchObject({ ready: false, blocked: "They're not on a tier yet." });
  });

  it("uses Rhys's numbers", () => {
    const s: LadderSettings = { ...DEFAULT_SETTINGS, rules: { ...DEFAULT_RULES, weeksOnTier: 12, checkinsPct: 100 } };
    const st = status(facts({ checkins: facts().checkins.slice(1) }), s);
    expect(st.rules[0]!.text).toBe("Time on The Foundation: 10 weeks. Needs 12.");
    expect(st.rules[1]!.text).toBe("Check-ins on time: 7 of the last 8. Needs 8.");
    expect(st.ready).toBe(false);
  });
});

describe("Rhys's settings", () => {
  const T1 = "11111111-1111-4111-8111-111111111111";
  it("checks the numbers and drops picks for tiers that aren't his", () => {
    expect(rulesProblem(DEFAULT_RULES)).toBeNull();
    expect(rulesProblem({ ...DEFAULT_RULES, checkinsPct: 120 })).toBe("Check-ins on time, % should be a whole number from 0 to 100.");
    expect(rulesProblem({ ...DEFAULT_RULES, weeksOnTier: 0 })).toMatch(/Weeks on their tier/);
    expect(cleanSettings({ on: true, rules: { ...DEFAULT_RULES, habitsPct: 1.5 } }, [T1])).toBeNull();
    const s = cleanSettings({ on: false, rules: DEFAULT_RULES, picks: { [T1]: { daily: ["d_adherence", "d_adherence", "bad id!"], checkin: ["adherence"] }, "22222222-2222-4222-8222-222222222222": { daily: ["x"], checkin: [] } } }, [T1]);
    expect(s).toEqual({ on: false, rules: DEFAULT_RULES, picks: { [T1]: { daily: ["d_adherence"], checkin: ["adherence"] } } });
  });

  it("reads a missing or odd row as the defaults, switched on", () => {
    expect(readSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(readSettings({ enabled: false, rules: { weeksOnTier: 10, checkinsPct: "x", picks: { [T1]: { daily: ["a"], checkin: [] } } } }))
      .toEqual({ on: false, rules: { ...DEFAULT_RULES, weeksOnTier: 10 }, picks: { [T1]: { daily: ["a"], checkin: [] } } });
  });

  it("starts each tier on the adherence questions Rhys named, until he picks his own", () => {
    expect(picksFor(DEFAULT_SETTINGS, T1, [onPlan, energy], [weekly, daysOn])).toEqual({ daily: ["d_adherence"], checkin: ["adherence", "days_on_plan"] });
    expect(picksFor({ ...DEFAULT_SETTINGS, picks: { [T1]: { daily: [], checkin: ["energy"] } } }, T1, [onPlan], [weekly])).toEqual({ daily: [], checkin: ["energy"] });
  });

  it("words the client's line plainly", () => {
    expect(movedUpLine("The Standard")).toBe("You've moved up to The Standard.");
  });
});
