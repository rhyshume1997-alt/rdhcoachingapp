-- Habits just for one client.
--
-- On top of their tier's published habits, Rhys can hide some for one client, change the wording
-- or target of some (never the id or kind, so old ticks still line up), and add extra ones. Rhys
-- reads and writes his own clients' rows; a client reads only their own (the server merges it into
-- one normal habit list, so nothing on screen says it's been changed for them).

create table client_habit_tweak (
  client_id   uuid primary key references client(id),
  hidden      text[] not null default '{}' check (cardinality(hidden) <= 12),
  extra       jsonb not null default '[]' check (jsonb_typeof(extra) = 'array' and jsonb_array_length(extra) <= 12 and length(extra::text) < 30000),
  edits       jsonb not null default '{}' check (jsonb_typeof(edits) = 'object' and length(edits::text) < 30000),  -- habit id -> changed fields
  updated_at  timestamptz not null default now()
);
alter table client_habit_tweak enable row level security;  alter table client_habit_tweak force row level security;
create policy cht_coach on client_habit_tweak using (app_role() = 'coach' and can_access_client(client_id))
  with check (app_role() = 'coach' and can_access_client(client_id));
create policy cht_client_read on client_habit_tweak for select using (app_role() = 'client' and can_access_client(client_id));
create trigger client_habit_tweak_keep_owner before update on client_habit_tweak for each row execute function keep_owner();
