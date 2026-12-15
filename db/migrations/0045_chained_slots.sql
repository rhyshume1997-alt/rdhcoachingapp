-- Chained slots: a session starts on the opening grid, or where another booking that day ends (in whole
-- sessions after it). So a booking at 16:30 leaves 17:30 and 18:30 open and the day has no gaps.
-- Overlaps are still refused by the exclusion constraint, so this only widens which start times are allowed.
create or replace function slot_start_ok(cid uuid, local_start timestamp, mins int, skip uuid) returns boolean language sql stable
  security definer set search_path = public as $$
  select exists (
    select 1 from coach_hours h
     where h.coach_id = cid and h.weekday = extract(isodow from local_start)
       and local_start::time >= h.opens and (local_start + make_interval(mins => mins))::time <= h.closes
       and (
         mod(extract(epoch from (local_start::time - h.opens))::int / 60, mins) = 0
         or exists (
           select 1 from booking x
            where x.coach_id = cid and x.status = 'booked' and (skip is null or x.id <> skip)
              and (x.ends_at at time zone 'Europe/London')::date = local_start::date
              and (x.ends_at at time zone 'Europe/London')::time >= h.opens
              and (x.ends_at at time zone 'Europe/London')::time <= local_start::time
              and mod(extract(epoch from (local_start::time - (x.ends_at at time zone 'Europe/London')::time))::int / 60, mins) = 0))
  )
$$;

create or replace function book_session(type_id uuid, start_at timestamptz, new_id uuid) returns text language plpgsql volatile
  security definer set search_path = public as $$
declare
  c client; t session_type; local_start timestamp; end_at timestamptz; wk_start date;
begin
  select * into c from my_client();
  if c.id is null then return 'not_a_client'; end if;
  perform lock_coach_diary(c.coach_id);
  select * into t from session_type where id = type_id and coach_id = c.coach_id and enabled;
  if t.id is null then return 'no_such_type'; end if;
  if exists (select 1 from session_type_tier x where x.session_type_id = t.id)
     and not exists (select 1 from session_type_tier x where x.session_type_id = t.id and x.tier_id = c.tier_id) then return 'not_on_plan'; end if;
  if start_at < now() + make_interval(hours => t.notice_hours) then return 'too_soon'; end if;
  local_start := start_at at time zone 'Europe/London';
  end_at := start_at + make_interval(mins => t.minutes);
  if not slot_start_ok(c.coach_id, local_start, t.minutes, null) then return 'not_a_slot'; end if;
  if exists (select 1 from busy_times(start_at, end_at) r where r && tstzrange(start_at, end_at)) then return 'taken'; end if;
  wk_start := local_start::date - (extract(isodow from local_start)::int - 1);
  if (select count(*) from booking b where b.client_id = c.id and b.session_type_id = t.id and b.status = 'booked'
        and (b.starts_at at time zone 'Europe/London')::date between wk_start and wk_start + 6) >= t.per_week then return 'week_full'; end if;
  insert into booking (id, coach_id, client_id, session_type_id, starts_at, ends_at) values (new_id, c.coach_id, c.id, t.id, start_at, end_at);
  return 'booked';
exception when exclusion_violation or deadlock_detected or serialization_failure then return 'taken';
end $$;

create or replace function move_booking(bid uuid, start_at timestamptz) returns text language plpgsql volatile
  security definer set search_path = public as $$
declare
  c client; b booking; t session_type; local_start timestamp; end_at timestamptz; wk_start date;
begin
  select * into c from my_client();
  if c.id is null then return 'not_a_client'; end if;
  perform lock_coach_diary(c.coach_id);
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
  if not slot_start_ok(c.coach_id, local_start, t.minutes, b.id) then return 'not_a_slot'; end if;
  if exists (select 1 from booking x where x.coach_id = c.coach_id and x.status = 'booked' and x.id <> b.id
               and tstzrange(x.starts_at, x.ends_at) && tstzrange(start_at, end_at))
     or exists (select 1 from coach_block_ranges(c.coach_id, start_at, end_at) r where r && tstzrange(start_at, end_at)) then return 'taken'; end if;
  wk_start := local_start::date - (extract(isodow from local_start)::int - 1);
  if (select count(*) from booking x where x.client_id = c.id and x.session_type_id = t.id and x.status = 'booked' and x.id <> b.id
        and (x.starts_at at time zone 'Europe/London')::date between wk_start and wk_start + 6) >= t.per_week then return 'week_full'; end if;
  update booking set starts_at = start_at, ends_at = end_at, moves = moves + 1 where id = b.id;
  return 'moved';
exception when exclusion_violation or deadlock_detected or serialization_failure then return 'taken';
end $$;
