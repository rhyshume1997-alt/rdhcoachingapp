/**
 * The client's calendar: a week of Rhys's time for one session type.
 *
 * Built from what the client is allowed to know: Rhys's weekly hours, their own bookings, and
 * everyone else's time (other bookings and Rhys's greyed-out time) as bare busy ranges. So a cell
 * is free, theirs, busy, too soon or gone, and "busy" never says whose or why. Their own training
 * days are a light marker on the day, nothing more.
 *
 * Moving a booking follows book_session()'s rules, with move_booking() in Postgres having the
 * final say: the old time has to be outside both the book-ahead and the cancel window, the new
 * one has to be a free slot far enough ahead, and the week's limit doesn't count the one moving.
 */
import { addDays, bookingProblem, slotsForDay, weekdayOf, type Booking, type BookingSetup, type Now } from "./booking";

export type CalState = "free" | "yours" | "busy" | "too_soon" | "past";
export interface CalCell { start: string; end: string; state: CalState; bookingId?: string }
export interface CalDay {
  date: string;
  /** one of the client's own training days */
  training: boolean;
  /** Rhys is away all day (a whole day of busy time) */
  away: boolean;
  /** Rhys has hours this weekday */
  open: boolean;
  cells: CalCell[];
}
export interface CalWeek { monday: string; days: CalDay[]; times: string[]; free: number }

export const mondayOf = (date: string) => addDays(date, 1 - weekdayOf(date));
const at = (date: string, time: string) => Date.parse(`${date}T${time}:00Z`);

const STATE: Record<string, CalState> = { free: "free", yours: "yours", taken: "busy", blocked: "busy", too_soon: "too_soon", past: "past" };

/** A week from `monday`, as the client sees it. */
export function calendarWeek(s: BookingSetup, typeId: string, monday: string, now: Now, me: string, trainingDays: number[] = []): CalWeek {
  const days: CalDay[] = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(monday, i);
    const cells = slotsForDay(s, typeId, date, now, { clientId: me }).map((x): CalCell => ({
      start: x.start, end: x.end, state: STATE[x.state]!, ...(x.state === "yours" && x.bookingId ? { bookingId: x.bookingId } : {}),
    }));
    const away = s.blocks.some((b) => b.date === date && (!b.from || (b.from === "00:00" && (b.to === "24:00" || b.to === "23:59"))));
    return { date, training: trainingDays.includes(weekdayOf(date)), away, open: s.hours.some((h) => h.weekday === weekdayOf(date)), cells };
  });
  const times = [...new Set(days.flatMap((d) => d.cells.map((c) => c.start)))].sort();
  return { monday, days, times, free: days.reduce((n, d) => n + d.cells.filter((c) => c.state === "free").length, 0) };
}

/** Hours ahead a booking has to be to move it in the app. Inside that, they message Rhys. */
export function moveWindowHours(s: BookingSetup, b: Booking): number {
  const t = s.types.find((x) => x.id === b.typeId);
  return t ? Math.max(t.noticeHours, t.cancelHours) : 0;
}

export function canMove(s: BookingSetup, b: Booking, now: Now): boolean {
  if (b.status !== "booked" || !s.types.some((t) => t.id === b.typeId)) return false;
  return at(b.date, b.start) - at(now.date, now.time) >= moveWindowHours(s, b) * 3_600_000;
}

/** Why this booking can't move to that time, in plain words, or null if it can. */
export function moveProblem(s: BookingSetup, me: string, bookingId: string, date: string, start: string, now: Now): string | null {
  const b = s.bookings.find((x) => x.id === bookingId && x.clientId === me && x.status === "booked");
  if (!b) return "Couldn't find that booking.";
  if (!canMove(s, b, now)) return `Under ${moveWindowHours(s, b)} hours to go. Message Rhys to move it.`;
  if (b.date === date && b.start === start) return "That's when it is already.";
  // the booking being moved doesn't count against the new time or the week
  const without: BookingSetup = { ...s, bookings: s.bookings.filter((x) => x.id !== bookingId) };
  return bookingProblem(without, me, undefined, b.typeId, date, start, now);
}

/** Moves it in the setup (the demo, and the screen before the server answers). */
export function move(s: BookingSetup, me: string, bookingId: string, date: string, start: string, now: Now): { setup: BookingSetup; error: string | null } {
  const error = moveProblem(s, me, bookingId, date, start, now);
  if (error) return { setup: s, error };
  return { setup: { ...s, bookings: s.bookings.map((b) => (b.id === bookingId ? { ...b, date, start } : b)) }, error: null };
}

/** "Thu 10:00", for the note to Rhys. */
export function shortWhen(date: string, start: string): string {
  return `${new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" })} ${start}`;
}

/* ---------------- Rhys's calendar feed ---------------- */

export interface FeedEvent { id: string; first: string; session: string; startsAt: string; endsAt: string }

// cut first, then escape (RFC 5545: backslash, semicolon, comma), so a cut never leaves half an escape
export const icsText = (v: string) => v.replace(/[\r\n]+/g, " ").slice(0, 70).replace(/[\\;,]/g, (m) => `\\${m}`);
const icsTime = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

/**
 * Rhys's bookings for his phone calendar. Each one says the client's first name and the session
 * type, and nothing else: no surname, no contact details, nothing about their health.
 */
export function calendarFeed(events: FeedEvent[], now = new Date()): string {
  const stamp = icsTime(now.toISOString());
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//RDH Coaching//Bookings feed//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "X-WR-CALNAME:RDH bookings", "X-PUBLISHED-TTL:PT1H", "REFRESH-INTERVAL;VALUE=DURATION:PT1H"];
  for (const e of events) {
    const first = e.first.trim().split(/\s+/)[0] ?? "";
    lines.push("BEGIN:VEVENT", `UID:${e.id}@rdhcoaching`, `DTSTAMP:${stamp}`, `DTSTART:${icsTime(e.startsAt)}`, `DTEND:${icsTime(e.endsAt)}`,
      `SUMMARY:${icsText(`${first} · ${e.session}`)}`, "END:VEVENT");
  }
  lines.push("END:VCALENDAR", "");
  return lines.join("\r\n");
}
