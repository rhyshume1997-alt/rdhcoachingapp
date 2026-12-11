-- Past clients ("win back") and the pattern spotter on Rhys's Today. Both lists are worked out
-- fresh from logs each time; only what Rhys does with them is kept here. Coach only: neither table
-- has a client policy, so a client can't see that they were ever on either list.

-- 1. When a client was paused, for "paused for 30+ days". Set by Postgres when the status changes.
alter table client add column if not exists paused_at timestamptz;
create or replace function client_paused_at() returns trigger language plpgsql as $$
begin
  if new.status = 'paused' then
    new.paused_at := case when tg_op = 'UPDATE' and old.status = 'paused' then coalesce(old.paused_at, now()) else now() end;
  else
    new.paused_at := null;
  end if;
  return new;
end $$;
drop trigger if exists client_paused_at on client;
create trigger client_paused_at before insert or update of status on client for each row execute function client_paused_at();
-- clients already paused: the last time Rhys changed their status, or when they were added
update client cl set paused_at = coalesce(
  (select max(a.at) from audit_log a where a.client_id = cl.id and a.action = 'client.update' and a.target like '%status%'), cl.created_at)
 where cl.status = 'paused' and cl.paused_at is null;

-- 2. Rhys's notes on a past client: when he last got in touch (and a few words), and "Not now".
create table if not exists winback_note (
  client_id     uuid primary key references client(id) on delete cascade,
  coach_id      uuid not null references coach(user_id),
  contacted_on  date,
  note          text check (length(note) <= 140),
  hidden_until  date,
  updated_at    timestamptz not null default now()
);
alter table winback_note enable row level security;
alter table winback_note force row level security;
drop policy if exists wb_coach on winback_note;
create policy wb_coach on winback_note
  using (app_role() = 'coach' and coach_id = app_user_id() and can_access_client(client_id))
  with check (app_role() = 'coach' and coach_id = app_user_id() and can_access_client(client_id));
grant select, insert, update, delete on winback_note to app_rw;

-- 3. "Got it" on a pattern: hides that one pattern for that client for 21 days.
create table if not exists pattern_dismissal (
  client_id    uuid not null references client(id) on delete cascade,
  coach_id     uuid not null references coach(user_id),
  pattern_key  text not null check (length(pattern_key) between 1 and 60),
  until        date not null,
  created_at   timestamptz not null default now(),
  primary key (client_id, pattern_key),
  check (until <= (created_at at time zone 'Europe/London')::date + 31)
);
alter table pattern_dismissal enable row level security;
alter table pattern_dismissal force row level security;
drop policy if exists pd_coach on pattern_dismissal;
create policy pd_coach on pattern_dismissal
  using (app_role() = 'coach' and coach_id = app_user_id() and can_access_client(client_id))
  with check (app_role() = 'coach' and coach_id = app_user_id() and can_access_client(client_id));
grant select, insert, update, delete on pattern_dismissal to app_rw;
