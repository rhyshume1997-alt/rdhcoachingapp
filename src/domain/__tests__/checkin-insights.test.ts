import { describe, expect, it } from "vitest";
import {
  buildReview, checkinCharts, checkinsOnTime, findPatterns, habitAdherence, liftChange, logCharts, quote, sessionAdherence,
  type Chart, type ReviewCheckin, type ReviewSet,
} from "../coaching/checkin-insights";
import type { CheckinTemplate } from "../coaching/plans";

const END = "2026-12-10"; // a Thursday
const tpl = (qs: CheckinTemplate["sections"][number]["questions"]): CheckinTemplate => ({ title: "Check-in", dueDay: 7, sections: [{ id: "s", title: "", questions: qs }] as never, photos: { slots: [], extras: 0 } });
const energy = { id: "energy", kind: "scale" as const, label: "Energy", required: false };
const sleepQ = { id: "sleep", kind: "scale" as const, label: "Sleep", required: false };
const weight = { id: "wt", kind: "number" as const, label: "Average weight", unit: "kg", required: false, prefillFrom: "weight_avg" as const };

describe("sessions done of planned", () => {
  it("caps each week at planned, so extra sessions never make up for a missed week", () => {
    // week 1 (4–10 Dec): 5 sessions with 3 planned; week 2 (27 Nov–3 Dec): 1
    const sessionDates = ["2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07", "2026-12-08", "2026-11-28"];
    expect(sessionAdherence({ end: END, startedOn: "2026-11-27", plannedPerWeek: 3, sessionDates })).toEqual({ done: 4, planned: 6 });
  });
  it("only counts weeks since they started, and rest days never count against them", () => {
    // started 4 Dec: one week; trained 3 times, the other 4 days were rest
    expect(sessionAdherence({ end: END, startedOn: "2026-12-04", plannedPerWeek: 3, sessionDates: ["2026-12-04", "2026-12-06", "2026-12-09"] })).toEqual({ done: 3, planned: 3 });
  });
  it("says nothing when Rhys hasn't planned any", () => {
    expect(sessionAdherence({ end: END, startedOn: null, plannedPerWeek: 0, sessionDates: [] })).toBeNull();
  });
});

describe("habits and check-ins", () => {
  it("counts only the days a habit is set for", () => {
    const habits = [{ id: "steps", label: "Steps", kind: "tick" as const, days: [] }, { id: "mon", label: "Mondays", kind: "tick" as const, days: [1] }];
    const r = habitAdherence({ end: END, startedOn: "2026-12-04", habits, habitDone: [{ day: "2026-12-07", key: "mon" }, { day: "2026-12-08", key: "steps" }] });
    expect(r).toEqual({ done: 2, due: 8 }); // 7 days of steps + one Monday
  });
  it("counts a check-in on time only if it was sent by the day it was due", () => {
    const c = (dueOn: string, sentOn: string): ReviewCheckin => ({ id: dueOn, dueOn, sentOn, answers: {}, template: tpl([]) });
    const r = checkinsOnTime({ end: END, dueOn: "2026-12-13", startedOn: "2026-11-01", checkinDueDay: 7, checkins: [c("2026-11-15", "2026-11-15"), c("2026-11-22", "2026-11-24"), c("2026-12-13", "2026-12-10")] });
    // due 15, 22, 29 Nov, 6 Dec and 13 Dec in the window; 29 Nov and 6 Dec never came
    expect(r).toEqual({ onTime: 2, due: 5 });
  });
});

describe("lifts gone up", () => {
  const s = (exerciseId: string, day: string, loadKg: number, reps: number, type = "working"): ReviewSet => ({ exerciseId, name: exerciseId, type, loadKg, reps, day });
  it("compares best working sets, ignoring warm-ups and technique sets", () => {
    const sets = [
      s("press", "2026-11-01", 40, 8), s("press", "2026-12-01", 42.5, 8),
      // a heavy warm-up and a rest-pause set can't make the row look better
      s("row", "2026-11-01", 60, 8), s("row", "2026-12-01", 90, 8, "warmup"), s("row", "2026-12-02", 70, 20, "restpause"), s("row", "2026-12-03", 55, 8),
      // only trained recently: not compared
      s("curl", "2026-12-01", 15, 10),
    ];
    const r = liftChange(sets, END);
    expect(r.up).toBe(1);
    expect(r.of).toBe(2);
    expect(r.risers.map((x) => [x.name, x.now.loadKg, x.was.loadKg])).toEqual([["press", 42.5, 40]]);
  });
  it("uses the exercise actually done after a swap", () => {
    // the set row's exerciseId is the performed exercise, so a swap is its own lift
    const sets = [s("barbell", "2026-11-01", 80, 5), s("machine", "2026-12-01", 120, 5)];
    expect(liftChange(sets, END)).toMatchObject({ up: 0, of: 0 });
  });
});

describe("charts", () => {
  it("matches answers by question id across form versions and keeps the newest wording", () => {
    const old = tpl([{ ...energy, label: "Energy levels" }]);
    const now = tpl([energy, weight]);
    const cs: ReviewCheckin[] = [
      { id: "a", dueOn: "2026-11-22", sentOn: null, answers: { energy: 5, wt: 80 }, template: old },
      { id: "b", dueOn: "2026-11-29", sentOn: null, answers: { energy: "6", wt: "" }, template: now },
      { id: "c", dueOn: "2026-12-06", sentOn: null, answers: { energy: 7, wt: 79.6 }, template: now },
    ];
    const charts = checkinCharts(cs);
    expect(charts.find((c) => c.id === "energy")).toMatchObject({ label: "Energy", scale: true, points: [{ v: 5 }, { v: 6 }, { v: 7 }] });
    expect(charts.find((c) => c.id === "wt")).toMatchObject({ weight: true, points: [{ v: 80 }, { v: 79.6 }] });
  });
  it("charts logged sleep a week at a time, only with two weeks or more", () => {
    expect(logCharts({ end: END, startedOn: null, sleep: [{ day: "2026-12-09", hours: 7 }], habits: [], habitDone: [] })).toEqual([]);
    const c = logCharts({ end: END, startedOn: null, sleep: [{ day: "2026-12-09", hours: 7 }, { day: "2026-12-01", hours: 6 }, { day: "2026-12-02", hours: 6.5 }], habits: [], habitDone: [] });
    expect(c[0]).toMatchObject({ id: "log:sleep", points: [{ d: "2026-12-03", v: 6.3 }, { d: END, v: 7 }] });
  });
});

describe("patterns", () => {
  const chart = (id: string, label: string, vs: number[], extra: Partial<Chart> = {}): Chart =>
    ({ id, label, unit: "", scale: true, weight: false, points: vs.map((v, i) => ({ d: `2026-11-${String(10 + i * 7).padStart(2, "0")}`, v })), ...extra });
  const none = { end: END, startedOn: null, trainingDays: [], sessionDates: [], sleep: [] };

  it("needs at least three points", () => {
    expect(findPatterns([chart("energy", "Energy", [4, 7])], none)).toEqual([]);
    expect(findPatterns([chart("energy", "Energy", [4, 6, 7])], none)).toEqual(["Energy: up 3 points, from 4 on 10 Nov to 7 on 24 Nov, over 3 check-ins. What's changed?"]);
  });
  it("says nothing when the change didn't hold", () => {
    // up at the end, but only one later point is above the first
    expect(findPatterns([chart("energy", "Energy", [5, 4, 3, 7])], none)).toEqual([]);
  });
  it("never makes a pattern out of bodyweight", () => {
    expect(findPatterns([chart("wt", "Average weight", [82, 81, 80, 79], { scale: false, unit: "kg", weight: true })], none)).toEqual([]);
  });
  it("notes two answers moving together, without saying one caused the other", () => {
    const p = findPatterns([chart("sleep", "Sleep", [8, 7, 6]), chart("energy", "Energy", [6, 5, 4])], none);
    expect(p).toContain("Sleep (8, 7, 6) and energy (6, 5, 4) have both dropped over the last 3 check-ins, 10 Nov to 24 Nov. Have they noticed?");
  });
  it("links short sleep to missed training days only with three or more of them", () => {
    // Mondays and Wednesdays picked: three missed after short nights, three trained after longer ones
    const missed = ["2026-11-16", "2026-11-18", "2026-11-23"], trained = ["2026-11-25", "2026-11-30", "2026-12-02"];
    const f = { ...none, trainingDays: [1, 3], sessionDates: trained, sleep: [...missed.map((day) => ({ day, hours: 5.5 })), ...trained.map((day) => ({ day, hours: 7 }))] };
    expect(findPatterns([], f)[0]).toMatch(/^Sleep was under 6h the night before 3 of the 3 training days they missed and 0 of the 3 they trained, \d+ \w+ to \d+ \w+\. How were those days\?$/);
    expect(findPatterns([], { ...f, sleep: f.sleep.slice(1) })).toEqual([]);
    // nothing to compare with, or short nights either way: nothing's said
    expect(findPatterns([], { ...f, sleep: f.sleep.slice(0, 3) })).toEqual([]);
    expect(findPatterns([], { ...f, sleep: f.sleep.map((s) => ({ ...s, hours: 5.5 })) })).toEqual([]);
  });
});

describe("the whole review", () => {
  it("works from nothing logged without inventing anything", () => {
    const r = buildReview({ end: END, dueOn: "2026-12-13", startedOn: "2026-12-04", plannedPerWeek: 3, trainingDays: [], sessionDates: [], habits: [], habitDone: [], checkinDueDay: 7, checkins: [], sets: [], sleep: [] });
    expect(r.sessions).toEqual({ done: 0, planned: 3 });
    expect(r.lifts).toEqual({ up: 0, of: 0, risers: [] });
    expect(r.charts).toEqual([]);
    expect(r.patterns).toEqual([]);
  });
});

describe("quoting a set", () => {
  it("keeps the load as logged", () => {
    expect(quote({ loadKg: 46.25, reps: 8, day: END })).toBe("46.25kg × 8");
    expect(quote({ loadKg: 40, reps: 8, day: END })).toBe("40kg × 8");
  });
});
