-- The first-login walkthrough: a look round the app, one thing at a time, on someone's first couple
-- of logins (clients on Today, Rhys on his Today). One row per person, theirs alone: nobody else
-- reads or writes it, Rhys included. Not health data.
--
--   shows       how many logins it has started on by itself (never more than 2)
--   last_visit  the login it last started on: a hash of the sign-in plus the London date, so a
--               reload before they've finished doesn't count as another login
--   ended       'done' (they got to the end) or 'skipped'. Either way it doesn't start by itself again.
--
-- No row means it hasn't been shown yet. "Show me round again" never changes shows.
create table if not exists walkthrough (
  user_id     uuid primary key references app_user(id) on delete cascade,
  shows       int not null default 0 check (shows between 0 and 2),
  last_visit  text check (last_visit is null or last_visit ~ '^[0-9a-f]{16}:[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  ended       text check (ended in ('done', 'skipped')),
  ended_at    timestamptz,
  updated_at  timestamptz not null default now(),
  check ((ended is null) = (ended_at is null))
);
alter table walkthrough enable row level security;
alter table walkthrough force row level security;

drop policy if exists walkthrough_own_read on walkthrough;
create policy walkthrough_own_read on walkthrough for select using (user_id = app_user_id());
drop policy if exists walkthrough_own_insert on walkthrough;
create policy walkthrough_own_insert on walkthrough for insert with check (user_id = app_user_id());
drop policy if exists walkthrough_own_update on walkthrough;
create policy walkthrough_own_update on walkthrough for update using (user_id = app_user_id()) with check (user_id = app_user_id());

grant select, insert, update on walkthrough to app_rw;

-- Rhys can switch the client walkthrough off with the 'tour' onboarding step (it's on until he
-- does). A client can't read a switched-off step (os_client_read only shows enabled ones), so this
-- answers the one question for them: has their own coach switched it off? Nothing else of Rhys's.
create or replace function my_tour_off() returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from onboarding_step s, my_client() c
     where s.kind = 'tour' and not s.enabled and s.coach_id = c.coach_id)
$$;
revoke all on function my_tour_off() from public;
grant execute on function my_tour_off() to app_rw;
-- one 'tour' step per coach, like the Q&A
create unique index if not exists onboarding_one_tour on onboarding_step (coach_id) where kind = 'tour';
