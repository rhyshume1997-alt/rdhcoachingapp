/**
 * Booking sessions with Rhys.
 *
 * Rhys sets weekly hours and the session types (length, notice, cancel window, how many a week).
 * Rhys can grey out any slot or a whole day. Clients see each slot as free, taken, not available or
 * too soon, and never who has a taken slot: that comes from the server as busy times only.
 */

export interface SessionType {
  id: string;
  name: string;
  minutes: number;
  where: string;
  /** hours ahead a booking must be made */
  noticeHours: number;
  /** inside this many hours, cancelling goes through Rhys */
  cancelHours: number;
  /** most a client can have in one week (Mon–Sun) */
  perWeek: number;
  /** tiers that can book it; empty means everyone */
  tierIds: string[];
  on: boolean;
}

/** Opening hours for one weekday (1 = Monday). Several ranges a day are fine. */
export interface Hours { weekday: number; from: string; to: string }

/** A greyed-out stretch. No from/to means the whole day. The note is Rhys's only. */
export interface Block { id: string; date: string; from?: string; to?: string; note?: string }

export interface Booking { id: string; clientId: string; typeId: string; date: string; start: string; minutes: number; status: "booked" | "cancelled" }

export interface BookingSetup { types: SessionType[]; hours: Hours[]; blocks: Block[]; bookings: Booking[] }

export type SlotState = "free" | "yours" | "taken" | "blocked" | "too_soon" | "past";
export interface Slot { start: string; end: string; state: SlotState; bookingId?: string; clientId?: string }

const mins = (t: string) => { const [h, m] = t.split(":").map(Number); return (h ?? 0) * 60 + (m ?? 0); };
const hhmm = (n: number) => `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
const DAY_MS = 86_400_000;
const at = (date: string, time: string) => Date.parse(`${date}T${time}:00Z`);
export const weekdayOf = (iso: string) => ((new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
export const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const overlaps = (a0: number, a1: number, b0: number, b1: number) => a0 < b1 && b0 < a1;

export interface Now { date: string; time: string }

/**
 * Every slot on a date for one session type, as `viewer` sees it. Slots step by the session length
 * from the start of each opening range. Rhys is in one place at a time, so any booking of any type
 * makes overlapping slots taken.
 */
export function slotsForDay(s: BookingSetup, typeId: string, date: string, now: Now, viewer: { clientId?: string; coach?: boolean } = {}): Slot[] {
  const type = s.types.find((t) => t.id === typeId);
  if (!type) return [];
  const nowMs = at(now.date, now.time);
  const live = s.bookings.filter((b) => b.status === "booked" && b.date === date);
  const blocks = s.blocks.filter((b) => b.date === date);
  const out: Slot[] = [];
  for (const h of s.hours.filter((x) => x.weekday === weekdayOf(date)).sort((a, b) => mins(a.from) - mins(b.from))) {
    // Slots step by the session length from the opening time. When a booking sits across a slot, one slot is
    // offered right where that booking ends (a 16:30 booking gives 17:30), then the day snaps back to the hour.
    const open = mins(h.from);
    const gridNext = (x: number) => open + Math.ceil((x - open) / type.minutes) * type.minutes;
    for (let t = open; t + type.minutes <= mins(h.to);) {
      const over = live.filter((b) => overlaps(t, t + type.minutes, mins(b.start), mins(b.start) + b.minutes)).sort((a, b) => mins(a.start) - mins(b.start));
      const booking = over[0];
      const lastEnd = Math.max(t + type.minutes, ...over.map((b) => mins(b.start) + b.minutes));
      // a taken slot shows the booking's own time (16:30 to 17:30), a free one the session length
      const sStart = booking ? Math.max(t, mins(booking.start)) : t, sEnd = booking ? lastEnd : t + type.minutes;
      const start = hhmm(sStart), end = hhmm(sEnd);
      const startMs = at(date, start);
      const blocked = blocks.some((b) => !b.from || !b.to || overlaps(sStart, sEnd, mins(b.from), mins(b.to)));
      let state: SlotState;
      if (startMs <= nowMs) state = "past";
      else if (booking) state = booking.clientId === viewer.clientId ? "yours" : "taken";
      else if (blocked) state = "blocked";
      else if (!viewer.coach && startMs - nowMs < type.noticeHours * 3_600_000) state = "too_soon";
      else state = "free";
      const slot: Slot = { start, end, state };
      if (booking && (viewer.coach || booking.clientId === viewer.clientId)) { slot.bookingId = booking.id; slot.clientId = booking.clientId; }
      out.push(slot);
      // after a booking the next slot starts where it ends; after a free slot the day goes back to the grid
      t = booking ? sEnd : gridNext(sEnd);
    }
  }
  return out;
}

/** For the day picker: how many free, and a plain word when there are none. */
export function dayLabel(slots: Slot[]): { free: number; text: string } {
  const free = slots.filter((x) => x.state === "free").length;
  if (slots.length === 0) return { free, text: "Closed" };
  if (free > 0) return { free, text: `${free} free` };
  if (slots.some((x) => x.state === "yours")) return { free, text: "Booked" };
  if (slots.every((x) => x.state === "blocked" || x.state === "past")) return { free, text: "Not available" };
  return { free, text: "Full" };
}

const weekStart = (date: string) => addDays(date, 1 - weekdayOf(date));

/** Why a client can't book this, in plain words, or null if they can. */
export function bookingProblem(s: BookingSetup, clientId: string, tierId: string | undefined, typeId: string, date: string, start: string, now: Now): string | null {
  const type = s.types.find((t) => t.id === typeId);
  if (!type || !type.on) return "That session type isn't open for booking.";
  if (type.tierIds.length && (!tierId || !type.tierIds.includes(tierId))) return "That one isn't part of your plan. Ask Rhys if you'd like it.";
  const slot = slotsForDay(s, typeId, date, now, { clientId }).find((x) => x.start === start);
  if (!slot) return "That time isn't one of Rhys's slots.";
  if (slot.state === "yours") return "You've already got that one.";
  if (slot.state === "taken") return "Someone's just taken that. Pick another time.";
  if (slot.state === "blocked") return "Rhys isn't free then.";
  if (slot.state === "too_soon") return `Book at least ${type.noticeHours} hours ahead. For anything sooner, message Rhys.`;
  if (slot.state === "past") return "That time's gone.";
  const ws = weekStart(date), we = addDays(ws, 6);
  const thisWeek = s.bookings.filter((b) => b.clientId === clientId && b.typeId === typeId && b.status === "booked" && b.date >= ws && b.date <= we).length;
  if (thisWeek >= type.perWeek) return `That's your ${type.perWeek === 1 ? "one" : type.perWeek} ${type.name.toLowerCase()}${type.perWeek === 1 ? "" : "s"} for that week. Pick another week, or ask Rhys.`;
  return null;
}

export function book(s: BookingSetup, clientId: string, tierId: string | undefined, typeId: string, date: string, start: string, now: Now, id: string): { setup: BookingSetup; error: string | null } {
  const error = bookingProblem(s, clientId, tierId, typeId, date, start, now);
  if (error) return { setup: s, error };
  const type = s.types.find((t) => t.id === typeId)!;
  return { setup: { ...s, bookings: [...s.bookings, { id, clientId, typeId, date, start, minutes: type.minutes, status: "booked" }] }, error: null };
}

/** Clients cancel in the app up to the type's window. Inside it, they message Rhys. */
export function canCancel(s: BookingSetup, b: Booking, now: Now): boolean {
  const type = s.types.find((t) => t.id === b.typeId);
  if (!type || b.status !== "booked") return false;
  return at(b.date, b.start) - at(now.date, now.time) >= type.cancelHours * 3_600_000;
}

export function cancel(s: BookingSetup, bookingId: string): BookingSetup {
  return { ...s, bookings: s.bookings.map((b) => (b.id === bookingId ? { ...b, status: "cancelled" as const } : b)) };
}

/** Rhys taps a slot to grey it out, or taps a greyed one to open it again. */
export function toggleBlock(s: BookingSetup, date: string, from: string, to: string, id: string): BookingSetup {
  const hit = s.blocks.find((b) => b.date === date && b.from === from && b.to === to);
  if (hit) return { ...s, blocks: s.blocks.filter((b) => b !== hit) };
  return { ...s, blocks: [...s.blocks, { id, date, from, to }] };
}

export function toggleDay(s: BookingSetup, date: string, id: string): BookingSetup {
  const hit = s.blocks.find((b) => b.date === date && !b.from);
  if (hit) return { ...s, blocks: s.blocks.filter((b) => b !== hit) };
  return { ...s, blocks: [...s.blocks, { id, date }] };
}

/** A calendar file for the client's own phone calendar. No other client's details are ever in it. */
export function icsFor(b: Booking, type: SessionType, coachName: string): string {
  const stamp = (d: string, t: string) => `${d.replaceAll("-", "")}T${t.replace(":", "")}00`;
  const end = hhmm(mins(b.start) + b.minutes);
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//RDH Coaching//Bookings//EN", "BEGIN:VEVENT",
    `UID:${b.id}@rdhcoaching`, `DTSTAMP:${stamp(b.date, b.start)}`,
    `DTSTART;TZID=Europe/London:${stamp(b.date, b.start)}`, `DTEND;TZID=Europe/London:${stamp(b.date, end)}`,
    `SUMMARY:${type.name} with ${coachName}`, `LOCATION:${type.where}`, "END:VEVENT", "END:VCALENDAR", "",
  ].join("\r\n");
}

export const endOf = (b: Booking) => hhmm(mins(b.start) + b.minutes);
