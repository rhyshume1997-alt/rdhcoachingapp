-- Slots snap back to the hour: a start is allowed on the opening grid, or exactly where another booking
-- that day ends (the one slot offered straight after it). Replaces the wider rule from 0045.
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
              and (x.ends_at at time zone 'Europe/London') = local_start))
  )
$$;
