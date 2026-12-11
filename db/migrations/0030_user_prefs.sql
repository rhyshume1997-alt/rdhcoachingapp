-- Each person's colour and light/dark choice, so it follows them from phone to laptop.
-- Not health data. One row per person, theirs alone: nobody else reads or writes it, Rhys included.
-- No row yet means they haven't been asked: the app shows the colour picker once (after joining,
-- or after Rhys's setup), and "Skip for now" saves the defaults so it isn't asked again.
create table if not exists user_pref (
  user_id     uuid primary key references app_user(id) on delete cascade,
  -- the hand-picked list in src/lib/accents.ts (a unit test checks the two match)
  accent      text not null default 'blue' check (accent in ('blue', 'teal', 'sea', 'slate', 'rose')),
  theme       text not null default 'system' check (theme in ('light', 'dark', 'system')),
  updated_at  timestamptz not null default now()
);
alter table user_pref enable row level security;
alter table user_pref force row level security;

drop policy if exists user_pref_own_read on user_pref;
create policy user_pref_own_read on user_pref for select using (user_id = app_user_id());
drop policy if exists user_pref_own_insert on user_pref;
create policy user_pref_own_insert on user_pref for insert with check (user_id = app_user_id());
drop policy if exists user_pref_own_update on user_pref;
create policy user_pref_own_update on user_pref for update using (user_id = app_user_id()) with check (user_id = app_user_id());

grant select, insert, update on user_pref to app_rw;
