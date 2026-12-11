import "server-only";
import { whatsAppLink } from "@/domain/business/billing";
import { addDays, type Block, type Booking, type BookingSetup, type Hours, type Now, type SessionType } from "@/domain/coaching/booking";
import { all, asUser, one, type Tx, type Who } from "../db";
import { isUuid, uuid } from "../crypto";
import { londonDate } from "../env";

/**
 * Bookings, live. Rhys sets session types, hours and greyed-out times. Clients book and cancel
 * only through book_session() and cancel_booking() in Postgres, which apply every rule again and
 * refuse overlaps. Other people's bookings reach a client only as busy times (busy_times()),
 * shown as "Not available": never a name, never whose.
 */

type ClientWho = Who & { clientId: string };
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export function londonNow(d = new Date()): Now {
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
  return { date: londonDate(d), time };
}

const hm = (col: string) => `to_char(${col}, 'HH24:MI')`;
const localDate = (col: string) => `to_char((${col} at time zone 'Europe/London')::date, 'YYYY-MM-DD')`;
const localTime = (col: string) => `to_char(${col} at time zone 'Europe/London', 'HH24:MI')`;

async function readTypes(c: Tx, withTiers: boolean): Promise<SessionType[]> {
  const rows = await all<{ id: string; name: string; minutes: number; location: string; notice_hours: number; cancel_hours: number; per_week: number; enabled: boolean }>(c,
    "select id, name, minutes, location, notice_hours, cancel_hours, per_week, enabled from session_type order by name");
  const tiers = withTiers ? await all<{ session_type_id: string; tier_id: string }>(c, "select session_type_id, tier_id from session_type_tier") : [];
  return rows.map((r) => ({
    id: r.id, name: r.name, minutes: r.minutes, where: r.location, noticeHours: r.notice_hours, cancelHours: r.cancel_hours, perWeek: r.per_week,
    tierIds: tiers.filter((t) => t.session_type_id === r.id).map((t) => t.tier_id), on: r.enabled,
  }));
}

const readHours = (c: Tx) => all<Hours>(c, `select weekday, ${hm("opens")} "from", ${hm("closes")} "to" from coach_hours order by weekday, opens`);

async function readBookings(c: Tx, from: string, to: string): Promise<Booking[]> {
  return all<Booking>(c, `
    select id, client_id "clientId", session_type_id "typeId", ${localDate("starts_at")} "date", ${localTime("starts_at")} "start",
           (extract(epoch from ends_at - starts_at) / 60)::int minutes, status
      from booking where status = 'booked' and starts_at >= ($1::date - 1)::timestamptz and starts_at < ($2::date + 1)::timestamptz order by starts_at`, [from, to]);
}

/* ------------------------------ Rhys ------------------------------ */

export interface Diary { setup: BookingSetup; now: Now; names: Record<string, string>; tiers: { id: string; name: string }[] }

/** Rhys's diary from `monday` (a week, or more so a booking can be moved further on), with names. */
export async function loadDiary(coach: Who, monday: string, days = 7): Promise<Diary> {
  const from = DATE.test(monday) ? monday : londonDate();
  const to = addDays(from, Math.max(7, Math.min(56, Math.trunc(days) || 7)));
  return asUser(coach, async (c) => {
    const types = await readTypes(c, true);
    const hours = await readHours(c);
    // time off over several days shows on each of its days in the week, as a whole day
    const blocks = await all<Block>(c, `
      select k.id, to_char(d, 'YYYY-MM-DD') "date", ${hm("k.from_time")} "from", ${hm("k.to_time")} "to", k.note
        from coach_block k, generate_series(greatest(k.day, $1::date)::timestamp, least(coalesce(k.until_day, k.day), $2::date - 1)::timestamp, interval '1 day') d
       where k.day < $2 and coalesce(k.until_day, k.day) >= $1`, [from, to]);
    const bookings = await readBookings(c, from, to);
    const names = Object.fromEntries((await all<{ id: string; name: string }>(c, "select id, preferred_name name from client")).map((r) => [r.id, r.name]));
    const tiers = await all<{ id: string; name: string }>(c, "select id, name from coaching_tier where archived_at is null order by sort, name");
    return {
      setup: { types, hours, blocks: blocks.map((b) => ({ id: b.id, date: b.date, ...(b.from ? { from: b.from, to: b.to } : {}), ...(b.note ? { note: b.note } : {}) })), bookings },
      now: londonNow(), names, tiers,
    };
  });
}

export function typeProblems(t: SessionType): string | null {
  if (!t.name.trim() || t.name.trim().length > 40) return "Give each session type a name, up to 40 characters.";
  if (!Number.isInteger(t.minutes) || t.minutes < 10 || t.minutes > 180) return `${t.name}: 10 to 180 minutes.`;
  if (!Number.isInteger(t.noticeHours) || t.noticeHours < 0 || t.noticeHours > 168) return `${t.name}: book-ahead hours need to be 0 to 168.`;
  if (!Number.isInteger(t.cancelHours) || t.cancelHours < 0 || t.cancelHours > 168) return `${t.name}: cancel hours need to be 0 to 168.`;
  if (!Number.isInteger(t.perWeek) || t.perWeek < 1 || t.perWeek > 14) return `${t.name}: 1 to 14 a week.`;
  if (String(t.where ?? "").length > 80) return `${t.name}: keep where it is under 80 characters.`;
  return null;
}

/** Saves the session types. New ones get an id; none are deleted, only switched off, so old bookings keep their type. */
export async function saveTypes(coach: Who, input: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!Array.isArray(input) || input.length > 20) return { ok: false, error: "That didn't come through. Reload and try again." };
  const types = input as SessionType[];
  for (const t of types) {
    const p = typeProblems({ ...t, name: String(t?.name ?? "") });
    if (p) return { ok: false, error: p };
    if (!Array.isArray(t.tierIds) || !t.tierIds.every(isUuid)) return { ok: false, error: "Pick tiers from your list." };
  }
  return asUser(coach, async (c) => {
    for (const t of types) {
      const id = isUuid(t.id) && (await one(c, "select 1 from session_type where id = $1", [t.id])) ? t.id : uuid();
      await c.query(`insert into session_type (id, coach_id, name, minutes, location, notice_hours, cancel_hours, per_week, enabled) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
        on conflict (id) do update set name = excluded.name, minutes = excluded.minutes, location = excluded.location, notice_hours = excluded.notice_hours,
          cancel_hours = excluded.cancel_hours, per_week = excluded.per_week, enabled = excluded.enabled`,
        [id, coach.userId, t.name.trim(), t.minutes, String(t.where ?? "").trim(), t.noticeHours, t.cancelHours, t.perWeek, !!t.on]);
      await c.query("delete from session_type_tier where session_type_id = $1", [id]);
      for (const tier of new Set(t.tierIds)) await c.query("insert into session_type_tier (session_type_id, tier_id) values ($1, $2)", [id, tier]);
    }
    return { ok: true as const };
  }).catch(() => ({ ok: false as const, error: "Couldn't save that. Check the tiers are still yours." }));
}

export async function saveHours(coach: Who, weekday: number, hours: { from: string; to: string }[]): Promise<{ ok: boolean; error?: string }> {
  if (!Number.isInteger(weekday) || weekday < 1 || weekday > 7 || !Array.isArray(hours) || hours.length > 6) return { ok: false, error: "That didn't come through." };
  for (const h of hours) if (!TIME.test(h?.from) || !TIME.test(h?.to) || h.to <= h.from) return { ok: false, error: "Use HH:MM-HH:MM, finishing after it starts." };
  const sorted = [...hours].sort((a, b) => a.from.localeCompare(b.from));
  if (sorted.some((h, i) => i > 0 && h.from < sorted[i - 1]!.to)) return { ok: false, error: "Those hours overlap." };
  return asUser(coach, async (c) => {
    await c.query("delete from coach_hours where coach_id = $1 and weekday = $2", [coach.userId, weekday]);
    for (const h of sorted) await c.query("insert into coach_hours (coach_id, weekday, opens, closes) values ($1,$2,$3,$4)", [coach.userId, weekday, h.from, h.to]);
    return { ok: true };
  });
}

/** Grey out a slot (or the whole day with no times), or open it again. Never touches a booking. */
export async function toggleBlock(coach: Who, date: string, from: string | null, to: string | null): Promise<{ ok: boolean }> {
  if (!DATE.test(date) || (from == null) !== (to == null) || (from != null && (!TIME.test(from) || !(TIME.test(to!) || to === "24:00") || to! <= from))) return { ok: false };
  const end = to === "24:00" ? "23:59" : to;
  return asUser(coach, async (c) => {
    const hit = await one<{ id: string }>(c, from == null
      ? "select id from coach_block where day = $1 and from_time is null and until_day is null"
      : "select id from coach_block where day = $1 and from_time = $2::time and to_time = $3::time", from == null ? [date] : [date, from, end]);
    if (hit) await c.query("delete from coach_block where id = $1", [hit.id]);
    else await c.query("insert into coach_block (id, coach_id, day, from_time, to_time) values ($1,$2,$3,$4,$5)", [uuid(), coach.userId, date, from, end]);
    return { ok: true };
  });
}

/** "Tue 16 Dec, 14:00", for notifications. */
export function bookingWhen(date: string, start: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  return `${new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(d).replace(",", "")}, ${start}`;
}

/** A booking, as the words a notification needs: whose, which session and when. */
export interface BookingNote { coachId: string; clientId: string; name: string; session: string; when: string }

const NOTE_SQL = `select cl.coach_id "coachId", b.client_id "clientId", cl.preferred_name name, t.name session,
    ${localDate("b.starts_at")} "date", ${localTime("b.starts_at")} "start"
   from booking b join client cl on cl.id = b.client_id join session_type t on t.id = b.session_type_id where b.id = $1`;
const toNote = (r: Omit<BookingNote, "when"> & { date: string; start: string }): BookingNote =>
  ({ coachId: r.coachId, clientId: r.clientId, name: r.name, session: r.session, when: bookingWhen(r.date, r.start) });

/** Rhys cancels someone's booking (they're told; nothing is charged here). */
export async function coachCancelBooking(coach: Who, id: string): Promise<{ ok: boolean; note?: BookingNote }> {
  if (!isUuid(id)) return { ok: false };
  return asUser(coach, async (c) => {
    const r = await c.query("update booking set status = 'cancelled', cancelled_by = 'coach' where id = $1 and status = 'booked'", [id]);
    if (!r.rowCount) return { ok: false };
    const n = await one<Omit<BookingNote, "when"> & { date: string; start: string }>(c, NOTE_SQL, [id]);
    return n ? { ok: true, note: toNote(n) } : { ok: true };
  });
}

/** The client's own booking, for telling Rhys about it. RLS only lets them read their own. */
export async function myBookingNote(who: ClientWho, id: string): Promise<BookingNote | null> {
  if (!isUuid(id)) return null;
  const n = await asUser(who, (c) => one<Omit<BookingNote, "when"> & { date: string; start: string }>(c, NOTE_SQL, [id]));
  return n && n.clientId === who.clientId ? toNote(n) : null;
}

/* ------------------------------ the client ------------------------------ */

/** whatsapp: a wa.me link to message Rhys about moving a booking, only if Rhys has switched it on. */
export interface MyBooking { setup: BookingSetup; now: Now; coachName: string; whatsapp: string | null }

/**
 * What a client needs for the booking screen: the types open to them, Rhys's hours, their own
 * bookings, and everyone else's time as plain "not available" ranges.
 */
export async function myBooking(who: ClientWho, days = 14): Promise<MyBooking> {
  const now = londonNow();
  const to = addDays(now.date, days);
  return asUser(who, async (c) => {
    const types = (await readTypes(c, false)).filter((t) => t.on);
    const open = await all<{ id: string }>(c, "select id from session_type where enabled and session_type_open_to_me(id)");
    const mine = await readBookings(c, now.date, to);
    // clipped to the window, so a long stretch of time off that started earlier still shows
    const busy = await all<{ d0: string; t0: string; d1: string; t1: string }>(c, `
      with w as (select ($1::date + time '00:00') at time zone 'Europe/London' w0, ($2::date + 1 + time '00:00') at time zone 'Europe/London' w1),
           r as (select greatest(lower(b), w0) lo, least(upper(b), w1) hi from w, busy_times(w0, w1) b)
      select ${localDate("lo")} d0, ${localTime("lo")} t0, ${localDate("hi")} d1, ${localTime("hi")} t1 from r where hi > lo`, [now.date, to]);
    // ranges into per-day "not available" stretches; the client's own bookings still show as theirs
    const blocks: Block[] = [];
    busy.forEach((b, i) => {
      for (let d = b.d0, k = 0; d <= b.d1 && k < 40; d = addDays(d, 1), k++) {
        const from = d === b.d0 ? b.t0 : "00:00";
        const end = d === b.d1 ? b.t1 : "24:00";
        if (end > from) blocks.push({ id: `busy${i}_${k}`, date: d, from, to: end });
      }
    });
    const wa = await one<{ whatsapp: string; name: string }>(c, `
      select cc.whatsapp, me.preferred_name name from client me join coach_contact cc on cc.coach_id = me.coach_id
       where me.id = $1 and cc.whatsapp_on and cc.whatsapp is not null`, [who.clientId]);
    return {
      setup: { types: types.filter((t) => open.some((o) => o.id === t.id)).map((t) => ({ ...t, tierIds: [] })), hours: await readHours(c), blocks, bookings: mine },
      now, coachName: "Rhys", whatsapp: wa ? whatsAppLink(wa.whatsapp, wa.name) : null,
    };
  });
}

const BOOK_WORDS: Record<string, string> = {
  not_a_client: "Sign in again and try that.",
  no_such_type: "That session type isn't open for booking.",
  not_on_plan: "That one isn't part of your plan. Ask Rhys if you'd like it.",
  too_soon: "That's too soon to book. For anything sooner, message Rhys.",
  not_a_slot: "That time isn't one of Rhys's slots.",
  taken: "Someone's just taken that. Pick another time.",
  week_full: "That's your lot for that week. Pick another week, or ask Rhys.",
};

export async function bookSession(who: ClientWho, typeId: string, date: string, start: string): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  if (!isUuid(typeId) || !DATE.test(date) || !TIME.test(start)) return { ok: false, error: "That time isn't one of Rhys's slots." };
  const id = uuid();
  const r = await asUser(who, (c) => one<{ r: string }>(c, "select book_session($1, ($2::date + $3::time) at time zone 'Europe/London', $4) r", [typeId, date, start, id]));
  return r?.r === "booked" ? { ok: true, id } : { ok: false, error: BOOK_WORDS[r?.r ?? ""] ?? "Couldn't book that. Try again." };
}

export async function cancelMyBooking(who: ClientWho, id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isUuid(id)) return { ok: false, error: "Couldn't find that booking." };
  const r = await asUser(who, (c) => one<{ r: string }>(c, "select cancel_booking($1) r", [id]));
  if (r?.r === "cancelled") return { ok: true };
  return { ok: false, error: r?.r === "message_rhys" ? "It's too close to cancel in the app. Message Rhys to move it." : "Couldn't find that booking." };
}

/** For Today: their next session, and whether there's anything they could book. */
export async function bookingSummary(who: ClientWho): Promise<{ bookable: boolean; next: { date: string; start: string; name: string } | null }> {
  return asUser(who, async (c) => {
    const open = await one(c, "select 1 from session_type where enabled and session_type_open_to_me(id) limit 1");
    const next = await one<{ date: string; start: string; name: string }>(c, `
      select ${localDate("b.starts_at")} "date", ${localTime("b.starts_at")} "start", t.name from booking b join session_type t on t.id = b.session_type_id
       where b.status = 'booked' and b.starts_at > now() order by b.starts_at limit 1`);
    return { bookable: !!open, next };
  });
}
