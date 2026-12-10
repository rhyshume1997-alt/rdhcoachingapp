-- Loom video replies to check-ins, and the "At risk" radar on Rhys's Today.

-- 1. A Loom video with a check-in reply. Stored inside reply_extras as the embed URL only, in the
-- one shape the server builds (https, www.loom.com, /embed/<32 hex>). It sits on the check-in row,
-- so the client reads only their own and Rhys only his clients' (the checkin policies), and clients
-- still can't write reply_extras at all (checkin_guard, 0017).
alter table checkin drop constraint if exists checkin_reply_loom;
alter table checkin add constraint checkin_reply_loom check (
  reply_extras is null or reply_extras->'loom' is null
  or (jsonb_typeof(reply_extras->'loom') = 'string' and reply_extras->>'loom' ~ '^https://www\.loom\.com/embed/[0-9a-f]{32}$'));

-- A reply needs words or a video. A video-only reply keeps coach_reply as '' so it still counts
-- as replied everywhere that looks for coach_reply is not null.
alter table checkin drop constraint if exists checkin_reply_something;
alter table checkin add constraint checkin_reply_something check (
  coach_reply is null or btrim(coach_reply) <> '' or (reply_extras is not null and reply_extras ? 'loom')) not valid;

-- 2. When a client cancelled a booking, for "cancelled 2+ sessions in 30 days". Set by Postgres,
-- never by the app. Older cancellations have no date and aren't counted.
alter table booking add column if not exists cancelled_at timestamptz;
create or replace function booking_cancelled_at() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    new.cancelled_at := case when new.status = 'cancelled' then now() end;
  elsif new.status = 'cancelled' and old.status <> 'cancelled' then
    new.cancelled_at := now();
  elsif new.status <> 'cancelled' then
    new.cancelled_at := null;
  else
    new.cancelled_at := old.cancelled_at;
  end if;
  return new;
end $$;
drop trigger if exists booking_cancelled_at on booking;
create trigger booking_cancelled_at before insert or update on booking for each row execute function booking_cancelled_at();
create index if not exists booking_client_cancelled on booking (client_id, cancelled_at) where status = 'cancelled';

-- 3. "Spoke to them": Rhys snoozes someone on the At risk list for 14 days. The list itself is
-- worked out fresh from logs each time and never stored; this is the only thing kept. Coach only:
-- there's no client policy, so a client can't see that they were ever on it.
create table if not exists radar_snooze (
  client_id   uuid primary key references client(id) on delete cascade,
  coach_id    uuid not null references coach(user_id),
  until       date not null,
  created_at  timestamptz not null default now(),
  check (until >= (created_at at time zone 'Europe/London')::date and until <= (created_at at time zone 'Europe/London')::date + 31)
);
alter table radar_snooze enable row level security;
alter table radar_snooze force row level security;
drop policy if exists rs_coach on radar_snooze;
create policy rs_coach on radar_snooze
  using (app_role() = 'coach' and coach_id = app_user_id() and can_access_client(client_id))
  with check (app_role() = 'coach' and coach_id = app_user_id() and can_access_client(client_id));
grant select, insert, update, delete on radar_snooze to app_rw;
