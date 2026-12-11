-- Calendar and off-plan sessions.
--
-- Rhys's availability is what was already here: his weekly hours (coach_hours) and greyed-out
-- times (coach_block). This adds time off over several whole days, a way for clients to move a
-- booking in one step, a private calendar feed for Rhys, and off-plan sessions (a class, sport,
-- another gym session) on the cardio log that was already here.

-- ───────────────────────── time off ─────────────────────────
-- A greyed-out stretch can run over several whole days (a holiday). Clients still only ever get
-- it as a busy time range, never the note.
alter table coach_block add column if not exists until_day date;
alter table coach_block drop constraint if exists coach_block_until_check;
alter table coach_block add constraint coach_block_until_check
  check (until_day is null or (from_time is null and until_day >= day and until_day <= day + 366));

-- One coach's greyed-out time as ranges. Only the functions below call it (not the app role).
create or replace function coach_block_ranges(cid uuid, from_ts timestamptz, to_ts timestamptz) returns setof tstzrange
  language sql stable security definer set search_path = public as $$
  select tstzrange((k.day + coalesce(k.from_time, '00:00')) at time zone 'Europe/London',
                   case when k.to_time is null then (coalesce(k.until_day, k.day) + 1)::timestamp at time zone 'Europe/London'
                        else (k.day + k.to_time) at time zone 'Europe/London' end)
    from coach_block k
   where k.coach_id = cid
     and k.day <= (to_ts at time zone 'Europe/London')::date
     and coalesce(k.until_day, k.day) >= (from_ts at time zone 'Europe/London')::date
$$;
revoke all on function coach_block_ranges(uuid, timestamptz, timestamptz) from public;

-- Busy time for the caller's coach, as ranges only: no names, no ids, no notes. Same as before,
-- with time off over several days included.
create or replace function busy_times(from_ts timestamptz, to_ts timestamptz) returns setof tstzrange language sql stable
  security definer set search_path = public as $$
  select tstzrange(b.starts_at, b.ends_at) from booking b, my_client() c
   where b.coach_id = c.coach_id and b.status = 'booked' and b.starts_at < to_ts and b.ends_at > from_ts
  union all
  select r from my_client() c, coach_block_ranges(c.coach_id, from_ts, to_ts) r
$$;

-- ───────────────────────── moving a booking ─────────────────────────
-- One step for the client: the new time is booked and the old one let go in the same transaction,
-- with book_session()'s rules. The old time has to be outside both the book-ahead and the cancel
-- window (inside it, they message Rhys); the new time has to be on Rhys's grid, in his hours, free,
-- and far enough ahead; the week's limit doesn't count the booking being moved. Postgres still
-- refuses an overlap through the booking table's exclusion constraint.
create or replace function move_booking(bid uuid, start_at timestamptz) returns text language plpgsql volatile
  security definer set search_path = public as $$
declare
  c client; b booking; t session_type; local_start timestamp; end_at timestamptz; wk_start date;
begin
  select * into c from my_client();
  if c.id is null then return 'not_a_client'; end if;
  select bk.* into b from booking bk where bk.id = bid and bk.client_id = c.id and bk.status = 'booked' for update;
  if b.id is null then return 'not_found'; end if;
  select * into t from session_type where id = b.session_type_id and coach_id = c.coach_id and enabled;
  if t.id is null then return 'no_such_type'; end if;
  if exists (select 1 from session_type_tier x where x.session_type_id = t.id)
     and not exists (select 1 from session_type_tier x where x.session_type_id = t.id and x.tier_id = c.tier_id) then return 'not_on_plan'; end if;
  if b.starts_at < now() + make_interval(hours => greatest(t.notice_hours, t.cancel_hours)) then return 'message_rhys'; end if;
  if start_at = b.starts_at then return 'same_time'; end if;
  if start_at < now() + make_interval(hours => t.notice_hours) then return 'too_soon'; end if;
  local_start := start_at at time zone 'Europe/London';
  end_at := start_at + make_interval(mins => t.minutes);
  if not exists (select 1 from coach_hours h where h.coach_id = c.coach_id and h.weekday = extract(isodow from local_start)
                 and local_start::time >= h.opens and (local_start + make_interval(mins => t.minutes))::time <= h.closes
                 and mod(extract(epoch from (local_start::time - h.opens))::int / 60, t.minutes) = 0) then return 'not_a_slot'; end if;
  if exists (select 1 from booking x where x.coach_id = c.coach_id and x.status = 'booked' and x.id <> b.id
               and tstzrange(x.starts_at, x.ends_at) && tstzrange(start_at, end_at))
     or exists (select 1 from coach_block_ranges(c.coach_id, start_at, end_at) r where r && tstzrange(start_at, end_at)) then return 'taken'; end if;
  wk_start := local_start::date - (extract(isodow from local_start)::int - 1);
  if (select count(*) from booking x where x.client_id = c.id and x.session_type_id = t.id and x.status = 'booked' and x.id <> b.id
        and (x.starts_at at time zone 'Europe/London')::date between wk_start and wk_start + 6) >= t.per_week then return 'week_full'; end if;
  update booking set starts_at = start_at, ends_at = end_at where id = b.id;
  return 'moved';
exception when exclusion_violation then return 'taken';
end $$;

-- ───────────────────────── Rhys's calendar feed ─────────────────────────
-- A private .ics link for Rhys's phone calendar. Only the SHA-256 of the token is kept; making a
-- new one replaces the old. Like the other sign-in tables, only the login role reads or writes it.
create table if not exists calendar_feed (
  coach_id    uuid primary key references coach(user_id) on delete cascade,
  token_hash  bytea not null unique check (length(token_hash) = 32),
  created_at  timestamptz not null default now()
);
revoke all on calendar_feed from app_rw;
alter table calendar_feed enable row level security;  alter table calendar_feed force row level security;
-- no policies: only the login role (which bypasses RLS) reads or writes it

-- ───────────────────────── off-plan sessions ─────────────────────────
-- The cardio log becomes the log of everything outside the plan: cardio, a class, sport or another
-- gym session. Effort is now optional, as a 1-10 or the old easy/steady/hard words, and a class
-- or sport can say what it was ("Spin"). The policies are unchanged: clients read and write only
-- their own, Rhys reads his clients'. Only cardio kinds count toward Rhys's cardio number, and
-- none of it counts toward planned sessions (that's worked out from workout_session only).
alter table cardio_entry drop constraint if exists cardio_entry_kind_check;
alter table cardio_entry add constraint cardio_entry_kind_check
  check (kind in ('walk', 'run', 'bike', 'row', 'swim', 'class', 'sport', 'gym', 'other'));
alter table cardio_entry alter column effort drop not null;
alter table cardio_entry add column if not exists rpe int check (rpe between 1 and 10);
alter table cardio_entry add column if not exists label text check (length(label) <= 40);
