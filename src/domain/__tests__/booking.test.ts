import { describe, expect, it } from "vitest";
import { book, bookingProblem, canCancel, cancel, dayLabel, icsFor, slotsForDay, toggleBlock, toggleDay, type BookingSetup } from "../coaching/booking";

const NOW = { date: "2026-12-05", time: "09:15" }; // Saturday
const S: BookingSetup = {
  types: [
    { id: "pt", name: "PT session", minutes: 60, where: "The gym", noticeHours: 12, cancelHours: 24, perWeek: 2, tierIds: [], on: true },
    { id: "call", name: "Video call", minutes: 20, where: "Video", noticeHours: 4, cancelHours: 4, perWeek: 1, tierIds: ["tier_6"], on: true },
  ],
  hours: [{ weekday: 1, from: "06:00", to: "09:00" }, { weekday: 1, from: "17:00", to: "19:00" }, { weekday: 6, from: "08:00", to: "12:00" }],
  blocks: [{ id: "b1", date: "2026-12-07", from: "17:00", to: "18:00", note: "Dentist" }],
  bookings: [
    { id: "k1", clientId: "c4", typeId: "pt", date: "2026-12-07", start: "06:00", minutes: 60, status: "booked" },
    { id: "k2", clientId: "c1", typeId: "pt", date: "2026-12-07", start: "07:00", minutes: 60, status: "booked" },
  ],
};
const MON = "2026-12-07";

describe("booking slots", () => {
  it("Monday as Jamie sees it: someone else's is just 'taken', with no name", () => {
    const s = slotsForDay(S, "pt", MON, NOW, { clientId: "c1" });
    expect(s.map((x) => `${x.start}:${x.state}`)).toEqual(["06:00:taken", "07:00:yours", "08:00:free", "17:00:blocked", "18:00:free"]);
    expect(s[0]!.clientId).toBeUndefined();
    expect(s[0]!.bookingId).toBeUndefined();
    expect(s[1]!.bookingId).toBe("k2");
  });
  it("Rhys sees who has each slot", () => {
    expect(slotsForDay(S, "pt", MON, NOW, { coach: true })[0]!.clientId).toBe("c4");
  });
  it("today: past and too-soon slots can't be booked", () => {
    const s = slotsForDay(S, "pt", "2026-12-05", NOW, { clientId: "c1" });
    expect(s.map((x) => x.state)).toEqual(["past", "past", "too_soon", "too_soon"]);
    expect(dayLabel(s).text).toBe("Full");
  });
  it("a 60-minute booking takes the overlapping 20-minute slots too", () => {
    const s = slotsForDay(S, "call", MON, NOW, { clientId: "c9" });
    expect(s.filter((x) => x.start >= "06:00" && x.start < "07:00").every((x) => x.state === "taken")).toBe(true);
  });
  it("a booking at 16:30 offers 17:30 straight after it, then the day snaps back to the hour", () => {
    const c: BookingSetup = { ...S, hours: [{ weekday: 1, from: "15:00", to: "21:00" }], blocks: [],
      bookings: [{ id: "k9", clientId: "c4", typeId: "pt", date: MON, start: "16:30", minutes: 60, status: "booked" }] };
    expect(slotsForDay(c, "pt", MON, NOW, { clientId: "c1" }).map((x) => `${x.start}:${x.state}`)).toEqual(["15:00:free", "16:30:taken", "17:30:free", "19:00:free", "20:00:free"]);
    // 17:30 gets booked too: the next one is offered at 18:30, then back on the hour
    const d: BookingSetup = { ...c, bookings: [...c.bookings, { id: "k10", clientId: "c5", typeId: "pt", date: MON, start: "17:30", minutes: 60, status: "booked" }] };
    expect(slotsForDay(d, "pt", MON, NOW, { clientId: "c1" }).map((x) => `${x.start}:${x.state}`)).toEqual(["15:00:free", "16:30:taken", "17:30:taken", "18:30:free", "20:00:free"]);
  });
  it("day labels", () => {
    expect(dayLabel(slotsForDay(S, "pt", MON, NOW, { clientId: "c9" })).text).toBe("2 free");
    expect(dayLabel(slotsForDay(S, "pt", "2026-12-08", NOW, {})).text).toBe("Closed");
  });
});

describe("booking rules", () => {
  it("books a free slot, and that slot is then taken for everyone else", () => {
    const r = book(S, "c9", "tier_2", "pt", MON, "08:00", NOW, "k3");
    expect(r.error).toBeNull();
    expect(slotsForDay(r.setup, "pt", MON, NOW, { clientId: "c5" }).find((x) => x.start === "08:00")!.state).toBe("taken");
    expect(book(r.setup, "c5", "tier_2", "pt", MON, "08:00", NOW, "k4").error).toMatch(/Someone's just taken/);
  });
  it("refuses blocked, too soon, other tiers and over the weekly allowance", () => {
    expect(bookingProblem(S, "c9", "tier_2", "pt", MON, "17:00", NOW)).toMatch(/isn't free/);
    expect(bookingProblem(S, "c9", "tier_2", "pt", "2026-12-05", "10:00", NOW)).toMatch(/12 hours ahead/);
    expect(bookingProblem(S, "c9", "tier_2", "call", MON, "08:00", NOW)).toMatch(/isn't part of your plan/);
    const two = book(book(S, "c9", "tier_2", "pt", MON, "08:00", NOW, "a").setup, "c9", "tier_2", "pt", MON, "18:00", NOW, "b");
    expect(two.error).toBeNull();
    expect(bookingProblem(two.setup, "c9", "tier_2", "pt", "2026-12-19", "09:00", NOW)).toBeNull(); // next week is fine
    const S2 = { ...two.setup, hours: [...two.setup.hours, { weekday: 2, from: "06:00", to: "08:00" }] };
    expect(bookingProblem(S2, "c9", "tier_2", "pt", "2026-12-08", "06:00", NOW)).toMatch(/That's your 2/);
  });
  it("cancelling: fine before the window, through Rhys inside it; a cancelled slot frees up", () => {
    const k2 = S.bookings[1]!;
    expect(canCancel(S, k2, NOW)).toBe(true);
    expect(canCancel(S, k2, { date: "2026-12-06", time: "08:00" })).toBe(false);
    expect(slotsForDay(cancel(S, "k2"), "pt", MON, NOW, { clientId: "c1" })[1]!.state).toBe("free");
  });
  it("Rhys greys out a slot or a day, and opens it again", () => {
    const a = toggleBlock(S, MON, "08:00", "09:00", "x");
    expect(slotsForDay(a, "pt", MON, NOW, {})[2]!.state).toBe("blocked");
    expect(slotsForDay(toggleBlock(a, MON, "08:00", "09:00", "y"), "pt", MON, NOW, {})[2]!.state).toBe("free");
    const d = toggleDay(S, MON, "z");
    expect(slotsForDay(d, "pt", MON, NOW, { clientId: "c9" }).filter((x) => x.state === "free")).toHaveLength(0);
    expect(dayLabel(slotsForDay(d, "pt", MON, NOW, { clientId: "c9" })).text).toBe("Full");
  });
  it("the calendar file has the session and nobody else's details", () => {
    const ics = icsFor(S.bookings[1]!, S.types[0]!, "Rhys");
    expect(ics).toContain("DTSTART;TZID=Europe/London:20261207T070000");
    expect(ics).toContain("DTEND;TZID=Europe/London:20261207T080000");
    expect(ics).toContain("SUMMARY:PT session with Rhys");
    expect(ics).not.toContain("c4");
  });
});
