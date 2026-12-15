import { describe, expect, it } from "vitest";
import { DEFAULT_NUDGES, dueNudges, nudgeProblem, nudgeWording, type NudgeMember } from "../coaching/group-nudges";
import { signalsFor, sortNeedsRhys, weekStates, type MemberOverview } from "../coaching/group-overview";

const m = (o: Partial<NudgeMember> = {}): NudgeMember => ({ clientId: "c1", name: "Jess", joined: true, paused: false, tracker: "app", lastTrackedDay: null, lastStoppedNudgeDay: null, ...o });
const base = { groupId: "g", startsOn: "2027-02-08", endsOn: "2027-04-04", settings: DEFAULT_NUDGES };

describe("nudges", () => {
  it("the standing words follow Rhys's rules and pass the checks", () => {
    for (const n of DEFAULT_NUDGES) { expect(nudgeProblem(n)).toBeNull(); expect(nudgeWording(n)).toEqual([]); }
  });
  it("sends the start, re-test and finish nudges on their days, from their hour, once", () => {
    const f = (today: string, hour: number, members = [m({ tracker: null })]) => dueNudges({ ...base, today, hour, members }).map((d) => d.kind);
    expect(f("2027-02-08", 8)).toEqual([]);
    expect(f("2027-02-08", 9)).toEqual(["start"]);
    expect(f("2027-02-09", 9)).toEqual([]);
    expect(f("2027-03-22", 9)).toEqual(["retest7"]);
    expect(f("2027-03-29", 9)).toEqual(["retest8"]);
    expect(f("2027-04-04", 17)).toEqual(["finish"]);
    expect(dueNudges({ ...base, today: "2027-02-08", hour: 9, members: [m()] })[0]!.key).toBe("gn_start:g:c1:2027-02-08");
  });
  it("skips people who haven't joined or are paused, and switched-off nudges", () => {
    expect(dueNudges({ ...base, today: "2027-02-08", hour: 9, members: [m({ joined: false }), m({ clientId: "c2", paused: true })] })).toEqual([]);
    const off = DEFAULT_NUDGES.map((n) => (n.kind === "start" ? { ...n, enabled: false } : n));
    expect(dueNudges({ ...base, settings: off, today: "2027-02-08", hour: 9, members: [m()] })).toEqual([]);
  });
  it("asks about tracking only for app trackers, after the gap, and not again too soon", () => {
    const f = (today: string, o: Partial<NudgeMember>) => dueNudges({ ...base, today, hour: 10, members: [m(o)] }).map((d) => d.kind);
    expect(f("2027-02-14", { lastTrackedDay: "2027-02-11" })).toEqual(["stopped"]);       // 12th and 13th empty
    expect(f("2027-02-13", { lastTrackedDay: "2027-02-11" })).toEqual([]);                // only the 12th
    expect(f("2027-02-14", { lastTrackedDay: "2027-02-11", tracker: "mfp" })).toEqual([]);
    expect(f("2027-02-14", { lastTrackedDay: "2027-02-11", tracker: null })).toEqual([]);
    expect(f("2027-02-14", { lastTrackedDay: "2027-02-11", lastStoppedNudgeDay: "2027-02-12" })).toEqual([]);
    expect(f("2027-02-15", { lastTrackedDay: "2027-02-11", lastStoppedNudgeDay: "2027-02-12" })).toEqual(["stopped"]);
    expect(f("2027-02-09", { lastTrackedDay: null })).toEqual([]);                        // too early in week 1
  });
  it("won't take numbers in the words", () => {
    expect(nudgeProblem({ ...DEFAULT_NUDGES[0]!, body: "You've lifted 100kg" })).toMatch(/weights/);
  });
});

describe("group overview", () => {
  const mo = (o: Partial<MemberOverview> = {}): MemberOverview => ({ id: "a", name: "Amy", joined: true, paused: false, tracker: "app", weeks: Array(8).fill("later"), daysNotTracked: 0, lifts: 3, startTested: 3, endTested: 0, pct: null, ...o });
  it("week states", () => {
    expect(weekStates("2027-02-08", 8, ["2027-02-14", "2027-02-21"], "2027-02-24")).toEqual(["done", "done", "open", "later", "later", "later", "later", "later"]);
    expect(weekStates("2027-02-08", 8, ["2027-02-14"], "2027-03-02").slice(0, 3)).toEqual(["done", "missed", "missed"]);
  });
  it("signals", () => {
    expect(signalsFor(mo({ weeks: ["done", "missed", "open", ...Array(5).fill("later")] }), "between")).toEqual(["Missed last check-in"]);
    expect(signalsFor(mo({ weeks: ["missed", "missed", "done", ...Array(5).fill("later")] }), "between")).toEqual(["2 check-ins missed"]);
    expect(signalsFor(mo({ daysNotTracked: 3 }), "between")).toEqual(["Not tracked for 3 days"]);
    expect(signalsFor(mo({ daysNotTracked: 3, tracker: "mfp" }), "between")).toEqual([]);
    expect(signalsFor(mo({ lifts: 0, startTested: 0 }), "between")).toEqual(["No lifts picked"]);
    expect(signalsFor(mo({ lifts: 0, startTested: 0 }), "week1")).toEqual([]);
    expect(signalsFor(mo({ joined: false }), "before")).toEqual([]);
    expect(signalsFor(mo({ joined: false }), "week1")).toEqual(["Hasn't joined yet"]);
    expect(signalsFor(mo({ paused: true, daysNotTracked: 9 }), "between")).toEqual([]);
  });
  it("puts the people who need Rhys first", () => {
    const r = sortNeedsRhys([{ name: "Zed", signals: [] }, { name: "Bea", signals: ["a", "b"] }, { name: "Amy", signals: ["a"] }, { name: "Cal", signals: ["a"] }]);
    expect(r.map((x) => x.name)).toEqual(["Bea", "Amy", "Cal", "Zed"]);
  });
});
