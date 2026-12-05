-- RDH Coaching · draft schema (Phase 0, NOT APPLIED ANYWHERE)
-- Postgres 17. Read with docs/04-database.md.
-- Conventions:
--   * uuid v7-style ids from the app (time ordered), timestamptz everywhere, Europe/London only at display.
--   * Prescribed data (programmes, targets) is versioned and immutable once published.
--   * Observed data (logs, check-ins) snapshots the prescription it answered.
--   * Soft delete only where retention rules need it (deleted_at); hard delete by retention job.
--   * Every client-owned table carries client_id for RLS and indexing.

create extension if not exists citext;

-- ───────────────────────── identity & access ─────────────────────────
create type user_role as enum ('coach', 'client', 'admin');

create table app_user (
  id              uuid primary key,
  email           citext not null unique,
  email_verified  boolean not null default false,
  name            text not null,
  role            user_role not null,
  mfa_enabled     boolean not null default false,   -- enforced true for coach/admin at sign-in
  created_at      timestamptz not null default now(),
  disabled_at     timestamptz
);
-- Better Auth owns: session, account (credentials/oauth), verification, two_factor, passkey.
-- Their tables reference app_user(id) and are never readable by client roles.

create table coach (
  user_id         uuid primary key references app_user(id),
  business_name   text not null default 'RDH Coaching',
  timezone        text not null default 'Europe/London'
);

create type client_status as enum ('invited', 'onboarding', 'active', 'paused', 'archived');

create table client (
  id              uuid primary key,
  user_id         uuid unique references app_user(id),          -- null until invite accepted
  coach_id        uuid not null references coach(user_id),
  status          client_status not null default 'invited',
  preferred_name  text not null,
  date_of_birth   date,                                        -- special-category adjacent, optional
  units           text not null default 'metric' check (units in ('metric', 'imperial')),
  started_on      date,
  archived_at     timestamptz,
  retention_until date,                                         -- set on archive (see retention policy)
  created_at      timestamptz not null default now()
);
create index on client (coach_id, status);

-- explicit, auditable consent for special-category (health) data processing
create table consent (
  id              uuid primary key,
  client_id       uuid not null references client(id),
  kind            text not null,       -- 'health_data', 'progress_photos', 'marketing', 'testimonial_use'
  version         text not null,       -- version of the wording shown
  granted         boolean not null,
  recorded_at     timestamptz not null default now(),
  ip_hash         text
);
create index on consent (client_id, kind, recorded_at desc);

-- ───────────────────────── exercise library ─────────────────────────
create type loading_convention as enum
  ('bilateral_total', 'per_hand_pair', 'unilateral_per_side', 'bodyweight', 'assisted', 'plate_loaded_per_side');

create table exercise (
  id              uuid primary key,
  coach_id        uuid references coach(user_id),   -- null = shared base library
  name            text not null,
  aliases         text[] not null default '{}',
  equipment       text,
  primary_muscles text[] not null default '{}',
  loading         loading_convention not null,
  default_increment_kg numeric(5,2) not null default 2.5,
  cues            text[] not null default '{}',     -- short how-to lines shown under the exercise
  movement_pattern text check (movement_pattern in ('push', 'pull', 'legs', 'hinge', 'delts', 'arms', 'core')),
  is_compound     boolean not null default false,   -- longer rest floor when shortening rest
  demo_media_id   uuid,                              -- references media(id); own footage only
  demo_url        text check (demo_url is null or demo_url like 'https://%'),  -- or a link: own YouTube/Vimeo upload or an rdhcoaching.com guide
  demo_label      text,
  source          text not null,                     -- 'rdh', 'free-exercise-db (Unlicense)', 'wger (CC-BY-SA, <author>)'
  source_ref      text,
  archived_at     timestamptz,
  unique (coach_id, name)
);
create table exercise_swap (                         -- coach-approved alternatives
  exercise_id     uuid references exercise(id),
  alternative_id  uuid references exercise(id),
  reason          text,
  primary key (exercise_id, alternative_id)
);

-- ───────────────────────── programmes (prescribed, versioned) ─────────────────────────
create table programme (
  id              uuid primary key,
  client_id       uuid not null references client(id),
  name            text not null,                     -- 'Phase 2 · Strength base'
  phase_goal      text,
  created_at      timestamptz not null default now()
);

create type version_status as enum ('draft', 'scheduled', 'published', 'superseded');

create table programme_version (
  id              uuid primary key,
  programme_id    uuid not null references programme(id),
  client_id       uuid not null references client(id),
  version         int not null,
  status          version_status not null default 'draft',
  effective_from  date,                              -- publish on this date (cron)
  change_note     text,                              -- shown to client: "Swapped flat press for incline"
  created_by      uuid not null references app_user(id),
  published_at    timestamptz,
  unique (programme_id, version)
);
-- one published version per programme at a time
create unique index one_live_version on programme_version (programme_id) where status = 'published';

create table workout_template (                       -- a day within a version
  id              uuid primary key,
  programme_version_id uuid not null references programme_version(id),
  client_id       uuid not null references client(id),
  position        int not null,
  title           text not null,                     -- 'Upper 3 · Press focus'
  est_minutes     int,
  weekday_hint    int                                -- 1..7, optional
);

create table workout_exercise (
  id              uuid primary key,
  workout_template_id uuid not null references workout_template(id),
  client_id       uuid not null references client(id),
  position        int not null,
  exercise_id     uuid not null references exercise(id),
  superset_group  text,                              -- 'A' for A1/A2
  notes           text,
  -- intensity techniques Rhys allows when a client is short on time
  allowed_techniques text[] not null default '{}' check (allowed_techniques <@ array['rest_pause', 'cluster'])
);

create type set_type as enum ('warmup', 'working', 'top', 'backoff', 'drop', 'amrap', 'myorep', 'restpause', 'cluster');

create table set_prescription (
  id              uuid primary key,
  workout_exercise_id uuid not null references workout_exercise(id),
  client_id       uuid not null references client(id),
  position        int not null,
  type            set_type not null,
  reps_min        int,
  reps_max        int,
  rir             numeric(3,1),
  rpe             numeric(3,1),
  load_drop_from_top numeric(4,3),                   -- 0.100 = 10% under the top set
  rest_seconds    int,
  -- {"kind":"restpause","miniSets":2,"pauseSeconds":15} or {"kind":"cluster","clusters":4,"repsPerCluster":4,"intraRestSeconds":20}
  technique       jsonb,
  check (reps_min is null or reps_max is null or reps_min <= reps_max)
);

-- ───────────────────────── schedule & logs (observed) ─────────────────────────
create table scheduled_day (                         -- the plan calendar; rest days are explicit
  client_id       uuid not null references client(id),
  day             date not null,
  kind            text not null check (kind in ('training', 'rest', 'deload', 'off')),
  workout_template_id uuid references workout_template(id),
  primary key (client_id, day)
);

create type session_status as enum ('active', 'finished', 'abandoned');

create table workout_session (
  id              uuid primary key,                  -- generated on device
  client_id       uuid not null references client(id),
  workout_template_id uuid references workout_template(id),
  programme_version_id uuid references programme_version(id),
  title_snapshot  text not null,
  status          session_status not null,
  started_at      timestamptz not null,
  finished_at     timestamptz,
  client_notes    text,
  -- time-fit version the client chose before starting (null = full session as written).
  -- {minutes, methods[], changes[{method, exerciseIds, text, savedSec}], estimateSec, exercises[...]}
  -- Kept whole so Rhys sees exactly which version was trained, even after the programme changes.
  adapted_plan    jsonb,
  adapted_minutes int generated always as ((adapted_plan->>'minutes')::int) stored,
  device_rev      int not null default 1,
  created_at      timestamptz not null default now()
);
create index on workout_session (client_id, started_at desc);

create table logged_set (
  id              uuid primary key,                  -- generated on device
  session_id      uuid not null references workout_session(id),
  client_id       uuid not null references client(id),
  exercise_id     uuid not null references exercise(id),
  set_prescription_id uuid references set_prescription(id),
  prescription_snapshot jsonb,                       -- what was asked, frozen at log time
  position        int not null,
  type            set_type not null,
  load_kg         numeric(6,2),
  reps            int,
  rir             numeric(3,1),
  rpe             numeric(3,1),
  completed_at    timestamptz,                       -- null = shown but not done
  substituted_from uuid references exercise(id),
  updated_at      timestamptz not null default now()
);
create index on logged_set (client_id, exercise_id, completed_at desc);

-- idempotency for the offline outbox: an op id is processed once, ever
create table processed_op (
  op_id           uuid primary key,
  client_id       uuid not null references client(id),
  kind            text not null,
  processed_at    timestamptz not null default now(),
  result          jsonb
);

-- derived, rebuildable: personal records (never edited by hand)
create table personal_record (
  id              uuid primary key,
  client_id       uuid not null references client(id),
  exercise_id     uuid not null references exercise(id),
  kind            text not null check (kind in ('heaviest', 'e1rm', 'reps_at_load')),
  value           numeric(7,2) not null,
  load_kg         numeric(6,2),
  reps            int,
  logged_set_id   uuid not null references logged_set(id),
  achieved_at     timestamptz not null
);
create index on personal_record (client_id, exercise_id, kind, achieved_at desc);

-- ───────────────────────── nutrition ─────────────────────────
create table nutrition_target_version (
  id              uuid primary key,
  client_id       uuid not null references client(id),
  version         int not null,
  status          version_status not null default 'draft',
  effective_from  date not null,
  change_note     text,
  created_by      uuid not null references app_user(id),
  unique (client_id, version)
);
create table nutrition_day_target (                  -- per day type within a version
  version_id      uuid references nutrition_target_version(id),
  client_id       uuid not null references client(id),
  day_type        text not null check (day_type in ('training', 'rest', 'refeed', 'custom')),
  days_per_week   int not null check (days_per_week between 0 and 7),
  protein_g       int not null check (protein_g % 5 = 0),
  carbs_g         int not null check (carbs_g % 5 = 0),
  fat_g           int not null check (fat_g % 5 = 0),
  fibre_g         int,
  primary key (version_id, day_type)
);
-- kcal is always derived (4/4/9), never stored, so it cannot drift from macros

create table nutrition_log (                          -- client-reported daily totals
  client_id       uuid not null references client(id),
  day             date not null,
  protein_g       int, carbs_g int, fat_g int, fibre_g int,
  source          text not null default 'manual',    -- 'manual', 'import:<app>'
  updated_at      timestamptz not null default now(),
  primary key (client_id, day)
);

create table food (                                   -- composition data, sourced only
  id              uuid primary key,
  name            text not null,
  per_100g_kcal   numeric(6,1), protein_g numeric(5,2), carbs_g numeric(5,2), fat_g numeric(5,2), fibre_g numeric(5,2),
  source          text not null,                     -- 'CoFID 2021 (OGL v3)', 'USDA FDC (CC0) #id', 'label'
  source_ref      text not null
);
create table meal_plan_version (
  id uuid primary key, client_id uuid not null references client(id), version int not null,
  status version_status not null default 'draft', effective_from date, unique (client_id, version)
);
create table meal (
  id uuid primary key, meal_plan_version_id uuid not null references meal_plan_version(id),
  client_id uuid not null references client(id), position int not null, title text not null, method text
);
create table meal_item (
  meal_id uuid references meal(id), food_id uuid references food(id), grams numeric(6,1) not null,
  primary key (meal_id, food_id)
);

-- ───────────────────────── body metrics, habits, check-ins ─────────────────────────
create table body_metric (
  client_id       uuid not null references client(id),
  day             date not null,
  weight_kg       numeric(5,2),
  waist_cm        numeric(5,1),
  steps           int,
  sleep_hours     numeric(3,1),
  primary key (client_id, day)
);

create table habit (
  id uuid primary key, client_id uuid not null references client(id), title text not null,
  cadence text not null default 'daily', target int, active_from date not null, active_to date
);
create table habit_log (
  habit_id uuid references habit(id), client_id uuid not null references client(id), day date not null,
  done boolean not null, primary key (habit_id, day)
);

-- a client's own note on an exercise (seat height, grip, how it felt); shown every time, visible to the coach
create table client_exercise_note (
  client_id       uuid not null references client(id),
  exercise_id     uuid not null references exercise(id),
  body            text not null check (length(body) between 1 and 500),
  updated_at      timestamptz not null default now(),
  primary key (client_id, exercise_id)
);

create table checkin_form_version (
  id uuid primary key, coach_id uuid not null references coach(user_id), name text not null,
  version int not null, questions jsonb not null, unique (coach_id, name, version)
);
create table checkin (
  id              uuid primary key,
  client_id       uuid not null references client(id),
  form_version_id uuid not null references checkin_form_version(id),
  due_on          date not null,
  submitted_at    timestamptz,
  answers         jsonb,                            -- keyed by question id from the form version
  reviewed_at     timestamptz,
  coach_reply     text,
  unique (client_id, due_on)
);

create table media (
  id              uuid primary key,
  owner_client_id uuid references client(id),       -- null for coach library media
  kind            text not null check (kind in ('progress_photo', 'checkin_image', 'checkin_video', 'exercise_demo', 'message_attachment')),
  object_key      text not null unique,              -- R2 key, random, no PII in it
  content_type    text not null,
  bytes           int not null,
  pose            text,                              -- 'front', 'side', 'back'
  caption         text check (caption is null or length(caption) <= 140),
  width           int,
  height          int,                               -- images are re-encoded on the device: no EXIF/GPS, long edge <= 1600
  taken_on        date,
  checkin_id      uuid references checkin(id),
  created_at      timestamptz not null default now(),
  deleted_at      timestamptz
);

-- ───────────────────────── roadmap, messaging, automation ─────────────────────────
create table roadmap_phase (
  id uuid primary key, client_id uuid not null references client(id), position int not null,
  title text not null, goal text, starts_on date, ends_on date, status text not null default 'planned'
);

create table message (
  id              uuid primary key,
  client_id       uuid not null references client(id),   -- thread = client
  author_id       uuid not null references app_user(id),
  body            text not null,
  media_id        uuid references media(id),
  created_at      timestamptz not null default now(),
  read_at         timestamptz,
  ai_drafted      boolean not null default false            -- true only if a coach sent an approved AI draft
);
create index on message (client_id, created_at desc);

create table automation_rule (
  id uuid primary key, coach_id uuid not null references coach(user_id), name text not null,
  trigger text not null, conditions jsonb not null, action text not null, params jsonb not null,
  enabled boolean not null default true
);
create table automation_run (
  rule_id uuid references automation_rule(id), client_id uuid references client(id),
  run_key text not null, ran_at timestamptz not null default now(), outcome text,
  primary key (rule_id, run_key)                       -- idempotent per rule per period
);

create table achievement (
  id uuid primary key, client_id uuid not null references client(id), kind text not null,
  key text not null, earned_at timestamptz not null, detail jsonb, seen_at timestamptz,
  unique (client_id, kind, key)
);

-- ───────────────────────── audit ─────────────────────────
create table audit_log (
  id              bigint generated always as identity primary key,
  actor_id        uuid references app_user(id),
  client_id       uuid,
  action          text not null,        -- 'view:photos', 'export:client', 'publish:programme_version', 'delete:client'
  target          text,
  at              timestamptz not null default now(),
  ip_hash         text
);
create index on audit_log (client_id, at desc);

-- ───────────────────────── row level security (defence in depth) ─────────────────────────
-- The app connects as role app_rw and sets per transaction:
--   select set_config('app.user_id', '<uuid>', true), set_config('app.role', 'client'|'coach', true);
create or replace function app_user_id() returns uuid language sql stable as
  $$ select nullif(current_setting('app.user_id', true), '')::uuid $$;
create or replace function app_role() returns text language sql stable as
  $$ select current_setting('app.role', true) $$;
create or replace function can_access_client(cid uuid) returns boolean language sql stable
  security definer set search_path = public as $$
  select exists (
    select 1 from client c
    where c.id = cid
      and ( (app_role() = 'client' and c.user_id = app_user_id())
         or (app_role() = 'coach'  and c.coach_id = app_user_id()) )
  )
$$;

-- Verified 2026-12-05 on embedded Postgres 17 (PGlite): client A reads only own rows, coach reads both,
-- no session reads nothing, cross-tenant insert is rejected and cross-tenant update touches 0 rows.
-- Applied to every table with client_id (generated in the migration for each table):
--   alter table <t> enable row level security;
--   alter table <t> force row level security;
--   create policy <t>_access on <t> using (can_access_client(client_id)) with check (can_access_client(client_id));
-- Extra restrictions:
--   * clients cannot write prescribed tables (programme_*, set_prescription, nutrition_target_*, meal_plan_*):
--       policy for insert/update/delete: with check (app_role() = 'coach' and can_access_client(client_id))
--   * clients only see programme/nutrition versions with status = 'published' or 'superseded'
--   * audit_log: insert only for app_rw, select only for coach on own clients; no update/delete grants
