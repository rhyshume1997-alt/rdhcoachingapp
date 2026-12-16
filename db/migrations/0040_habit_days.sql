-- Daily habits: Save, "Complete for the day", and going back up to 2 days.
--
-- 1. A client can write habit ticks only for today and the two days before it (London dates). Older
--    days are read-only, and so is any day after today. The server checks it and Postgres repeats it:
--    habit_log's one catch-all client policy is split by command so every write needs habit_editable(day).
--    Rhys's read access is unchanged.
-- 2. habit_day_done: one row when the client taps "Complete for the day". It is a note that they're
--    finished with that day, nothing more. Whether a habit or a day counts is still worked out from
--    habit_log ticks every time (consistency, roadmap, moving up, at risk), never from this row.
--    Reminders only read it, so a client who has finished today isn't nudged about it.

create or replace function habit_editable(d date) returns boolean language sql stable as $$
  select d between (now() at time zone 'Europe/London')::date - 2 and (now() at time zone 'Europe/London')::date
$$;

drop policy if exists habit_log_client on habit_log;
create policy habit_log_client_read on habit_log for select
  using (app_role() = 'client' and can_access_client(client_id));
create policy habit_log_client_insert on habit_log for insert
  with check (app_role() = 'client' and can_access_client(client_id) and habit_editable(day)
              and exists (select 1 from habit_plan_version v where v.id = plan_version_id and v.status <> 'draft' and on_tier(v.tier_id)));
create policy habit_log_client_update on habit_log for update
  using (app_role() = 'client' and can_access_client(client_id) and habit_editable(day))
  with check (app_role() = 'client' and can_access_client(client_id) and habit_editable(day)
              and exists (select 1 from habit_plan_version v where v.id = plan_version_id and v.status <> 'draft' and on_tier(v.tier_id)));
create policy habit_log_client_delete on habit_log for delete
  using (app_role() = 'client' and can_access_client(client_id) and habit_editable(day));

-- a tick can't be moved to another client or another day
create or replace function habit_log_guard() returns trigger language plpgsql as $$
begin
  if new.client_id is distinct from old.client_id or new.day is distinct from old.day or new.habit_key is distinct from old.habit_key then
    raise exception 'a habit tick can''t move between clients, days or habits';
  end if;
  return new;
end $$;
drop trigger if exists habit_log_guard on habit_log;
create trigger habit_log_guard before update on habit_log for each row execute function habit_log_guard();

create table habit_day_done (
  client_id     uuid not null references client(id),
  day           date not null,
  completed_at  timestamptz not null default now(),
  primary key (client_id, day)
);

alter table habit_day_done enable row level security;  alter table habit_day_done force row level security;
create policy hdd_client_read on habit_day_done for select using (app_role() = 'client' and can_access_client(client_id));
create policy hdd_client_insert on habit_day_done for insert
  with check (app_role() = 'client' and can_access_client(client_id) and habit_editable(day));
create policy hdd_client_update on habit_day_done for update
  using (app_role() = 'client' and can_access_client(client_id) and habit_editable(day))
  with check (app_role() = 'client' and can_access_client(client_id) and habit_editable(day));
create policy hdd_client_delete on habit_day_done for delete
  using (app_role() = 'client' and can_access_client(client_id) and habit_editable(day));
create policy hdd_coach_read on habit_day_done for select using (app_role() = 'coach' and can_access_client(client_id));

grant select, insert, update, delete on habit_day_done to app_rw;
grant execute on function habit_editable(date) to app_rw;
