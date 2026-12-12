import { describe, expect, it } from "vitest";
import {
  adherenceBuckets, atRiskOn, averageChurn, change, checkinDues, checkinStats, clientAdherence, cohorts, countedWeeks, invites, lastFullWeeks,
  lastMonths, line, liftsUp, median, moneyEstimate, monthly, movement, parsePeriod, parsePrice, pausedRanges, pauseOutcomes, percentile,
  periodRanges, replyTrend, riskByWeek, stintsOf, tenure, toCsv,
  type AdherenceClient, type CheckinClient, type ClientFacts, type RiskHistoryClient, type StatusEvent, type Stint,
} from "../business/insights";
import { habitSignal, sessionSignal } from "../coaching/radar";
import type { HabitDef } from "../coaching/plans";

const client = (id: string, startOn: string | null, extra: Partial<ClientFacts> = {}): ClientFacts =>
  ({ id, name: id, status: "active", tierId: "t1", startOn, joinedOn: startOn, invitedOn: null, endedOn: null, ...extra });
const ev = (clientId: string, from: StatusEvent["from"], to: StatusEvent["to"], on: string): StatusEvent => ({ clientId, from, to, on, backfilled: false });
const stint = (from: string, to: string | null = null, returning = false): Stint => ({ clientId: "x", from, to, returning });

describe("periods", () => {
  it("defaults to 90 days and compares with the same length before", () => {
    expect(parsePeriod("nope")).toBe("90d");
    expect(periodRanges("30d", "2026-12-11")).toEqual({ now: { from: "2026-11-12", to: "2026-12-11" }, before: { from: "2026-10-13", to: "2026-11-11" } });
    expect(lastMonths("2026-12-11", 3)).toEqual(["2026-10", "2026-11", "2026-12"]);
    expect(lastFullWeeks("2026-12-11", 2)).toEqual(["2026-11-23", "2026-11-30"]); // the 11th is a Friday
  });
});

describe("stints and churn", () => {
  it("ends a stint when archived and starts a returning one when they come back", () => {
    const s = stintsOf(client("a", "2026-01-05"), [ev("a", null, "active", "2026-01-05"), ev("a", "active", "archived", "2026-03-10"), ev("a", "archived", "active", "2026-06-01")]);
    expect(s).toEqual([
      { clientId: "a", from: "2026-01-05", to: "2026-03-10", returning: false },
      { clientId: "a", from: "2026-06-01", to: null, returning: true },
    ]);
  });
  it("uses ended_on when there's no event on record, and ignores people who never started", () => {
    expect(stintsOf(client("a", "2026-01-05", { status: "archived", endedOn: "2026-02-01" }), [])).toEqual([{ clientId: "a", from: "2026-01-05", to: "2026-02-01", returning: false }]);
    expect(stintsOf(client("b", null), [])).toEqual([]);
  });
  it("gives no churn figure for a month with nobody on the books on the 1st (never 0%, never divide by zero)", () => {
    const rows = monthly([[stint("2026-03-10", "2026-03-20")]], ["2026-03"], "2026-12-11");
    expect(rows[0]).toMatchObject({ start: 0, joined: 1, left: 1, churn: null, partial: false });
    expect(averageChurn(rows)).toBeNull();
  });
  it("is left in the month ÷ on the books on the 1st", () => {
    const all = [[stint("2026-01-01", "2026-04-15")], [stint("2026-01-01")], [stint("2026-01-01")], [stint("2026-01-01", "2026-04-01")]];
    const [apr] = monthly(all, ["2026-04"], "2026-12-11");
    // someone who leaves on the 1st wasn't on the books that day
    expect(apr).toMatchObject({ start: 3, left: 2, churn: 66.7 });
    expect(averageChurn([apr!, { ...apr!, churn: 10 }])).toBe(38.4);
    const [may] = monthly(all, ["2026-05"], "2026-12-11");
    expect(may).toMatchObject({ start: 2, left: 0, churn: 0 });
  });
  it("counts came back separately from new", () => {
    expect(movement([[stint("2026-01-01", "2026-02-01"), stint("2026-03-01", null, true)], [stint("2026-03-05")]], { from: "2026-03-01", to: "2026-03-31" }))
      .toEqual({ joined: 1, back: 1, left: 0, net: 2 });
  });
});

describe("cohorts", () => {
  it("is the share still on the books 3, 6 and 12 months after their own start, once everyone's had that long", () => {
    const all = [
      [stint("2026-01-10", "2026-03-01")], // gone before 3 months
      [stint("2026-01-20", "2026-05-01")], // here at 3 (20 Apr), gone by 6
      [stint("2026-01-31")], // still here
      [stint("2026-02-01")],
    ];
    const [jan, feb] = cohorts(all, ["2026-01", "2026-02"], "2026-08-15");
    expect(jan).toEqual({ month: "2026-01", size: 3, m3: 67, m6: 33, m12: null });
    // February's 6 months aren't up for everyone until 31 Aug
    expect(feb).toEqual({ month: "2026-02", size: 1, m3: 100, m6: null, m12: null });
  });
  it("puts someone who came back in the cohort of their first start", () => {
    const [jan] = cohorts([[stint("2026-01-05", "2026-02-01"), stint("2026-05-01", null, true)]], ["2026-01"], "2026-12-11");
    expect(jan).toMatchObject({ size: 1, m3: 0, m6: 100 });
  });
  it("adds up tenure across stints, for those here now and those who've left", () => {
    const t = tenure([[stint("2026-01-01", "2026-01-31")], [stint("2026-01-01", "2026-01-11"), stint("2026-12-01", null, true)]], "2026-12-11");
    expect(t.left).toEqual({ count: 1, avgDays: 30, medianDays: 30 });
    expect(t.current).toEqual({ count: 1, avgDays: 20, medianDays: 20 });
  });
});

describe("invites and pauses", () => {
  it("is joined of invited in the range, and the average days it took", () => {
    const cs = [client("a", "2026-03-04", { invitedOn: "2026-03-01" }), client("b", null, { invitedOn: "2026-03-02", joinedOn: null }), client("c", "2026-03-10", { invitedOn: "2026-02-01" })];
    expect(invites(cs, { from: "2026-03-01", to: "2026-03-31" })).toEqual({ invited: 2, joined: 1, rate: 50, avgDays: 3 });
  });
  it("follows each pause to what came next", () => {
    const evs = [ev("a", "active", "paused", "2026-01-01"), ev("a", "paused", "active", "2026-02-01"), ev("a", "active", "paused", "2026-05-01"), ev("a", "paused", "archived", "2026-06-01"), ev("b", "active", "paused", "2026-07-01")];
    expect(pauseOutcomes(evs)).toEqual({ pauses: 3, left: 1, back: 1, still: 1, since: "2026-01-01" });
    expect(pausedRanges("a", evs, null, "2026-12-11")).toEqual([{ from: "2026-01-01", to: "2026-01-31" }, { from: "2026-05-01", to: "2026-05-31" }]);
    expect(pausedRanges("b", evs, "2026-07-01", "2026-12-11")).toEqual([{ from: "2026-07-01", to: "2026-12-11" }]);
  });
});

describe("percentiles", () => {
  it("interpolates between ranks like PERCENTILE.INC", () => {
    expect(percentile([], 0.9)).toBeNull();
    expect(percentile([5], 0.9)).toBe(5);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.9)).toBeCloseTo(9.1);
  });
});

describe("check-ins", () => {
  const base: CheckinClient = { clientId: "a", dueDay: 5, startOn: "2026-11-01", endedOn: null, paused: [], checkins: [] };
  const k = (dueOn: string, submittedAt: string, repliedAt: string | null, extras = { loom: false, numbers: false, photos: false }) =>
    ({ dueOn, sentOn: submittedAt.slice(0, 10), submittedAt, repliedAt, extras, answers: null });
  it("judges a due day once the grace has gone, and counts one sent within the grace as sent but not on time", () => {
    const f = { ...base, checkins: [k("2026-11-06", "2026-11-06T09:00:00Z", null), k("2026-11-20", "2026-11-21T09:00:00Z", null)] };
    const dues = checkinDues(f, { from: "2026-11-01", to: "2026-12-11" }, "2026-12-11");
    // Fridays: 6, 13, 20, 27 Nov, 4 Dec (judged: 4 Dec + 2 < 11 Dec); 11 Dec isn't judged yet
    expect(dues.map((d) => [d.dueOn, d.sent, d.onTime])).toEqual([
      ["2026-11-06", true, true], ["2026-11-13", false, false], ["2026-11-20", true, false], ["2026-11-27", false, false], ["2026-12-04", false, false],
    ]);
  });
  it("skips paused days and days after they left", () => {
    const f = { ...base, paused: [{ from: "2026-11-10", to: "2026-11-30" }], endedOn: "2026-12-01" };
    expect(checkinDues(f, { from: "2026-11-01", to: "2026-12-11" }, "2026-12-11").map((d) => d.dueOn)).toEqual(["2026-11-06"]);
  });
  it("gives reply time as median and 90th percentile hours, and the share of replies with extras", () => {
    const f = { ...base, checkins: [
      k("2026-11-06", "2026-11-06T09:00:00Z", "2026-11-06T19:00:00Z", { loom: true, numbers: false, photos: false }),
      k("2026-11-13", "2026-11-13T09:00:00Z", "2026-11-14T09:00:00Z"),
      k("2026-11-20", "2026-11-20T09:00:00Z", "2026-11-20T11:00:00Z", { loom: false, numbers: true, photos: true }),
      k("2026-11-27", "2026-11-27T09:00:00Z", null),
    ] };
    const s = checkinStats([f], { from: "2026-11-01", to: "2026-11-30" }, "2026-12-11");
    expect(s).toMatchObject({ due: 4, sent: 4, onTime: 4, sentPct: 100, replies: 3, medianHours: 10, p90Hours: 21.2, loomPct: 33, numbersPct: 33, photosPct: 33, anyExtraPct: 67 });
    expect(replyTrend([f], ["2026-11-02", "2026-11-09", "2026-11-23"])).toEqual([
      { week: "2026-11-02", value: 10, n: 1 }, { week: "2026-11-09", value: 24, n: 1 }, { week: "2026-11-23", value: null, n: 0 },
    ]);
  });
});

describe("adherence", () => {
  const habits: HabitDef[] = [{ id: "steps", label: "Steps", kind: "tick", days: [] }, { id: "mob", label: "Mobility", kind: "tick", days: [1, 3, 5] }];
  const f: AdherenceClient = {
    clientId: "a", startOn: "2026-11-01", endedOn: null, paused: [], planned: 3,
    sessions: { "2026-11-02": 5, "2026-11-09": 1, "2026-11-16": 3 },
    habits, ticks: { "2026-11-02|steps": 7, "2026-11-02|mob": 9, "2026-11-09|steps": 2 },
    hasTargets: true, foodDays: { "2026-11-02": 7, "2026-11-09": 3 },
  };
  const r = { from: "2026-11-01", to: "2026-11-22" };
  it("counts full weeks only, after they started and outside pauses", () => {
    expect(countedWeeks(f, r, "2026-12-11")).toEqual(["2026-11-02", "2026-11-09", "2026-11-16"]);
    expect(countedWeeks({ ...f, paused: [{ from: "2026-11-12", to: "2026-11-12" }] }, r, "2026-12-11")).toEqual(["2026-11-02", "2026-11-16"]);
    expect(countedWeeks(f, r, "2026-11-20")).toEqual(["2026-11-02", "2026-11-09"]);
  });
  it("caps sessions at what was planned each week, so extra never counts", () => {
    const a = clientAdherence(f, r, "2026-12-11");
    expect(a.sessions).toEqual({ done: 3 + 1 + 3, planned: 9 });
    // habits: 7 + 3 due a week; mobility ticks capped at 3
    expect(a.habits).toEqual({ done: 7 + 3 + 2, due: 30 });
    expect(a.food).toEqual({ days: 10, of: 21 });
  });
  it("buckets clients by share of planned sessions done, never over 100%", () => {
    const rows = [clientAdherence(f, r, "2026-12-11"), clientAdherence({ ...f, sessions: { "2026-11-02": 9, "2026-11-09": 9, "2026-11-16": 9 } }, r, "2026-12-11"), clientAdherence({ ...f, planned: 0 }, r, "2026-12-11")];
    expect(adherenceBuckets(rows).map((b) => b.n)).toEqual([0, 0, 0, 1, 1]);
  });
  it("counts a client's lifts as going up when more are up than not", () => {
    expect(liftsUp([{ up: 3, of: 4 }, { up: 2, of: 4 }, { up: 0, of: 0 }])).toEqual({ up: 1, of: 2, pct: 50 });
  });
});

describe("at risk, week by week", () => {
  const habits: HabitDef[] = [{ id: "steps", label: "Steps", kind: "tick", days: [] }, { id: "mob", label: "Mobility", kind: "tick", days: [2, 4] }];
  const f = (sessions: Record<string, number>, ticks: Record<string, number>): RiskHistoryClient => ({
    clientId: "a", name: "A", startOn: "2026-08-03", joinedOn: "2026-08-03", stints: [stint("2026-08-03")], paused: [], plannedPerWeek: 3,
    sessions, habits, ticks, checkinDueDay: null, questions: [], checkins: [], cancelledOn: [],
  });
  const weeks = ["2026-10-26", "2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23", "2026-11-30"];
  it("agrees with the radar's own session and habit rules", () => {
    for (const [s, t] of [[[3, 3, 3, 3, 1, 0], [7, 7, 7, 7, 2, 2]], [[3, 3, 3, 3, 3, 3], [7, 7, 7, 7, 7, 7]], [[3, 2, 3, 2, 2, 1], [7, 7, 7, 7, 3, 2]]] as const) {
      const c = f(Object.fromEntries(weeks.map((w, i) => [w, s[i]!])), Object.fromEntries(weeks.flatMap((w, i) => [[`${w}|steps`, t[i]!], [`${w}|mob`, Math.min(2, t[i]!)]])));
      const day = "2026-12-07";
      const dates = weeks.flatMap((w, i) => Array.from({ length: s[i]! }, () => w));
      const done = weeks.flatMap((w, i) => [
        ...Array.from({ length: t[i]! }, (_, d) => ({ day: new Date(Date.parse(`${w}T12:00:00Z`) + d * 86_400_000).toISOString().slice(0, 10), key: "steps" })),
        ...[1, 3].slice(0, Math.min(2, t[i]!)).map((d) => ({ day: new Date(Date.parse(`${w}T12:00:00Z`) + d * 86_400_000).toISOString().slice(0, 10), key: "mob" })),
      ]);
      const radar = !!sessionSignal({ startOn: "2026-08-03", plannedPerWeek: 3, sessionDates: dates }, day) || !!habitSignal({ startOn: "2026-08-03", habits, habitDone: done }, day);
      expect(atRiskOn(c, day)).toBe(radar);
    }
  });
  it("counts nobody before they're past their first two weeks, or once they've left", () => {
    const c = { ...f({}, {}), startOn: "2026-11-30", joinedOn: "2026-11-30", checkinDueDay: 1 };
    expect(atRiskOn(c, "2026-12-07")).toBe(false);
    expect(riskByWeek([{ ...f({ "2026-10-26": 3 }, {}), stints: [stint("2026-08-03", "2026-11-01")] }], ["2026-12-07"])).toEqual([{ week: "2026-12-07", value: 0, n: 0 }]);
  });
});

describe("money and words", () => {
  it("estimates from Rhys's tier prices only", () => {
    const e = moneyEstimate([{ tierId: "a" }, { tierId: "a" }, { tierId: "b" }, { tierId: null }], { a: 10000, b: 20000 }, { count: 2, avgDays: 365, medianDays: 365 });
    expect(e).toEqual({ priced: 3, unpriced: 1, monthlyPence: 40000, perClientPence: 13333, lifetimePence: 159996, lifetimeMonths: 12 });
    expect(moneyEstimate([{ tierId: "a" }], {}, { count: 0, avgDays: null, medianDays: null }).monthlyPence).toBeNull();
  });
  it("uses a client's own price first, and their tier's only when they have none", () => {
    const e = moneyEstimate([{ tierId: "a", pence: 15000 }, { tierId: "a", pence: null }, { tierId: null, pence: 9000 }, { tierId: null }], { a: 10000 }, { count: 0, avgDays: null, medianDays: null });
    expect(e).toMatchObject({ priced: 3, unpriced: 1, monthlyPence: 34000 });
  });
  it("reads prices typed in pounds", () => {
    expect(parsePrice("£120")).toBe(12000);
    expect(parsePrice("99.50")).toBe(9950);
    expect(parsePrice("1,200")).toBe(120000);
    expect(parsePrice("-5")).toBeNull();
    expect(parsePrice("12.345")).toBeNull();
    expect(parsePrice("lots")).toBeNull();
  });
  it("says what changed, never why", () => {
    expect(line("Churn was 4% last month", 4, 7, "%")).toBe("Churn was 4% last month, down from 7%.");
    expect(line("3 left", 3, 3)).toBe("3 left, the same as the period before.");
    expect(change(5, null)).toBe("");
  });
  it("quotes every CSV cell and defuses formulas", () => {
    expect(toCsv([["Name", "Note"], ["=HYPERLINK(1)", 'say "hi"'], [-3, null]])).toBe('"Name","Note"\r\n"\'=HYPERLINK(1)","say ""hi"""\r\n"-3",\r\n');
  });
});
