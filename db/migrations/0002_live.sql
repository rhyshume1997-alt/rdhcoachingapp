-- RDH Coaching · 0002 live
-- Applied after db/schema.sql (0001). Turns the Phase 0 draft into something real clients can use:
--   * the app_rw role every request runs as (RLS applies to it; the login role only uses its own
--     bypass for sign-in, which never touches health data)
--   * RLS on every table that didn't have it yet
--   * sign-in tables (password, authenticator, sessions, sign-in codes), readable only by the login role
--   * small additions the live app needs (client email before they join, a stable key per logged set)

-- ───────────────────────── roles ─────────────────────────
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'app_rw') then create role app_rw nologin; end if;
end $$;
grant app_rw to current_user;
grant usage on schema public to app_rw;
grant select, insert, update, delete on all tables in schema public to app_rw;
alter default privileges in schema public grant select, insert, update, delete on tables to app_rw;

-- ───────────────────────── additions ─────────────────────────
alter table client add column if not exists email citext;            -- known before they accept the invite
alter table client add column if not exists last_seen_at timestamptz;
alter table exercise add column if not exists slug text;
alter table exercise add column if not exists bodyweight_fraction numeric(3,2) check (bodyweight_fraction is null or bodyweight_fraction between 0 and 1);
alter table exercise add column if not exists count_both_sides boolean not null default true;              -- starter library id (ex_back_squat), stable across installs
create unique index if not exists exercise_coach_slug on exercise (coach_id, slug) where slug is not null;
alter table logged_set add column if not exists device_key text;      -- the phone's own id for the set ("<exercise>#<n>")
alter table workout_template add column if not exists subtitle text;
alter table workout_exercise add column if not exists coach_note text;
alter table checkin add column if not exists status text not null default 'submitted' check (status in ('draft', 'submitted'));
alter table programme add column if not exists active boolean not null default true;
-- What Rhys lets a client change when short on time, per programme.
alter table programme add column if not exists time_fit jsonb not null default '{"allowed":["superset","shorter_rest","rest_pause","cluster","fewer_sets"],"minMinutes":25}';

-- ───────────────────────── sign-in (login role only) ─────────────────────────
create table if not exists auth_password (
  user_id     uuid primary key references app_user(id) on delete cascade,
  hash        text not null,                     -- scrypt$N$r$p$salt$key
  updated_at  timestamptz not null default now()
);
create table if not exists auth_totp (
  user_id      uuid primary key references app_user(id) on delete cascade,
  secret       bytea not null check (length(secret) = 20),
  confirmed_at timestamptz,
  last_step    bigint not null default 0          -- a code works once
);
create table if not exists auth_session (
  token_hash   bytea primary key check (length(token_hash) = 32),
  user_id      uuid not null references app_user(id) on delete cascade,
  role         user_role not null,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null,
  last_seen_at timestamptz not null default now(),
  user_agent   text,
  revoked_at   timestamptz
);
create index if not exists auth_session_user on auth_session (user_id);
-- One-time sign-in codes: from Rhys for a client (24 hours), or from a signed-in phone to add the
-- installed app (10 minutes). Only the SHA-256 is kept. A code works once and allows 5 wrong guesses.
create table if not exists sign_in_code (
  code_hash    bytea primary key check (length(code_hash) = 32),
  user_id      uuid not null references app_user(id) on delete cascade,
  made_by      text not null check (made_by in ('coach', 'device')),
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null,
  used_at      timestamptz,
  check (expires_at <= created_at + interval '24 hours')
);
create table if not exists auth_attempt (            -- failed sign-ins, for rate limiting across restarts
  id         bigserial primary key,
  bucket     text not null,                        -- 'ip:<hash>' or 'email:<hash>'
  at         timestamptz not null default now()
);
create index if not exists auth_attempt_bucket on auth_attempt (bucket, at desc);

revoke all on auth_password, auth_totp, auth_session, sign_in_code, auth_attempt, schema_migration from app_rw;
alter table auth_password enable row level security;  alter table auth_password force row level security;
alter table auth_totp enable row level security;      alter table auth_totp force row level security;
alter table auth_session enable row level security;   alter table auth_session force row level security;
alter table sign_in_code enable row level security;   alter table sign_in_code force row level security;
alter table auth_attempt enable row level security;   alter table auth_attempt force row level security;
-- no policies: only the login role (which bypasses RLS) reads or writes these

-- ───────────────────────── identity ─────────────────────────
alter table app_user enable row level security;  alter table app_user force row level security;
create policy au_self on app_user for select using (id = app_user_id());
create policy au_coach_reads_clients on app_user for select
  using (app_role() = 'coach' and exists (select 1 from client c where c.user_id = app_user.id and c.coach_id = app_user_id()));

alter table coach enable row level security;  alter table coach force row level security;
create policy coach_self on coach using (user_id = app_user_id() and app_role() = 'coach') with check (user_id = app_user_id() and app_role() = 'coach');
create policy coach_my_client_reads on coach for select using (user_id = (select c.coach_id from my_client() c));

alter table client enable row level security;  alter table client force row level security;
create policy client_coach on client using (app_role() = 'coach' and coach_id = app_user_id())
  with check (app_role() = 'coach' and coach_id = app_user_id());
create policy client_self_read on client for select using (app_role() = 'client' and user_id = app_user_id());

-- ───────────────────────── exercise library ─────────────────────────
alter table exercise enable row level security;  alter table exercise force row level security;
create policy ex_read on exercise for select using (
  coach_id is null
  or (app_role() = 'coach' and coach_id = app_user_id())
  or (app_role() = 'client' and coach_id = (select c.coach_id from my_client() c)));
create policy ex_coach_write on exercise for insert with check (app_role() = 'coach' and coach_id = app_user_id());
create policy ex_coach_update on exercise for update using (app_role() = 'coach' and coach_id = app_user_id())
  with check (app_role() = 'coach' and coach_id = app_user_id());
alter table exercise_swap enable row level security;  alter table exercise_swap force row level security;
create policy exs_coach on exercise_swap using (is_my_coach_row(coach_id)) with check (is_my_coach_row(coach_id));
create policy exs_client_read on exercise_swap for select using (coach_id = (select c.coach_id from my_client() c));
alter table exercise_swap_setting enable row level security;  alter table exercise_swap_setting force row level security;
create policy exss_coach on exercise_swap_setting using (is_my_coach_row(coach_id)) with check (is_my_coach_row(coach_id));
create policy exss_client_read on exercise_swap_setting for select using (coach_id = (select c.coach_id from my_client() c));

-- ───────────────────────── prescribed data: Rhys writes, the client reads what's live ─────────────────────────
create or replace function programme_version_live(vid uuid) returns boolean language sql stable
  security definer set search_path = public as $$
  select exists (select 1 from programme_version v where v.id = vid and v.status in ('published', 'superseded'))
$$;
create or replace function template_live(tid uuid) returns boolean language sql stable
  security definer set search_path = public as $$
  select exists (select 1 from workout_template t where t.id = tid and programme_version_live(t.programme_version_id))
$$;
create or replace function workout_exercise_live(wid uuid) returns boolean language sql stable
  security definer set search_path = public as $$
  select exists (select 1 from workout_exercise w where w.id = wid and template_live(w.workout_template_id))
$$;
create or replace function nutrition_version_live(vid uuid) returns boolean language sql stable
  security definer set search_path = public as $$
  select exists (select 1 from nutrition_target_version v where v.id = vid and v.status in ('published', 'superseded'))
$$;

alter table programme enable row level security;  alter table programme force row level security;
create policy prog_coach on programme using (app_role() = 'coach' and can_access_client(client_id))
  with check (app_role() = 'coach' and can_access_client(client_id));
create policy prog_client_read on programme for select using (app_role() = 'client' and can_access_client(client_id));

alter table programme_version enable row level security;  alter table programme_version force row level security;
create policy pv_coach on programme_version using (app_role() = 'coach' and can_access_client(client_id))
  with check (app_role() = 'coach' and can_access_client(client_id)
              and exists (select 1 from programme p where p.id = programme_id and p.client_id = programme_version.client_id));
create policy pv_client_read on programme_version for select
  using (app_role() = 'client' and can_access_client(client_id) and status in ('published', 'superseded'));

alter table workout_template enable row level security;  alter table workout_template force row level security;
create policy wt_coach on workout_template using (app_role() = 'coach' and can_access_client(client_id))
  with check (app_role() = 'coach' and can_access_client(client_id)
              and exists (select 1 from programme_version v where v.id = programme_version_id and v.client_id = workout_template.client_id));
create policy wt_client_read on workout_template for select
  using (app_role() = 'client' and can_access_client(client_id) and programme_version_live(programme_version_id));

alter table workout_exercise enable row level security;  alter table workout_exercise force row level security;
create policy we_coach on workout_exercise using (app_role() = 'coach' and can_access_client(client_id))
  with check (app_role() = 'coach' and can_access_client(client_id)
              and exists (select 1 from workout_template t where t.id = workout_template_id and t.client_id = workout_exercise.client_id));
create policy we_client_read on workout_exercise for select
  using (app_role() = 'client' and can_access_client(client_id) and template_live(workout_template_id));

alter table set_prescription enable row level security;  alter table set_prescription force row level security;
create policy sp_coach on set_prescription using (app_role() = 'coach' and can_access_client(client_id))
  with check (app_role() = 'coach' and can_access_client(client_id)
              and exists (select 1 from workout_exercise w where w.id = workout_exercise_id and w.client_id = set_prescription.client_id));
create policy sp_client_read on set_prescription for select
  using (app_role() = 'client' and can_access_client(client_id) and workout_exercise_live(workout_exercise_id));

alter table scheduled_day enable row level security;  alter table scheduled_day force row level security;
create policy sd_coach on scheduled_day using (app_role() = 'coach' and can_access_client(client_id))
  with check (app_role() = 'coach' and can_access_client(client_id));
create policy sd_client_read on scheduled_day for select using (app_role() = 'client' and can_access_client(client_id));

alter table nutrition_target_version enable row level security;  alter table nutrition_target_version force row level security;
create policy ntv_coach on nutrition_target_version using (app_role() = 'coach' and can_access_client(client_id))
  with check (app_role() = 'coach' and can_access_client(client_id));
create policy ntv_client_read on nutrition_target_version for select
  using (app_role() = 'client' and can_access_client(client_id) and status in ('published', 'superseded'));
alter table nutrition_day_target enable row level security;  alter table nutrition_day_target force row level security;
create policy ndt_coach on nutrition_day_target using (app_role() = 'coach' and can_access_client(client_id))
  with check (app_role() = 'coach' and can_access_client(client_id)
              and exists (select 1 from nutrition_target_version v where v.id = version_id and v.client_id = nutrition_day_target.client_id));
create policy ndt_client_read on nutrition_day_target for select
  using (app_role() = 'client' and can_access_client(client_id) and nutrition_version_live(version_id));
create unique index if not exists nutrition_one_live on nutrition_target_version (client_id) where status = 'published';
create unique index if not exists programme_one_active on programme (client_id) where active;

-- ───────────────────────── observed data: the client writes their own, Rhys reads ─────────────────────────
-- Client-owned tables: the client reads and writes their own rows; Rhys reads them (and can't edit what a client logged).
do $$
declare t text;
begin
  foreach t in array array['workout_session', 'logged_set', 'processed_op', 'personal_record', 'nutrition_log',
                           'body_metric', 'habit_log', 'client_exercise_note', 'consent', 'achievement'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy %I on %I using (app_role() = ''client'' and can_access_client(client_id)) with check (app_role() = ''client'' and can_access_client(client_id))', t || '_client', t);
    execute format('create policy %I on %I for select using (app_role() = ''coach'' and can_access_client(client_id))', t || '_coach_read', t);
  end loop;
end $$;
-- a habit tick must point at a published plan for the client's own tier
drop policy habit_log_client on habit_log;
create policy habit_log_client on habit_log using (app_role() = 'client' and can_access_client(client_id))
  with check (app_role() = 'client' and can_access_client(client_id)
              and exists (select 1 from habit_plan_version v where v.id = plan_version_id and v.status <> 'draft' and on_tier(v.tier_id)));
-- logged sets belong to a session of the same client
drop policy logged_set_client on logged_set;
create policy logged_set_client on logged_set using (app_role() = 'client' and can_access_client(client_id))
  with check (app_role() = 'client' and can_access_client(client_id)
              and exists (select 1 from workout_session s where s.id = session_id and s.client_id = logged_set.client_id));

-- Check-ins: the client fills in and sends their own; once sent it's fixed. Rhys only writes the reply.
alter table checkin enable row level security;  alter table checkin force row level security;
create policy ci_client on checkin using (app_role() = 'client' and can_access_client(client_id))
  with check (app_role() = 'client' and can_access_client(client_id)
              and exists (select 1 from checkin_template_version v where v.id = template_version_id and v.status <> 'draft' and on_tier(v.tier_id)));
create policy ci_coach_read on checkin for select using (app_role() = 'coach' and can_access_client(client_id));
create policy ci_coach_reply on checkin for update using (app_role() = 'coach' and can_access_client(client_id))
  with check (app_role() = 'coach' and can_access_client(client_id));
create or replace function checkin_guard() returns trigger language plpgsql as $$
begin
  if app_role() = 'client' then
    if tg_op = 'UPDATE' and old.status = 'submitted' then raise exception 'check-in already sent'; end if;
    new.coach_reply := case when tg_op = 'UPDATE' then old.coach_reply else null end;
    new.reviewed_at := case when tg_op = 'UPDATE' then old.reviewed_at else null end;
  elsif app_role() = 'coach' then
    if new.answers is distinct from old.answers or new.status is distinct from old.status or new.submitted_at is distinct from old.submitted_at
       or new.client_id is distinct from old.client_id or new.template_version_id is distinct from old.template_version_id or new.due_on is distinct from old.due_on then
      raise exception 'Rhys can only reply to a check-in';
    end if;
  end if;
  return new;
end $$;
create trigger checkin_guard before insert or update on checkin for each row execute function checkin_guard();

-- Media: photos belong to the client who took them. Rhys can see them; nobody else can.
alter table media enable row level security;  alter table media force row level security;
create policy media_client on media using (app_role() = 'client' and owner_client_id is not null and can_access_client(owner_client_id))
  with check (app_role() = 'client' and owner_client_id is not null and can_access_client(owner_client_id));
create policy media_coach_read on media for select using (app_role() = 'coach' and owner_client_id is not null and can_access_client(owner_client_id));

-- Messages: both sides write in the client's thread, as themselves.
alter table message enable row level security;  alter table message force row level security;
create policy msg_rw on message using (can_access_client(client_id)) with check (can_access_client(client_id) and author_id = app_user_id());

-- Audit: anyone signed in appends; Rhys reads their own clients'. Nobody edits it.
alter table audit_log enable row level security;  alter table audit_log force row level security;
create policy audit_insert on audit_log for insert with check (app_user_id() is not null);
create policy audit_coach_read on audit_log for select using (app_role() = 'coach' and client_id is not null and can_access_client(client_id));
revoke update, delete on audit_log from app_rw;

alter table automation_rule enable row level security;  alter table automation_rule force row level security;
create policy ar_coach on automation_rule using (is_my_coach_row(coach_id)) with check (is_my_coach_row(coach_id));
alter table automation_run enable row level security;  alter table automation_run force row level security;
create policy arun_coach on automation_run for select using (app_role() = 'coach' and can_access_client(client_id));

-- Nothing on app_rw may change who a row belongs to after the fact.
create or replace function keep_owner() returns trigger language plpgsql as $$
begin
  if new.client_id is distinct from old.client_id then raise exception 'rows can''t move between clients'; end if;
  return new;
end $$;
do $$
declare t text;
begin
  foreach t in array array['workout_session', 'logged_set', 'checkin', 'habit_log', 'nutrition_log', 'body_metric',
                           'client_exercise_note', 'programme', 'programme_version', 'workout_template', 'workout_exercise',
                           'set_prescription', 'nutrition_target_version', 'nutrition_day_target', 'message'] loop
    execute format('create trigger %I before update on %I for each row execute function keep_owner()', t || '_keep_owner', t);
  end loop;
end $$;

-- sequences (audit_log ids) for app_rw; never the sign-in ones
grant usage, select on all sequences in schema public to app_rw;
revoke all on sequence auth_attempt_id_seq from app_rw;
