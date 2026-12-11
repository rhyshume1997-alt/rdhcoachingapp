import { describe, expect, it } from "vitest";
import {
  automationProblems, coachAlerts, coachDigest, DEFAULT_AUTOMATIONS, DEFAULT_PREFS, dueNow, eventNotification, inQuietHours,
  previewWeek, remindersForDay, weekdayOf, type Automation, type ClientFacts, type CoachFacts,
} from "../coaching/automations";

const SAT = "2026-12-05";
const SUN = "2026-12-06";
const MON = "2026-12-07";

const jamie = (o: Partial<ClientFacts> = {}): ClientFacts => ({
  id: "c1", first: "Jamie", status: "active", joined: true, prefs: { ...DEFAULT_PREFS }, checkinDay: 7, checkinMinutes: 6,
  checkinsIn: [], plan: { [SAT]: "Upper 3", [MON]: "Upper 1" }, sessionMinutes: 51, sessionsDone: [], ...o,
});
const autos = (patch: Partial<Record<Automation["id"], Partial<Automation>>> = {}) =>
  DEFAULT_AUTOMATIONS.map((a) => ({ ...a, ...(patch[a.id] ?? {}) }));

describe("client reminders", () => {
  it("dates line up", () => {
    expect(weekdayOf(SAT)).toBe(6);
    expect(weekdayOf(SUN)).toBe(7);
  });

  it("Saturday: training reminder and the check-in-tomorrow one, in time order, filled in", () => {
    const r = remindersForDay(autos(), jamie(), SAT);
    expect(r.map((x) => x.id)).toEqual(["session_morning", "checkin_eve"]);
    expect(r[0]!.title).toBe("Upper 3 today");
    expect(r[0]!.body).toContain("About 51 minutes");
    expect(r[1]!.body).toContain("about 6 minutes");
    expect(r.every((x) => !/\{\w+\}/.test(x.title + x.body))).toBe(true);
  });

  it("rest day (Sunday): no training reminder, check-in day only", () => {
    const r = remindersForDay(autos(), jamie(), SUN);
    expect(r.map((x) => x.id)).toEqual(["checkin_day"]);
  });

  it("once the check-in is in, its reminders stop, and the late one never goes", () => {
    const c = jamie({ checkinsIn: [SUN] });
    expect(remindersForDay(autos(), c, SAT).map((x) => x.id)).toEqual(["session_morning"]);
    expect(remindersForDay(autos(), c, SUN)).toEqual([]);
    expect(remindersForDay(autos(), c, MON).map((x) => x.id)).toEqual(["session_morning"]);
  });

  it("late check-in goes the day after, and comes first if the cap bites", () => {
    const r = remindersForDay(autos({ habits_evening: { on: true } }), jamie({ habitsLeft: { [MON]: 2 } }), MON);
    expect(r).toHaveLength(2);
    expect(r.map((x) => x.id)).toEqual(["session_morning", "checkin_late"]);
  });

  it("never more than two a day", () => {
    const r = remindersForDay(autos({ habits_evening: { on: true } }), jamie({ habitsLeft: { [SAT]: 3 } }), SAT);
    expect(r).toHaveLength(2);
    expect(r.map((x) => x.id)).not.toContain("habits_evening");
  });

  it("what's already gone out today counts toward the two, all day", () => {
    // check-in due Sunday, a session planned too, habits on: the tick runs at 08:00, 09:00 ... 20:00
    const day = { [SUN]: "Lower 2" };
    const base = jamie({ plan: day, habitsLeft: { [SUN]: 2 } });
    const a = autos({ habits_evening: { on: true } });
    const morning = remindersForDay(a, base, SUN);
    expect(morning.map((x) => x.id)).toEqual(["session_morning", "checkin_day"]);
    // both sent; then the check-in goes in at 19:30 and the 20:00 tick runs again
    const evening = remindersForDay(a, { ...base, checkinsIn: [SUN], sentToday: ["session_morning", "checkin_day"] }, SUN);
    expect(evening.map((x) => x.id)).not.toContain("habits_evening");
    expect(evening.length).toBeLessThanOrEqual(2);
    // only one gone out: there's room for one more, the most important
    const one = remindersForDay(a, { ...base, checkinsIn: [SUN], sentToday: ["checkin_day"] }, SUN);
    expect(one.map((x) => x.id)).toEqual(["session_morning"]);
  });

  it("no training reminder once the session's logged", () => {
    expect(remindersForDay(autos(), jamie({ sessionsDone: [SAT] }), SAT).map((x) => x.id)).toEqual(["checkin_eve"]);
  });

  it("paused or not joined: nothing", () => {
    expect(previewWeek(autos(), jamie({ status: "paused" }), SAT)).toEqual([]);
    expect(previewWeek(autos(), jamie({ joined: false }), SAT)).toEqual([]);
    expect(eventNotification(autos(), jamie({ joined: false }), "rhys_replied", "r1")).toBeNull();
  });

  it("quiet hours drop a reminder rather than move it", () => {
    expect(inQuietHours("22:00", { from: "21:30", to: "07:30" })).toBe(true);
    expect(inQuietHours("07:30", { from: "21:30", to: "07:30" })).toBe(false);
    const c = jamie({ prefs: { ...DEFAULT_PREFS, quiet: { from: "18:00", to: "08:30" } } });
    expect(remindersForDay(autos(), c, SAT)).toEqual([]);
  });

  it("client can switch reminders off, except check-in day", () => {
    const c = jamie({ prefs: { ...DEFAULT_PREFS, off: ["session_morning", "checkin_eve", "checkin_day"] } });
    expect(remindersForDay(autos(), c, SAT)).toEqual([]);
    expect(remindersForDay(autos(), c, SUN).map((x) => x.id)).toEqual(["checkin_day"]);
  });

  it("Rhys switching one off wins for everyone", () => {
    expect(remindersForDay(autos({ session_morning: { on: false } }), jamie(), SAT).map((x) => x.id)).toEqual(["checkin_eve"]);
  });

  it("channel: push if allowed, else email only where Rhys said so, else just the in-app list", () => {
    const viaPush = remindersForDay(autos(), jamie({ prefs: { ...DEFAULT_PREFS, push: true } }), SUN);
    expect(viaPush[0]!.channel).toBe("push");
    expect(remindersForDay(autos(), jamie(), SUN)[0]!.channel).toBe("email");
    expect(remindersForDay(autos(), jamie(), SAT)[0]!.channel).toBe("inbox");
  });

  it("dueNow only sends what's due and not sent; a second run sends nothing", () => {
    const early = dueNow(autos(), jamie(), SAT, "07:59", new Set());
    expect(early).toEqual([]);
    const morning = dueNow(autos(), jamie(), SAT, "08:15", new Set());
    expect(morning.map((x) => x.id)).toEqual(["session_morning"]);
    const again = dueNow(autos(), jamie(), SAT, "08:30", new Set(morning.map((x) => x.key)));
    expect(again).toEqual([]);
  });

  it("onboarding: setting-up clients only get the nudge, after N idle days, twice at most", () => {
    const o = { finished: false, lastActivity: "2026-12-02", nextStep: "Have a look round", left: 3, nudgesSent: [] as string[] };
    const c = jamie({ onboarding: o });
    const r = remindersForDay(autos(), c, SAT);
    expect(r.map((x) => x.id)).toEqual(["onboarding_nudge"]);
    expect(r[0]!.body).toBe('3 quick steps left. Next one\'s "Have a look round".');
    expect(remindersForDay(autos(), jamie({ onboarding: { ...o, lastActivity: "2026-12-04" } }), SAT)).toEqual([]);
    expect(remindersForDay(autos(), jamie({ onboarding: { ...o, nudgesSent: ["2026-12-04"] } }), SAT)).toEqual([]);
    expect(remindersForDay(autos(), jamie({ onboarding: { ...o, nudgesSent: ["2026-11-30", "2026-12-02"] } }), SAT)).toEqual([]);
  });

  it("events from Rhys are filled in and keyed by what they're about", () => {
    const e = eventNotification(autos(), jamie(), "plan_changed", "mp_v3", { what: "meal plan" })!;
    expect(e.title).toBe("Your meal plan's changed");
    expect(e.key).toBe("plan_changed:c1:mp_v3");
  });

  it("a moved session is its own kind, with fixed words that never say when or what", () => {
    const e = eventNotification(autos(), jamie(), "booking_moved", "b1:moved:1", { session: "PT session", when: "Tue 8 Dec, 07:00" })!;
    expect(e.title).toBe("Session moved");
    expect(e.body).toBe("Rhys has moved one of your sessions. The new time's in Book in the app.");
    expect(`${e.title} ${e.body}`).not.toMatch(/PT|07:00|Tue/);
    expect(e.key).toBe("booking_moved:c1:b1:moved:1");
  });
});

describe("Rhys's wording checks", () => {
  const a = (o: Partial<Automation>) => ({ ...DEFAULT_AUTOMATIONS.find((x) => x.id === "checkin_day")!, ...o });
  it("defaults are all clean", () => {
    for (const x of DEFAULT_AUTOMATIONS) expect(automationProblems(x), x.id).toEqual([]);
  });
  it("catches health data, pressure, wrong placeholders and quiet-hours times", () => {
    expect(automationProblems(a({ body: "Weigh in: you were 82.4kg last week" }))[0]).toMatch(/lock screen/);
    expect(automationProblems(a({ body: "Don't break your streak" }))[0]).toMatch(/pressure/);
    expect(automationProblems(a({ body: "{session} today" }))[0]).toMatch(/doesn't work/);
    expect(automationProblems(a({ time: "23:00" }))[0]).toMatch(/quiet hours/);
    expect(automationProblems(a({ title: "x".repeat(41) }))[0]).toMatch(/40/);
  });
});

describe("Rhys's morning list", () => {
  const base: CoachFacts = { id: "c1", name: "Jamie Reid", status: "active", checkinDay: 7, checkinsIn: [], lastSession: SAT, invite: { sentAt: "2026-09-01T09:00:00Z", acceptedAt: "2026-09-01T10:00:00Z" } };
  it("late check-in, gone quiet, stuck, phase ending", () => {
    const list = coachAlerts(autos(), [
      base,
      { ...base, id: "c2", name: "Callum Fraser", lastSession: "2026-11-30" },
      { ...base, id: "c8", name: "Aileen McKay", invite: { sentAt: "2026-12-03T09:00:00Z" } },
      { ...base, id: "c10", name: "Lewis Grant", onboarding: { finished: false, lastActivity: "2026-12-01" } },
      { ...base, id: "c3", name: "Priya Nair", phase: { name: "Photoshoot prep", end: "2026-12-12" } },
      { ...base, id: "c12", name: "Graeme Watt", status: "paused", lastSession: "2026-11-01" },
    ], MON);
    const by = (id: string) => list.filter((x) => x.clientId === id).map((x) => x.id);
    expect(by("c1")).toEqual(["coach_checkin_late"]);
    expect(by("c2")).toEqual(["coach_checkin_late", "coach_quiet"]);
    expect(by("c8")).toEqual(["coach_onboarding_stuck"]);
    expect(by("c10")).toEqual(["coach_onboarding_stuck"]);
    expect(by("c3")).toContain("coach_phase_ending");
    expect(by("c12")).toEqual([]);
    expect(coachDigest(autos(), list)!.title).toBe("5 people need you today");
    expect(coachDigest(autos(), list.filter((x) => x.clientId === "c2"))!.title).toBe("1 person needs you today");
    expect(coachDigest(autos(), [])).toBeNull();
  });
});
