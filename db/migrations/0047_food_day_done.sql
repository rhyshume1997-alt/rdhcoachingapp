-- "Complete the day" for food: the client says they've finished logging a day.
-- One row per client per day. The client reads, adds and removes their own; Rhys can read his clients'
-- (so he can tell a finished day from one that was forgotten). Only today (London) can be completed or
-- reopened, and a day with nothing logged can't be completed, so a missed day never looks finished.
create table if not exists food_day_done (
  client_id    uuid not null references client(id),
  day          date not null,
  completed_at timestamptz not null default now(),
  primary key (client_id, day)
);
alter table food_day_done enable row level security;  alter table food_day_done force row level security;
drop policy if exists fdd_client on food_day_done;
create policy fdd_client on food_day_done using (app_role() = 'client' and can_access_client(client_id))
  with check (app_role() = 'client' and can_access_client(client_id));
drop policy if exists fdd_coach_read on food_day_done;
create policy fdd_coach_read on food_day_done for select using (app_role() = 'coach' and can_access_client(client_id));
revoke update on food_day_done from app_rw;

create or replace function food_day_done_guard() returns trigger language plpgsql as $$
begin
  if new.day <> (now() at time zone 'Europe/London')::date then
    raise exception 'only today can be completed' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from nutrition_entry where client_id = new.client_id and day = new.day)
     and not exists (select 1 from nutrition_log where client_id = new.client_id and day = new.day) then
    raise exception 'nothing logged' using errcode = 'check_violation';
  end if;
  return new;
end $$;
drop trigger if exists food_day_done_guard on food_day_done;
create trigger food_day_done_guard before insert on food_day_done for each row execute function food_day_done_guard();
