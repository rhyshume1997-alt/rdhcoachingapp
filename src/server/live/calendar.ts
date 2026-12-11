import "server-only";
import { addDays } from "@/domain/coaching/booking";
import { mondayOf, shortWhen, type FeedEvent } from "@/domain/coaching/calendar";
import { all, asUser, one, type Who } from "../db";
import { isUuid, uuid } from "../crypto";
import { londonDate } from "../env";
import { bookingWhen, londonNow, myBooking, type MyBooking } from "./booking";

/**
 * The client's calendar, moving bookings, and Rhys's time off. Clients move a booking only through
 * move_booking() in Postgres, which applies book_session()'s rules again in one transaction.
 * They see Rhys's hours and everyone else's time as busy ranges (busy_times()), never whose.
 */

type ClientWho = Who & { clientId: string };
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
/** How many weeks ahead the client's calendar goes, this one included. */
export const CALENDAR_WEEKS = 4;

export interface MyCalendar extends MyBooking { monday: string; weeks: number; trainingDays: number[] }

/** This week and the next three: Rhys's hours, busy time as ranges, their bookings and training days. */
export async function myCalendar(who: ClientWho): Promise<MyCalendar> {
  const now = londonNow();
  const monday = mondayOf(now.date);
  const days = Math.max(1, Math.round((Date.parse(`${addDays(monday, CALENDAR_WEEKS * 7)}T12:00:00Z`) - Date.parse(`${now.date}T12:00:00Z`)) / 86_400_000));
  const [base, pref] = await Promise.all([
    myBooking(who, days),
    asUser(who, (c) => one<{ td: number[] }>(c, "select training_days td from notification_pref where client_id = $1", [who.clientId])),
  ]);
  return { ...base, monday, weeks: CALENDAR_WEEKS, trainingDays: pref?.td ?? [] };
}

const MOVE_WORDS: Record<string, string> = {
  not_a_client: "Sign in again and try that.",
  not_found: "Couldn't find that booking.",
  no_such_type: "That session type isn't open for booking any more. Message Rhys.",
  not_on_plan: "That one isn't part of your plan any more. Message Rhys.",
  message_rhys: "It's too close to move in the app. Message Rhys to move it.",
  same_time: "That's when it is already.",
  too_soon: "That's too soon to book. For anything sooner, message Rhys.",
  not_a_slot: "That time isn't one of Rhys's slots.",
  taken: "Someone's just taken that. Pick another time.",
  week_full: "That's your lot for that week. Pick another week, or ask Rhys.",
};

/** `moves` counts this booking's moves, so each move has its own notification (moving back to an earlier time still tells Rhys). */
export interface MoveNote { coachId: string; clientId: string; name: string; session: string; when: string; to: string; moves: number }

/** One step: the new time's booked and the old one let go, in Postgres, or nothing changes. */
export async function moveMyBooking(who: ClientWho, id: string, date: string, start: string): Promise<{ ok: true; note: MoveNote | null } | { ok: false; error: string }> {
  if (!isUuid(id)) return { ok: false, error: MOVE_WORDS.not_found! };
  if (!DATE.test(date) || !TIME.test(start)) return { ok: false, error: MOVE_WORDS.not_a_slot! };
  return asUser(who, async (c) => {
    const r = await one<{ r: string }>(c, "select move_booking($1, ($2::date + $3::time) at time zone 'Europe/London') r", [id, date, start]);
    if (r?.r !== "moved") return { ok: false as const, error: MOVE_WORDS[r?.r ?? ""] ?? "Couldn't move that. Try again." };
    const n = await one<{ coachId: string; clientId: string; name: string; session: string; date: string; start: string; moves: number }>(c, `
      select cl.coach_id "coachId", b.client_id "clientId", cl.preferred_name name, t.name session, b.moves,
             to_char((b.starts_at at time zone 'Europe/London')::date, 'YYYY-MM-DD') "date", to_char(b.starts_at at time zone 'Europe/London', 'HH24:MI') "start"
        from booking b join client cl on cl.id = b.client_id join session_type t on t.id = b.session_type_id where b.id = $1 and b.client_id = $2`, [id, who.clientId]);
    return { ok: true as const, note: n ? { coachId: n.coachId, clientId: n.clientId, name: n.name, session: n.session, when: bookingWhen(n.date, n.start), to: shortWhen(n.date, n.start), moves: n.moves } : null };
  });
}

/**
 * Rhys moves someone's booking from his diary. It has to be in the future and can't overlap
 * anything (the exclusion constraint). His own hours and greyed-out times are his to overrule.
 */
export async function coachMoveBooking(coach: Who, id: string, date: string, start: string): Promise<{ ok: true; clientId: string; session: string; when: string; moves: number } | { ok: false; error: string }> {
  if (!isUuid(id) || !DATE.test(date) || !TIME.test(start)) return { ok: false, error: "Pick a day and a time." };
  return asUser(coach, async (c) => {
    // the same diary lock clients' bookings and moves take, so they don't cross
    await c.query("select lock_coach_diary($1)", [coach.userId]);
    await c.query("savepoint mv");
    try {
      const r = await one<{ client_id: string; session: string; moves: number }>(c, `
        update booking b set starts_at = ($2::date + $3::time) at time zone 'Europe/London',
                             ends_at = ($2::date + $3::time) at time zone 'Europe/London' + (b.ends_at - b.starts_at),
                             moves = b.moves + 1
          from session_type t
         where b.id = $1 and b.status = 'booked' and t.id = b.session_type_id and ($2::date + $3::time) at time zone 'Europe/London' > now()
        returning b.client_id, t.name session, b.moves`, [id, date, start]);
      if (!r) return { ok: false as const, error: "Couldn't move that. It may have been cancelled, or the time's gone." };
      return { ok: true as const, clientId: r.client_id, session: r.session, when: bookingWhen(date, start), moves: r.moves };
    } catch (e) {
      await c.query("rollback to savepoint mv");
      if ((e as { code?: string }).code === "23P01") return { ok: false as const, error: "That clashes with another booking." };
      throw e;
    }
  });
}

/* ------------------------------ Rhys's time off ------------------------------ */

export interface TimeOff { id: string; from: string; until: string; fromTime: string | null; toTime: string | null; note: string | null }

/** Time off from today on: whole days (one or several) and part days, with Rhys's notes. */
export async function listTimeOff(coach: Who): Promise<TimeOff[]> {
  return asUser(coach, (c) => all<TimeOff>(c, `
    select id, to_char(day, 'YYYY-MM-DD') "from", to_char(coalesce(until_day, day), 'YYYY-MM-DD') "until",
           to_char(from_time, 'HH24:MI') "fromTime", to_char(to_time, 'HH24:MI') "toTime", note
      from coach_block where coalesce(until_day, day) >= $1 and (note is not null or until_day is not null or from_time is null)
     order by day, from_time nulls first limit 100`, [londonDate()]));
}

export interface TimeOffInput { from: string; until?: string | null; fromTime?: string | null; toTime?: string | null; note?: string | null }

export function timeOffProblem(t: TimeOffInput, today: string): string | null {
  if (!DATE.test(t.from ?? "")) return "Pick the first day.";
  const until = t.until || t.from;
  if (!DATE.test(until)) return "Pick the last day.";
  if (until < t.from) return "The last day has to be after the first.";
  if (until < today) return "That's all in the past.";
  if (Date.parse(`${until}T12:00:00Z`) - Date.parse(`${t.from}T12:00:00Z`) > 366 * 86_400_000) return "Up to a year at a time.";
  const part = Boolean(t.fromTime || t.toTime);
  if (part) {
    if (until !== t.from) return "Part of a day is for one day. Leave the times blank for whole days.";
    if (!TIME.test(t.fromTime ?? "") || !(TIME.test(t.toTime ?? "") || t.toTime === "24:00")) return "Use HH:MM for the times.";
    if (t.toTime! <= t.fromTime!) return "Finish after it starts.";
  }
  if ((t.note ?? "").length > 80) return "Keep the note under 80 characters.";
  return null;
}

/** Adds time off. Never touches a booking: anything already booked then stays booked. */
export async function addTimeOff(coach: Who, t: TimeOffInput): Promise<{ ok: true; clashes: number } | { ok: false; error: string }> {
  const p = timeOffProblem(t, londonDate());
  if (p) return { ok: false, error: p };
  const until = t.until || t.from;
  const part = Boolean(t.fromTime);
  return asUser(coach, async (c) => {
    await c.query("insert into coach_block (id, coach_id, day, until_day, from_time, to_time, note) values ($1,$2,$3,$4,$5,$6,$7)", [
      uuid(), coach.userId, t.from, !part && until !== t.from ? until : null, part ? t.fromTime : null, part ? (t.toTime === "24:00" ? "23:59" : t.toTime) : null, (t.note ?? "").trim() || null]);
    const n = await one<{ n: number }>(c, `
      select count(*)::int n from booking b where b.status = 'booked' and b.starts_at > now()
         and tstzrange(b.starts_at, b.ends_at) && tstzrange(($1::date + coalesce($3::time, '00:00')) at time zone 'Europe/London',
                                                        case when $3::time is null then ($2::date + 1)::timestamp at time zone 'Europe/London'
                                                             else ($1::date + $4::time) at time zone 'Europe/London' end)`,
      [t.from, until, part ? t.fromTime : null, part ? (t.toTime === "24:00" ? "23:59" : t.toTime) : null]);
    return { ok: true as const, clashes: n?.n ?? 0 };
  });
}

export async function removeTimeOff(coach: Who, id: string): Promise<{ ok: boolean }> {
  if (!isUuid(id)) return { ok: false };
  const n = await asUser(coach, async (c) => (await c.query("delete from coach_block where id = $1", [id])).rowCount ?? 0);
  return { ok: n > 0 };
}

/* ------------------------------ Rhys's calendar feed ------------------------------ */

/** Rhys's bookings from 30 days back to 120 ahead, as Rhys (RLS). First names and session types only. */
export async function feedEvents(coach: Who): Promise<FeedEvent[]> {
  return asUser(coach, (c) => all<FeedEvent>(c, `
    select b.id, split_part(cl.preferred_name, ' ', 1) "first", t.name session,
           to_char(b.starts_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') "startsAt", to_char(b.ends_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') "endsAt"
      from booking b join client cl on cl.id = b.client_id join session_type t on t.id = b.session_type_id
     where b.status = 'booked' and b.starts_at > now() - interval '30 days' and b.starts_at < now() + interval '120 days'
     order by b.starts_at limit 2000`));
}
