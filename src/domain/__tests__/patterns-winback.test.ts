import { describe, expect, it } from "vitest";
import {
  dismissUntil, highIsGood, insightPatterns, PATTERN_KEY_RE, runningDrops, spotPatterns, stepsDown, weekdayMisses, weekendHabits, type PatternFacts,
} from "../coaching/patterns";
import { howLong, liftJumps, stopped, winBackLink, winBackList, winBackStarter, type PastFacts } from "../coaching/winback";
import { fullWeeks } from "../coaching/radar";
import { addDays } from "../coaching/roadmap";
import type { CheckinTemplate, Question } from "../coaching/plans";
import type { ReviewSet } from "../coaching/checkin-insights";

const TODAY = "2026-12-10"; // a Thursday
const weeks = fullWeeks(TODAY, 6); // newest first, Monday to Sunday

const sc = (id: string, label: string, kind: Question["kind"] = "scale"): Question => ({ id, label, kind, required: true });
const FORM: CheckinTemplate = { title: "Weekly", dueDay: 7, sections: [{ id: "s", title: "S", questions: [sc("energy", "Energy"), sc("stress", "Stress"), sc("sleep", "Sleep"), sc("waist", "Waist", "number")] }], photos: { slots: [], extras: 0 } };
const ck = (dueOn: string, answers: Record<string, unknown>) => ({ id: dueOn, dueOn, sentOn: dueOn, answers, template: FORM });
const SUNDAYS = ["2026-11-15", "2026-11-22", "2026-11-29", "2026-12-06"];

const base = (over: Partial<PatternFacts> = {}): PatternFacts => ({
  id: "c1", name: "Sam", startOn: "2026-09-01", plannedPerWeek: 3, trainingDays: [], sessionDates: [], habits: [], habitDone: [],
  checkins: [], sleep: [], steps: [], dismissed: {}, ...over,
});

describe("pattern spotter", () => {
  it("spots a training day missed most weeks, only in weeks short of planned", () => {
    // Mon and Wed every week; Friday in 2 of the 6
    const dates = (fridays: number[], saturdays: number[] = []) => weeks.flatMap((w, i) => [
      w.from, addDays(w.from, 2), ...(fridays.includes(i) ? [addDays(w.from, 4)] : []), ...(saturdays.includes(i) ? [addDays(w.from, 5)] : []),
    ]);
    const f = (sessionDates: string[]) => base({ trainingDays: [1, 3, 5], sessionDates });
    expect(weekdayMisses(f(dates([0, 1])), TODAY)).toEqual([{ key: "weekday:5", text: "Misses Friday sessions most weeks (4 of the last 6)." }]);
    // 3 of 6 isn't most weeks
    expect(weekdayMisses(f(dates([0, 1, 2])), TODAY)).toEqual([]);
    // trained Saturday instead: planned sessions done, so Friday wasn't missed
    expect(weekdayMisses(f(dates([0, 1], [2, 3, 4, 5])), TODAY)).toEqual([]);
    // needs 4 whole weeks after they started, and something planned
    expect(weekdayMisses({ ...f(dates([])), startOn: weeks[2]!.from }, TODAY)).toEqual([]);
    expect(weekdayMisses({ ...f(dates([])), plannedPerWeek: 0 }, TODAY)).toEqual([]);
  });

  it("spots a scale answer that's dropped 3 check-ins running, never one where low is good", () => {
    const three = (e: number[], s: number[] = [5, 5, 5]) => SUNDAYS.slice(1).map((d, i) => ck(d, { energy: e[i], stress: s[i], sleep: 7 }));
    expect(runningDrops({ checkins: three([8, 7, 6]) })).toEqual([{ key: "drop:energy", text: "Energy's dropped 3 check-ins running (8, 7, 6).", overlaps: "mood" }]);
    expect(runningDrops({ checkins: three([8, 8, 6]) })).toEqual([]);
    expect(runningDrops({ checkins: three([8, 7, 6]).slice(1) })).toEqual([]);
    // stress going down is good news, so it's never a pattern
    expect(runningDrops({ checkins: three([7, 7, 7], [8, 6, 4]) })).toEqual([]);
    expect(highIsGood(sc("stress", "Stress"))).toBe(false);
    expect(highIsGood(sc("sleep", "Sleep quality"))).toBe(true);
    // a skipped answer isn't read as zero
    expect(runningDrops({ checkins: [ck(SUNDAYS[1]!, { energy: 8 }), ck(SUNDAYS[2]!, { energy: "" }), ck(SUNDAYS[3]!, { energy: 2 })] })).toEqual([]);
  });

  it("spots habits slipping at weekends in most weeks", () => {
    const habits = [{ id: "steps", label: "Steps", kind: "tick" as const, days: [] }];
    const ticks = (weekendWeeks: number[]) => weeks.slice(0, 4).flatMap((w, i) => Array.from({ length: 7 }, (_, k) => addDays(w.from, k))
      .filter((d, k) => k < 5 || weekendWeeks.includes(i)).map((day) => ({ day, key: "steps" })));
    expect(weekendHabits(base({ habits, habitDone: ticks([]) }), TODAY)?.text).toBe("Habits slip at weekends: 0% ticked on Saturdays and Sundays, 100% in the week (last 4 weeks).");
    // lower in only 2 of the 4 weeks: not a pattern
    expect(weekendHabits(base({ habits, habitDone: ticks([0, 1]) }), TODAY)).toBeNull();
    // weekday-only habits have no weekend to compare
    expect(weekendHabits(base({ habits: [{ ...habits[0]!, days: [1, 2, 3, 4, 5] }], habitDone: ticks([]) }), TODAY)).toBeNull();
  });

  it("spots steps down a third on the month before, with enough days logged", () => {
    const days = (from: number, n: number, steps: number) => Array.from({ length: n }, (_, i) => ({ day: addDays(TODAY, -(from + i)), steps }));
    expect(stepsDown({ steps: [...days(1, 10, 6000), ...days(30, 10, 9000)] }, TODAY)?.text).toBe("Steps are down 33% on the 4 weeks before (about 6,000 a day, from 9,000).");
    expect(stepsDown({ steps: [...days(1, 10, 6100), ...days(30, 10, 9000)] }, TODAY)).toBeNull();
    expect(stepsDown({ steps: [...days(1, 6, 3000), ...days(30, 10, 9000)] }, TODAY)).toBeNull();
  });

  it("reuses the check-in finder for drops, keeps one line per question, and drops what Rhys said Got it to", () => {
    const four = (e: number[]) => SUNDAYS.map((d, i) => ck(d, { energy: e[i], stress: 3, sleep: 7, waist: [90, 85, 80, 75][i] }));
    // 8, 7, 7, 5: down since the first, but not 3 running
    expect(insightPatterns(base({ checkins: four([8, 7, 7, 5]) }), TODAY)).toEqual([{ key: "trend:energy", text: expect.stringMatching(/^Energy: down 3 points, from 8 on 15 Nov to 5 on \d+ Dec, over 4 check-ins\. What's changed\?$/), overlaps: "mood" }]);
    // a body measurement going down is never read
    expect(JSON.stringify(spotPatterns(base({ checkins: four([7, 7, 7, 7]) }), TODAY))).not.toMatch(/Waist/);
    // 9, 8, 7, 6: both rules fire, one line shows
    const both = spotPatterns(base({ checkins: four([9, 8, 7, 6]) }), TODAY);
    expect(both.map((p) => p.key)).toEqual(["drop:energy"]);
    // Got it hides it for 21 days (today included), and the "since" line with it
    const until = dismissUntil(TODAY);
    expect(until).toBe(addDays(TODAY, 20));
    expect(spotPatterns(base({ checkins: four([9, 8, 7, 6]), dismissed: { "drop:energy": until } }), until)).toEqual([]);
    expect(spotPatterns(base({ checkins: four([9, 8, 7, 6]), dismissed: { "drop:energy": until } }), addDays(until, 1))).toHaveLength(1);
  });

  it("only takes pattern keys it could have made", () => {
    for (const k of ["weekday:5", "drop:energy", "trend:energy", "trend:log:habits", "habits:weekend", "steps:down", "sleep:missed"]) expect(PATTERN_KEY_RE.test(k), k).toBe(true);
    for (const k of ["weekday:8", "drop:", "anything", "drop:a b", "trend:x;drop table"]) expect(PATTERN_KEY_RE.test(k), k).toBe(false);
  });
});

/* ---------------- win-back ---------------- */

const set = (exerciseId: string, name: string, day: string, loadKg: number, reps: number, type = "working"): ReviewSet => ({ exerciseId, name, type, loadKg, reps, day });
const past = (over: Partial<PastFacts> = {}): PastFacts => ({
  id: "p1", name: "Jo Bloggs", status: "archived", archivedOn: "2026-10-01", pausedOn: null, endedOn: null, startOn: "2026-03-01",
  sets: [], lastContact: null, hiddenUntil: null, ...over,
});

describe("win-back list", () => {
  it("takes archived, ended and paused-for-a-month clients only", () => {
    expect(stopped(past(), TODAY)).toEqual({ why: "archived", on: "2026-10-01" });
    expect(stopped(past({ status: "active", archivedOn: null, endedOn: "2026-11-30" }), TODAY)).toEqual({ why: "ended", on: "2026-11-30" });
    // notice given, period not over yet
    expect(stopped(past({ status: "active", archivedOn: null, endedOn: TODAY }), TODAY)).toBeNull();
    expect(stopped(past({ status: "paused", archivedOn: null, pausedOn: addDays(TODAY, -29) }), TODAY)).toBeNull();
    expect(stopped(past({ status: "paused", archivedOn: null, pausedOn: addDays(TODAY, -30) }), TODAY)).toEqual({ why: "paused", on: addDays(TODAY, -30) });
    expect(stopped(past({ status: "active", archivedOn: null }), TODAY)).toBeNull();
  });

  it("says how long they were coached, rounded down", () => {
    expect(howLong("2026-03-01", "2026-03-05")).toBe("4 days");
    expect(howLong("2026-03-01", "2026-03-20")).toBe("2 weeks");
    expect(howLong("2026-03-01", "2026-10-01")).toBe("7 months");
    expect(howLong("2025-01-01", "2026-03-15")).toBe("1 year and 2 months");
  });

  it("quotes their two biggest real lift jumps, never warm-ups or technique sets", () => {
    const sets = [
      set("sq", "Squat", "2026-03-02", 60, 5), set("sq", "Squat", "2026-03-09", 62.5, 5), set("sq", "Squat", "2026-06-01", 85, 5),
      set("sq", "Squat", "2026-06-02", 120, 3, "warmup"), set("sq", "Squat", "2026-06-03", 110, 6, "restpause"),
      set("bp", "Bench press", "2026-03-03", 50, 8), set("bp", "Bench press", "2026-05-01", 55, 8),
      set("dl", "Deadlift", "2026-03-04", 100, 5), set("dl", "Deadlift", "2026-03-10", 120, 5), // only early sets: no jump
      set("row", "Row", "2026-03-04", 50, 10), set("row", "Row", "2026-05-04", 45, 10), // went down: not a win
      set("ohp", "Press", "2026-03-04", 30, 5), set("ohp", "Press", "2026-11-04", 50, 5), // after they stopped: not counted
    ];
    const j = liftJumps(sets, "2026-10-01");
    expect(j.map((x) => x.name)).toEqual(["Squat", "Bench press"]);
    expect(j[0]).toMatchObject({ was: { loadKg: 62.5, reps: 5, day: "2026-03-09" }, now: { loadKg: 85, reps: 5, day: "2026-06-01" } });
  });

  it("lists most recently stopped first, without anyone Rhys said Not now to", () => {
    const rows = winBackList([
      past({ id: "a", name: "Al", archivedOn: "2026-09-01" }),
      past({ id: "b", name: "Bea", archivedOn: "2026-11-01", lastContact: { on: "2026-11-20", note: "Back in Jan" } }),
      past({ id: "c", name: "Cy", hiddenUntil: addDays(TODAY, 59) }),
      past({ id: "d", name: "Di", status: "active", archivedOn: null }),
    ], TODAY);
    expect(rows.map((r) => r.name)).toEqual(["Bea", "Al"]);
    expect(rows[0]).toMatchObject({ why: "archived", stoppedOn: "2026-11-01", with: "8 months", lastContact: { on: "2026-11-20", note: "Back in Jan" } });
  });

  it("opens WhatsApp with a friendly hello and no numbers, weights or health words", () => {
    const t = winBackStarter("Jo Bloggs");
    expect(t).toMatch(/^Hi Jo, it's Rhys\./);
    expect(t).not.toMatch(/\d|kg|weigh|lbs|!/i);
    expect(winBackLink("Jo Bloggs")).toBe(`https://wa.me/?text=${encodeURIComponent(t)}`);
    expect(winBackLink("Jo", "447700900123")).toMatch(/^https:\/\/wa\.me\/447700900123\?text=/);
    expect(winBackLink("Jo", "not-a-number")).toMatch(/^https:\/\/wa\.me\/\?text=/);
  });
});
