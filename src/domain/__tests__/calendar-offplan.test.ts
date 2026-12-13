import { describe, expect, it } from "vitest";
import type { BookingSetup } from "../coaching/booking";
import { calendarFeed, calendarWeek, canMove, icsText, move, moveProblem, shortWhen } from "../coaching/calendar";
import { coachEventNotification, DEFAULT_AUTOMATIONS } from "../coaching/automations";
import { cardioWeek, type CardioEntry } from "../engagement/cardio";
import { onPlanStreak, weekAdherence } from "../engagement/consistency";
import {
  canEarn, dayRecords, describeOffPlan, earningsFor, mergeHistory, NOTHING, offPlanProblems, offPlanSummary, offPlanWeek, plannedSessionsDone, type HistoryItem,
} from "../engagement/off-plan";

const NOW = { date: "2026-12-05", time: "09:15" }; // Saturday
const MON = "2026-12-07";
// What a client's screen gets: types narrowed to theirs, Rhys's hours, their own bookings, and
// everyone else's time (other people's bookings and Rhys's greyed-out time) as bare busy ranges.
const S: BookingSetup = {
  types: [{ id: "pt", name: "PT session", minutes: 60, where: "The gym", noticeHours: 12, cancelHours: 24, perWeek: 2, tierIds: [], on: true }],
  hours: [
    { weekday: 1, from: "06:00", to: "09:00" }, { weekday: 1, from: "17:00", to: "19:00" },
    { weekday: 3, from: "06:00", to: "10:00" },
    { weekday: 4, from: "06:00", to: "08:00" },
  ],
  blocks: [
    { id: "busy1", date: MON, from: "06:00", to: "07:00" }, // someone else's booking
    { id: "busy2", date: MON, from: "17:00", to: "18:00" }, // Rhys greyed it out
    { id: "busy3", date: "2026-12-10", from: "00:00", to: "24:00" }, // a day of a holiday
    { id: "busy4", date: MON, from: "07:00", to: "08:00" }, // their own booking, as busy_times() sends it
  ],
  bookings: [{ id: "k2", clientId: "c1", typeId: "pt", date: MON, start: "07:00", minutes: 60, status: "booked" }],
};

describe("the client's calendar", () => {
  const wk = calendarWeek(S, "pt", MON, NOW, "c1", [1, 3, 5]);
  const day = (d: string) => wk.days.find((x) => x.date === d)!;

  it("shows Rhys's free times, their own booking, and everyone else's time as busy", () => {
    expect(day(MON).cells.map((c) => `${c.start}:${c.state}`)).toEqual(["06:00:busy", "07:00:yours", "08:00:free", "17:00:busy", "18:00:free"]);
    expect(day(MON).cells[1]!.bookingId).toBe("k2");
    // a busy cell carries nothing about whose it is
    expect(day(MON).cells[0]).toEqual({ start: "06:00", end: "07:00", state: "busy" });
  });
  it("a holiday day is busy all day and marked away; a day with no hours has no times", () => {
    expect(day("2026-12-10").away).toBe(true);
    expect(day("2026-12-10").cells.every((c) => c.state === "busy")).toBe(true);
    expect(day("2026-12-08").open).toBe(false);
    expect(day("2026-12-08").cells).toEqual([]);
  });
  it("marks their own training days lightly, and they don't change what's free", () => {
    expect(wk.days.filter((d) => d.training).map((d) => d.date)).toEqual(["2026-12-07", "2026-12-09", "2026-12-11"]);
    expect(calendarWeek(S, "pt", MON, NOW, "c1", []).free).toBe(wk.free);
  });
  it("lists every time row in the week and counts the free ones", () => {
    expect(wk.times).toEqual(["06:00", "07:00", "08:00", "09:00", "17:00", "18:00"]);
    expect(wk.free).toBe(2 + 4); // Monday's two, Wednesday's four
  });
  it("too soon and gone, near now", () => {
    const w = calendarWeek(S, "pt", MON, { date: MON, time: "07:30" }, "c9");
    expect(w.days[0]!.cells.map((c) => c.state)).toEqual(["past", "past", "too_soon", "busy", "too_soon"]);
    expect(w.days[2]!.cells.map((c) => c.state)).toEqual(["free", "free", "free", "free"]); // two days on is far enough ahead
  });
});

describe("moving a booking", () => {
  it("moves to a free time in one step", () => {
    const r = move(S, "c1", "k2", "2026-12-09", "08:00", NOW);
    expect(r.error).toBeNull();
    expect(r.setup.bookings).toEqual([expect.objectContaining({ id: "k2", date: "2026-12-09", start: "08:00", status: "booked" })]);
  });
  it("refuses busy times, Rhys's closed hours, half-slots and the same time", () => {
    expect(moveProblem(S, "c1", "k2", MON, "06:00", NOW)).toMatch(/taken|isn.t free/);
    expect(moveProblem(S, "c1", "k2", MON, "17:00", NOW)).toMatch(/taken|isn't free/);
    expect(moveProblem(S, "c1", "k2", "2026-12-08", "07:00", NOW)).toMatch(/isn't one of Rhys's slots/);
    expect(moveProblem(S, "c1", "k2", "2026-12-09", "06:30", NOW)).toMatch(/isn't one of Rhys's slots/);
    expect(moveProblem(S, "c1", "k2", MON, "07:00", NOW)).toMatch(/already/);
  });
  it("applies notice to the old time and the new one", () => {
    // the old time is inside the cancel window: message Rhys
    const close = { date: MON, time: "00:00" };
    expect(canMove(S, S.bookings[0]!, close)).toBe(false);
    expect(moveProblem(S, "c1", "k2", "2026-12-09", "08:00", close)).toMatch(/Message Rhys/);
    // the new time is too soon
    const s2: BookingSetup = { ...S, bookings: [{ ...S.bookings[0]!, date: "2026-12-11", start: "06:00" }], hours: [...S.hours, { weekday: 5, from: "06:00", to: "08:00" }] };
    expect(moveProblem(s2, "c1", "k2", "2026-12-09", "06:00", { date: "2026-12-08", time: "20:00" })).toMatch(/hours ahead/);
  });
  it("counts the week's limit without the one being moved", () => {
    const s3: BookingSetup = {
      ...S, types: [{ ...S.types[0]!, perWeek: 1 }],
      bookings: [S.bookings[0]!, { id: "k3", clientId: "c1", typeId: "pt", date: "2026-12-14", start: "06:00", minutes: 60, status: "booked" }],
      hours: [...S.hours, { weekday: 2, from: "06:00", to: "08:00" }],
    };
    // within the same week is fine: it's still one that week
    expect(moveProblem(s3, "c1", "k2", "2026-12-09", "08:00", NOW)).toBeNull();
    // into a week that already has one isn't
    expect(moveProblem(s3, "c1", "k2", "2026-12-15", "06:00", NOW)).toMatch(/your one pt session/i);
  });
  it("only their own booking", () => {
    expect(moveProblem(S, "c9", "k2", "2026-12-09", "08:00", NOW)).toMatch(/Couldn't find/);
  });
  it("tells Rhys in fixed words, no health data", () => {
    const n = coachEventNotification(DEFAULT_AUTOMATIONS, { kind: "moved", name: "Sam Taylor", session: "PT session", when: "Thu 17 Dec, 10:00", to: shortWhen("2026-12-17", "10:00") });
    expect(n).toEqual({ id: "coach_booking", title: "Sam moved their session to Thu 10:00", body: "PT session, Thu 17 Dec, 10:00." });
  });
  it("tells Rhys a workout's done: the name and the workout, nothing lifted", () => {
    const n = coachEventNotification(DEFAULT_AUTOMATIONS, { kind: "session_done", name: "Sam Taylor", session: "Lower B" });
    expect(n).toEqual({ id: "coach_session_done", title: "Sam finished Lower B", body: "It's on their page." });
    const off = DEFAULT_AUTOMATIONS.map((a) => (a.id === "coach_session_done" ? { ...a, on: false } : a));
    expect(coachEventNotification(off, { kind: "session_done", name: "Sam", session: "Lower B" })).toBeNull();
  });
});

describe("Rhys's calendar feed", () => {
  it("has first names and session types only", () => {
    const ics = calendarFeed([{ id: "b1", first: "Sam Taylor", session: "PT session", startsAt: "2026-12-17T10:00:00Z", endsAt: "2026-12-17T11:00:00Z" }], new Date("2026-12-10T08:00:00Z"));
    expect(ics).toContain("SUMMARY:Sam · PT session");
    expect(ics).not.toContain("Taylor");
    expect(ics).toContain("DTSTART:20261217T100000Z");
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
  });
  it("escapes backslashes too, and never cuts an escape in half", () => {
    expect(icsText("a\\b;c,d")).toBe("a\\\\b\\;c\\,d");
    // 69 letters then a comma: cut at 70 first, so the comma keeps its backslash
    const t = icsText(`${"x".repeat(69)},yyy`);
    expect(t).toBe(`${"x".repeat(69)}\\,`);
    expect(icsText(`${"x".repeat(69)}\\`).endsWith("\\\\")).toBe(true);
  });
  it("escapes what a calendar would misread", () => {
    expect(calendarFeed([{ id: "b1", first: "Jo", session: "Call; video, short", startsAt: "2026-12-17T10:00:00Z", endsAt: "2026-12-17T10:20:00Z" }])).toContain("SUMMARY:Jo · Call\\; video\\, short");
  });
});

/* ---------------- off-plan sessions ---------------- */

const TODAY = "2026-12-03"; // Thursday; the week is Mon 30 Nov to Sun 6 Dec
const e = (id: string, date: string, kind: CardioEntry["kind"], minutes: number, label?: string): CardioEntry => ({ id, clientId: "c1", date, kind, minutes, ...(label ? { label } : {}) });

describe("off-plan sessions", () => {
  it("never count toward planned sessions or consistency", () => {
    const plan: HistoryItem[] = [{ id: "s1", date: "2026-11-30", title: "Upper A", sub: "", offPlan: false, finished: true }];
    const off = [e("o1", "2026-12-02", "class", 45, "Spin"), e("o2", "2026-12-01", "gym", 60), e("o3", "2026-12-03", "walk", 40)];
    const items = mergeHistory(plan, off);
    expect(items.map((i) => i.offPlan)).toEqual([true, true, true, false]);
    expect(plannedSessionsDone(items)).toBe(1);
    // Wednesday was a training day they missed: a spin class that day doesn't make it on plan
    const planned = { "2026-11-30": "training", "2026-12-01": "rest", "2026-12-02": "training", "2026-12-03": "unscheduled" } as const;
    const days = dayRecords(planned, items);
    expect(days.find((d) => d.date === "2026-12-02")!.completedSession).toBe(false);
    expect(days.find((d) => d.date === "2026-12-01")!.completedSession).toBe(false);
    const withoutOff = dayRecords(planned, plan);
    expect(onPlanStreak(days, TODAY)).toBe(onPlanStreak(withoutOff, TODAY));
    expect(weekAdherence(days, TODAY)).toEqual(weekAdherence(withoutOff, TODAY));
    expect(weekAdherence(days, TODAY)).toMatchObject({ prescribedSessions: 2, completedPrescribed: 1 });
  });
  it("never earn XP, badges, levels or a celebration", () => {
    const off = mergeHistory([], [e("o1", TODAY, "class", 45, "Spin")])[0]!;
    expect(canEarn(off)).toBe(false);
    const lots = { countsAsPlanned: true, countsForConsistency: true, xp: 500, badges: ["first"], celebrate: true };
    expect(earningsFor(off, () => lots)).toEqual({ countsAsPlanned: false, countsForConsistency: false, xp: 0, badges: [], celebrate: false });
    expect(earningsFor(off, () => lots)).toBe(NOTHING);
    expect(earningsFor({ offPlan: false }, () => lots)).toBe(lots);
  });
  it("cardio counts toward Rhys's number, capped at it; a class, sport or gym session doesn't", () => {
    const w = cardioWeek([e("a", "2026-11-30", "run", 90), e("b", "2026-12-02", "walk", 90), e("c", "2026-12-02", "class", 60, "Spin"), e("d", "2026-12-01", "gym", 60)], "c1", TODAY, 120);
    expect(w).toMatchObject({ minutes: 180, counted: 120, pct: 1, done: true });
    expect(w.text).not.toMatch(/great|amazing|extra|more than|!/i);
    // more never makes the bar longer
    const more = cardioWeek([e("a", "2026-11-30", "run", 400)], "c1", TODAY, 120);
    expect(more.counted).toBe(120);
    expect(more.pct).toBe(1);
    expect(cardioWeek([e("c", "2026-12-02", "class", 60)], "c1", TODAY, 120).minutes).toBe(0);
  });
  it("well over plan is flagged for Rhys, in words for Rhys", () => {
    const calm = offPlanWeek([e("a", "2026-11-30", "class", 45)], "c1", TODAY, 60, 3);
    expect(calm).toMatchObject({ sessions: 1, extra: 1, flag: null });
    const busy = offPlanWeek([e("a", "2026-11-30", "class", 45), e("b", "2026-12-01", "gym", 60), e("c", "2026-12-02", "sport", 60, "Football")], "c1", TODAY, 60, 3);
    expect(busy.flag).toMatch(/^Well over plan: 3 extra sessions on top of 3 planned/);
    const cardio = offPlanWeek([e("a", "2026-11-30", "run", 120)], "c1", TODAY, 60, 3);
    expect(cardio.flag).toMatch(/120 min of cardio against 60 planned/);
  });
  it("describes them plainly, with no calorie numbers", () => {
    expect(describeOffPlan(e("a", TODAY, "class", 45, "Spin"))).toBe("a spin class");
    expect(describeOffPlan(e("a", TODAY, "class", 45, "Spin class"))).toBe("a spin class");
    expect(describeOffPlan(e("a", TODAY, "walk", 40))).toBe("a 40 min walk");
    expect(describeOffPlan(e("a", TODAY, "gym", 60))).toBe("a gym session");
    expect(describeOffPlan(e("a", TODAY, "sport", 60, "Football"))).toBe("football");
    const s = offPlanSummary([e("b", "2026-12-02", "walk", 40), e("a", "2026-12-01", "class", 45, "Spin")]);
    expect(s).toBe("2 off-plan sessions: a spin class, a 40 min walk");
    expect(s).not.toMatch(/kcal|calorie/i);
    expect(offPlanSummary([])).toBeNull();
  });
  it("checks what's typed in", () => {
    const ok = { type: "class" as const, minutes: 45, date: TODAY };
    expect(offPlanProblems(ok, TODAY)).toEqual([]);
    expect(offPlanProblems({ ...ok, minutes: 2 }, TODAY)).toHaveLength(1);
    expect(offPlanProblems({ ...ok, rpe: 11 }, TODAY)).toEqual(["Effort is 1 to 10."]);
    expect(offPlanProblems({ ...ok, date: "2026-12-04" }, TODAY)).toHaveLength(1);
    expect(offPlanProblems({ ...ok, date: "2026-11-20" }, TODAY)).toHaveLength(1);
    expect(offPlanProblems({ ...ok, type: "skydive" as never }, TODAY)).toEqual(["Pick what you did."]);
  });
});
