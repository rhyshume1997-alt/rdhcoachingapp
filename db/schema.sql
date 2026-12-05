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

-- Rhys's tiers (e.g. Level 1/2/3). Each tier has its own check-in and daily habits.
create table coaching_tier (
  id              uuid primary key,
  coach_id        uuid not null references coach(user_id),
  name            text not null check (length(name) between 1 and 60),
  blurb           text not null default '',               -- coach-only note, never sent to clients
  sort            int not null default 0,
  archived_at     timestamptz
);

create table client (
  id              uuid primary key,
  user_id         uuid unique references app_user(id),          -- null until invite accepted
  coach_id        uuid not null references coach(user_id),
  status          client_status not null default 'invited',
  preferred_name  text not null,
  date_of_birth   date,                                        -- special-category adjacent, optional
  units           text not null default 'metric' check (units in ('metric', 'imperial')),
  started_on      date,
  tier_id         uuid references coaching_tier(id),      -- decides which check-in and habits they get
  show_weight_aim boolean not null default true,          -- Rhys can keep the weight trend aim off a client's roadmap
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
  primary_muscles text[] not null default '{}',     -- used to match swaps (quads, glutes, upper_chest...)
  secondary_muscles text[] not null default '{}',
  movement        text,                              -- squat, hinge, incline_press, row... swaps match on this
  kit             text,                              -- the thing that can be "taken": squat_rack, hack_squat, smith, dumbbells
  allowed_techniques text[] not null default '{}' check (allowed_techniques <@ array['rest_pause', 'cluster']),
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
-- Rhys's swap picks: what a client is offered first when the kit's taken, in order.
create table exercise_swap (
  coach_id        uuid not null references coach(user_id),
  exercise_id     uuid not null references exercise(id),
  alternative_id  uuid not null references exercise(id),
  position        int not null,
  primary key (coach_id, exercise_id, alternative_id),
  unique (coach_id, exercise_id, position),
  check (alternative_id <> exercise_id)
);
-- whether the app may also suggest other exercises with the same movement and main muscles
-- (never on the same kit). No row = yes.
create table exercise_swap_setting (
  coach_id        uuid not null references coach(user_id),
  exercise_id     uuid not null references exercise(id),
  suggest_matches boolean not null default true,
  primary key (coach_id, exercise_id)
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
  substituted_from uuid references exercise(id),      -- client swapped (kit taken): exercise_id is what they did,
                                                     -- this is the programme's. Records and history use exercise_id.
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

create type food_group as enum ('protein', 'dairy', 'carb', 'fruit', 'veg', 'fat');
create table food (                                   -- composition data, sourced only. Never typed in from memory.
  id              uuid primary key,
  coach_id        uuid references coach(user_id),    -- null for CoFID rows (shared); set for a coach's label foods
  name            text not null,
  food_group      food_group not null,                -- swaps stay inside a group
  per_100g_kcal   numeric(6,1) not null, protein_g numeric(5,2) not null, carbs_g numeric(5,2) not null, fat_g numeric(5,2) not null,
  fibre_g         numeric(5,2),
  source          text not null check (source in ('CoFID 2021', 'label')),
  source_ref      text not null check (length(trim(source_ref)) > 0),  -- CoFID food code, or brand and pack for a label
  source_note     text,                                -- e.g. which CoFID values were "Tr" (trace, stored as 0)
  check ((source = 'CoFID 2021') = (coach_id is null)),
  -- label values must roughly add up (4/4/9 within max(20 kcal, 15%)): catches typos before they reach a plan
  check (source <> 'label' or abs(per_100g_kcal - (protein_g * 4 + carbs_g * 4 + fat_g * 9))
                               <= greatest(20, per_100g_kcal * 0.15))
);
create table meal_plan_version (
  id uuid primary key, client_id uuid not null references client(id), version int not null,
  status version_status not null default 'draft', effective_from date, published_at timestamptz,
  note text,                                           -- shown above the plan
  unique (client_id, version)
);
create unique index meal_plan_one_draft on meal_plan_version (client_id) where status = 'draft';
create unique index meal_plan_one_live on meal_plan_version (client_id) where status = 'published';
create table meal (
  id uuid primary key, meal_plan_version_id uuid not null references meal_plan_version(id),
  client_id uuid not null references client(id),
  day_type text not null check (day_type in ('training', 'rest')),   -- matches nutrition_target day types
  position int not null, title text not null, time_of_day text, note text
);
create table meal_item (
  meal_id uuid not null references meal(id), client_id uuid not null references client(id),
  position int not null, food_id uuid not null references food(id), grams numeric(6,1) not null check (grams > 0),
  primary key (meal_id, position)
);
-- A client's swap of one item for a same-group food. Kept against the meal and item position so it carries
-- over to a new version if that meal and item are still there; dropped otherwise.
create table meal_swap (
  client_id uuid not null references client(id),
  meal_id uuid not null references meal(id),
  position int not null,
  food_id uuid not null references food(id),
  grams numeric(6,1) not null check (grams > 0),
  created_at timestamptz not null default now(),
  primary key (client_id, meal_id, position)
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

-- Tier content is edited as one draft and published as a new version. Clients only ever read
-- published rows for their own tier. body is jsonb in the shapes of src/domain/coaching/plans.ts.
create type plan_status as enum ('draft', 'published', 'superseded');

create table habit_plan_version (
  id              uuid primary key,
  tier_id         uuid not null references coaching_tier(id),
  version         int not null,
  status          plan_status not null default 'draft',
  body            jsonb not null,                   -- HabitDef[]: id, label, detail, kind, target, unit, days
  published_at    timestamptz,
  unique (tier_id, version),
  check ((status = 'draft') = (published_at is null))
);
create unique index habit_plan_one_draft on habit_plan_version (tier_id) where status = 'draft';
create unique index habit_plan_one_live  on habit_plan_version (tier_id) where status = 'published';

create table habit_log (
  client_id       uuid not null references client(id),
  day             date not null,
  habit_key       text not null,                    -- HabitDef.id, stable across versions
  plan_version_id uuid not null references habit_plan_version(id),
  done            boolean not null,
  value           numeric(8,2),                     -- for target habits (steps, litres, hours)
  primary key (client_id, day, habit_key)
);

-- a client's own note on an exercise (seat height, grip, how it felt); shown every time, visible to the coach
create table client_exercise_note (
  client_id       uuid not null references client(id),
  exercise_id     uuid not null references exercise(id),
  body            text not null check (length(body) between 1 and 500),
  updated_at      timestamptz not null default now(),
  primary key (client_id, exercise_id)
);

create table checkin_template_version (
  id              uuid primary key,
  tier_id         uuid not null references coaching_tier(id),
  version         int not null,
  status          plan_status not null default 'draft',
  body            jsonb not null,                   -- CheckinTemplate: title, dueDay, sections[questions], photos
  published_at    timestamptz,
  unique (tier_id, version),
  check ((status = 'draft') = (published_at is null))
);
create unique index checkin_template_one_draft on checkin_template_version (tier_id) where status = 'draft';
create unique index checkin_template_one_live  on checkin_template_version (tier_id) where status = 'published';

create table checkin (
  id              uuid primary key,
  client_id       uuid not null references client(id),
  template_version_id uuid not null references checkin_template_version(id), -- fixed when they start it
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
create type phase_kind as enum ('fat_loss', 'diet_break', 'maintenance', 'growth', 'prep', 'recovery');
create table roadmap_phase (
  id uuid primary key, client_id uuid not null references client(id),
  title text not null, kind phase_kind not null, goal text,
  starts_on date not null, weeks int not null check (weeks between 1 and 52)
  -- done / now / next is worked out from today's date, never stored
);
create type aim_kind as enum ('sessions', 'nutrition', 'steps', 'weight', 'checkins', 'lift');
-- What "on track" means for a phase. Status is worked out from logged data (last two full weeks), not stored.
create table roadmap_aim (
  id uuid primary key, phase_id uuid not null references roadmap_phase(id) on delete cascade,
  client_id uuid not null references client(id), kind aim_kind not null,
  days_per_week int, steps_per_day int,                       -- nutrition, steps
  min_pct_per_week numeric(4,2), max_pct_per_week numeric(4,2), -- weight, % of bodyweight
  exercise_id uuid references exercise(id), target_kg numeric(6,2), target_reps int,  -- lift
  check (kind <> 'nutrition' or days_per_week between 1 and 7),
  check (kind <> 'steps' or steps_per_day > 0),
  check (kind <> 'weight' or (min_pct_per_week is not null and max_pct_per_week >= min_pct_per_week)),
  check (kind <> 'lift' or (exercise_id is not null and target_kg > 0 and target_reps > 0))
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

-- ───────────────────────── from Rhys: announcements, files, wins, goals ─────────────────────────
-- Who gets an announcement or a file: everyone on the coach's books, or the tiers/clients listed in
-- the *_audience table. Clients never see the audience rows (they'd show who else got it).
create type audience_kind as enum ('all', 'listed');

create table coach_file (                              -- PDFs Rhys uploads
  id              uuid primary key,
  coach_id        uuid not null references coach(user_id),
  title           text not null check (length(title) between 1 and 80),
  note            text check (note is null or length(note) <= 140),
  object_key      text not null unique,                -- private R2 bucket, random key; served by short-lived signed URL
  file_name       text not null,
  content_type    text not null default 'application/pdf' check (content_type = 'application/pdf'),  -- checked by magic bytes on upload
  bytes           int not null check (bytes > 0 and bytes <= 20971520),
  sha256          text not null,
  audience        audience_kind not null,
  created_at      timestamptz not null default now(),
  deleted_at      timestamptz                          -- removed files stop resolving at once; the object goes on the retention job
);
create table coach_file_audience (
  file_id         uuid not null references coach_file(id) on delete cascade,
  tier_id         uuid references coaching_tier(id) on delete cascade,
  client_id       uuid references client(id) on delete cascade,
  check (num_nonnulls(tier_id, client_id) = 1),
  unique nulls not distinct (file_id, tier_id, client_id)
);

create table announcement (
  id              uuid primary key,
  coach_id        uuid not null references coach(user_id),
  title           text not null check (length(title) between 1 and 80),
  body            text not null check (length(body) between 1 and 2000),
  file_id         uuid references coach_file(id),      -- whoever gets the announcement can open the file
  audience        audience_kind not null,
  pinned          boolean not null default false,      -- top of Today until read
  sent_at         timestamptz not null default now(),
  deleted_at      timestamptz                          -- "Take down"
);
create index on announcement (coach_id, sent_at desc);
create table announcement_audience (
  announcement_id uuid not null references announcement(id) on delete cascade,
  tier_id         uuid references coaching_tier(id) on delete cascade,
  client_id       uuid references client(id) on delete cascade,
  check (num_nonnulls(tier_id, client_id) = 1),
  unique nulls not distinct (announcement_id, tier_id, client_id)
);

create table coach_win (                               -- a personal message from Rhys about something the client did
  id              uuid primary key,
  coach_id        uuid not null references coach(user_id),
  client_id       uuid not null references client(id),
  kind            text not null check (kind in ('pr', 'consistency', 'milestone', 'strength')),  -- never volume, extra sessions or bodyweight
  body            text not null check (length(body) between 1 and 500),
  suggestion_key  text,                                -- the suggestion it came from, if any
  sent_at         timestamptz not null default now()
);
create index on coach_win (client_id, sent_at desc);
create table win_suggestion_handled (                  -- sent or skipped, so it doesn't come back
  coach_id        uuid not null references coach(user_id),
  key             text not null,
  outcome         text not null check (outcome in ('sent', 'skipped')),
  at              timestamptz not null default now(),
  primary key (coach_id, key)
);

create table from_rhys_read (                          -- what the client has opened; drives the Today card and the dot
  client_id       uuid not null references client(id) on delete cascade,
  item_kind       text not null check (item_kind in ('announcement', 'win')),
  item_id         uuid not null,
  read_at         timestamptz not null default now(),
  primary key (client_id, item_kind, item_id)
);

create table client_goal (                             -- targets Rhys sets, e.g. "Incline Smith 85kg for 6"
  id              uuid primary key,
  client_id       uuid not null references client(id),
  label           text not null check (length(label) between 1 and 80),
  exercise_id     uuid references exercise(id),
  target_kg       numeric(6,2) check (target_kg is null or target_kg > 0),
  reps            int check (reps is null or reps between 1 and 30),
  note            text,
  set_at          timestamptz not null default now(),
  hit_at          timestamptz,
  archived_at     timestamptz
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


-- ───────────────────────── invites and onboarding ─────────────────────────
-- Every client has their own login. Nobody signs up on their own: Rhys makes the client row, then an
-- invite. The link carries 32 random bytes; only their SHA-256 is stored, it works once, and it runs
-- out after 7 days. Accepting it (server only, through accept_invite) links the new app_user to the
-- client row. Sign-in after that is a passkey (Face ID / fingerprint) or a one-time email link.
create table client_invite (
  id              uuid primary key,
  client_id       uuid not null references client(id),
  coach_id        uuid not null references coach(user_id),
  email           citext not null,
  token_hash      bytea not null unique check (length(token_hash) = 32),
  created_at      timestamptz not null default now(),
  expires_at      timestamptz not null,
  used_at         timestamptz,
  revoked_at      timestamptz,
  check (expires_at > created_at and expires_at <= created_at + interval '7 days')
);
create unique index client_invite_one_live on client_invite (client_id) where used_at is null and revoked_at is null;

-- Rhys's onboarding steps, for every new client, in order. Built-in kinds can be switched off; own steps can go.
create table onboarding_step (
  id              uuid primary key,
  coach_id        uuid not null references coach(user_id),
  position        int not null,
  kind            text not null check (kind in ('welcome', 'profile', 'install', 'reminders', 'tour', 'practice', 'checkin', 'custom')),
  title           text not null check (length(title) between 1 and 40),
  body            text not null default '' check (length(body) <= 160),
  video_url       text check (video_url is null or video_url like 'https://%'),
  enabled         boolean not null default true,
  unique (coach_id, position) deferrable initially deferred
);
create table client_onboarding (
  client_id         uuid primary key references client(id),
  welcome_video_url text check (welcome_video_url is null or welcome_video_url like 'https://%'),
  note              text check (length(note) <= 600),
  finished_at       timestamptz
);
create table client_onboarding_done (
  client_id       uuid not null references client(id),
  step_id         uuid not null references onboarding_step(id) on delete cascade,
  outcome         text not null check (outcome in ('done', 'skipped')),
  at              timestamptz not null default now(),
  primary key (client_id, step_id)
);

-- ───────────────────────── reminders and automations ─────────────────────────
-- Rhys's automations: one row per kind. The words are checked in the app (no weights, food or answers,
-- no pressure) and placeholders are filled on the server from a fixed list, so no health data can get in.
create table automation (
  coach_id         uuid not null references coach(user_id),
  kind             text not null check (kind in ('checkin_eve', 'checkin_day', 'checkin_late', 'session_morning', 'habits_evening',
                     'onboarding_nudge', 'rhys_replied', 'from_rhys', 'plan_changed',
                     'coach_digest', 'coach_checkin_late', 'coach_quiet', 'coach_onboarding_stuck', 'coach_phase_ending')),
  enabled          boolean not null default true,
  send_at          time,
  days             int check (days between 1 and 30),
  title            text not null default '' check (length(title) <= 40),
  body             text not null default '' check (length(body) <= 120),
  email_if_no_push boolean not null default false,
  updated_at       timestamptz not null default now(),
  primary key (coach_id, kind)
);
-- A client's own reminder settings. The check-in day reminder can't be switched off.
create table notification_pref (
  client_id       uuid primary key references client(id),
  off             text[] not null default '{}' check (not ('checkin_day' = any (off))),
  quiet_from      time not null default '21:30',
  quiet_to        time not null default '07:30',
  time_zone       text not null default 'Europe/London'
);
-- One per device someone allowed notifications on (Web Push). Only the sender reads the keys.
create table push_subscription (
  id              uuid primary key,
  user_id         uuid not null references app_user(id) on delete cascade,
  endpoint        text not null unique check (endpoint like 'https://%'),
  p256dh          text not null,
  auth            text not null,
  created_at      timestamptz not null default now(),
  last_ok_at      timestamptz
);
-- What went out, as sent. dedupe_key (kind:client:date or kind:client:thing) makes a cron that fires twice harmless.
-- Written only by the sender's role (the cron job), never by app_rw.
create table notification (
  id              uuid primary key,
  user_id         uuid not null references app_user(id) on delete cascade,
  client_id       uuid references client(id),
  kind            text not null,
  dedupe_key      text not null unique,
  title           text not null check (length(title) <= 60),
  body            text not null check (length(body) <= 200),
  channel         text not null check (channel in ('push', 'email', 'inbox')),
  sent_at         timestamptz not null default now(),
  read_at         timestamptz
);
create index notification_user_sent on notification (user_id, sent_at desc);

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

-- Tier content: the coach who owns the tier reads and writes everything; a client reads only
-- published (or since-superseded, for a check-in they started) versions for their own tier. Drafts never reach a client.
create or replace function owns_tier(tid uuid) returns boolean language sql stable
  security definer set search_path = public as $$
  select app_role() = 'coach' and exists (select 1 from coaching_tier t where t.id = tid and t.coach_id = app_user_id())
$$;
create or replace function on_tier(tid uuid) returns boolean language sql stable
  security definer set search_path = public as $$
  select app_role() = 'client' and exists (select 1 from client c where c.user_id = app_user_id() and c.tier_id = tid)
$$;
alter table coaching_tier enable row level security;
alter table coaching_tier force row level security;
create policy coaching_tier_coach on coaching_tier using (owns_tier(id)) with check (app_role() = 'coach' and coach_id = app_user_id());
-- clients have no policy on coaching_tier: the API sends them the tier's published content, not its name or blurb
alter table checkin_template_version enable row level security;
alter table checkin_template_version force row level security;
create policy ctv_coach on checkin_template_version using (owns_tier(tier_id)) with check (owns_tier(tier_id));
create policy ctv_client_read on checkin_template_version for select using (status <> 'draft' and on_tier(tier_id));
alter table habit_plan_version enable row level security;
alter table habit_plan_version force row level security;
create policy hpv_coach on habit_plan_version using (owns_tier(tier_id)) with check (owns_tier(tier_id));
create policy hpv_client_read on habit_plan_version for select using (status <> 'draft' and on_tier(tier_id));

-- From Rhys. A client reads an announcement or file only if it reaches them (everyone, their tier,
-- or them by name), and only from their own coach. Audience rows are coach-only.
create or replace function my_client() returns client language sql stable
  security definer set search_path = public as $$
  select c.* from client c where app_role() = 'client' and c.user_id = app_user_id()
$$;
create or replace function announcement_reaches_me(aid uuid) returns boolean language sql stable
  security definer set search_path = public as $$
  select exists (
    select 1 from announcement a, my_client() c
    where a.id = aid and a.deleted_at is null and a.coach_id = c.coach_id
      and (a.audience = 'all' or exists (select 1 from announcement_audience x
           where x.announcement_id = a.id and (x.tier_id = c.tier_id or x.client_id = c.id)))
  )
$$;
create or replace function file_reaches_me(fid uuid) returns boolean language sql stable
  security definer set search_path = public as $$
  select exists (
    select 1 from coach_file f, my_client() c
    where f.id = fid and f.deleted_at is null and f.coach_id = c.coach_id
      and (f.audience = 'all'
           or exists (select 1 from coach_file_audience x where x.file_id = f.id and (x.tier_id = c.tier_id or x.client_id = c.id))
           or exists (select 1 from announcement a where a.file_id = f.id and announcement_reaches_me(a.id)))
  )
$$;
create or replace function is_my_coach_row(cid uuid) returns boolean language sql stable as
  $$ select app_role() = 'coach' and cid = app_user_id() $$;
alter table announcement enable row level security;           alter table announcement force row level security;
create policy ann_coach on announcement using (is_my_coach_row(coach_id)) with check (is_my_coach_row(coach_id));
create policy ann_client_read on announcement for select using (announcement_reaches_me(id));
alter table announcement_audience enable row level security;  alter table announcement_audience force row level security;
create policy ann_aud_coach on announcement_audience
  using (exists (select 1 from announcement a where a.id = announcement_id and is_my_coach_row(a.coach_id)))
  with check (exists (select 1 from announcement a where a.id = announcement_id and is_my_coach_row(a.coach_id))
              and (tier_id is null or owns_tier(tier_id)) and (client_id is null or can_access_client(client_id)));
alter table coach_file enable row level security;             alter table coach_file force row level security;
create policy file_coach on coach_file using (is_my_coach_row(coach_id)) with check (is_my_coach_row(coach_id));
create policy file_client_read on coach_file for select using (file_reaches_me(id));
alter table coach_file_audience enable row level security;    alter table coach_file_audience force row level security;
create policy file_aud_coach on coach_file_audience
  using (exists (select 1 from coach_file f where f.id = file_id and is_my_coach_row(f.coach_id)))
  with check (exists (select 1 from coach_file f where f.id = file_id and is_my_coach_row(f.coach_id))
              and (tier_id is null or owns_tier(tier_id)) and (client_id is null or can_access_client(client_id)));
alter table coach_win enable row level security;              alter table coach_win force row level security;
create policy win_coach on coach_win using (is_my_coach_row(coach_id) and can_access_client(client_id))
  with check (is_my_coach_row(coach_id) and can_access_client(client_id));
create policy win_client_read on coach_win for select using (app_role() = 'client' and can_access_client(client_id));
alter table win_suggestion_handled enable row level security; alter table win_suggestion_handled force row level security;
create policy wsh_coach on win_suggestion_handled using (is_my_coach_row(coach_id)) with check (is_my_coach_row(coach_id));
alter table from_rhys_read enable row level security;         alter table from_rhys_read force row level security;
create policy frr_client on from_rhys_read using (app_role() = 'client' and can_access_client(client_id))
  with check (app_role() = 'client' and can_access_client(client_id));
create policy frr_coach_read on from_rhys_read for select using (app_role() = 'coach' and can_access_client(client_id));
alter table client_goal enable row level security;            alter table client_goal force row level security;
create policy goal_coach on client_goal using (app_role() = 'coach' and can_access_client(client_id))
  with check (app_role() = 'coach' and can_access_client(client_id));
create policy goal_client_read on client_goal for select using (app_role() = 'client' and can_access_client(client_id));

-- Roadmaps and meal plans. Rhys writes; the client reads their own. The weight aim is left out at the
-- database for a client Rhys has hidden it from, so it can't leak through any API that forgets to filter.
create or replace function shows_weight(cid uuid) returns boolean language sql stable
  security definer set search_path = public as $$ select coalesce((select show_weight_aim from client where id = cid), true) $$;
create or replace function client_sees_meal(mid uuid) returns boolean language sql stable
  security definer set search_path = public as $$
  select exists (select 1 from meal m join meal_plan_version v on v.id = m.meal_plan_version_id
                 where m.id = mid and v.status in ('published', 'superseded'))
$$;
alter table roadmap_phase enable row level security;          alter table roadmap_phase force row level security;
create policy rp_coach on roadmap_phase using (app_role() = 'coach' and can_access_client(client_id))
  with check (app_role() = 'coach' and can_access_client(client_id));
create policy rp_client_read on roadmap_phase for select using (app_role() = 'client' and can_access_client(client_id));
alter table roadmap_aim enable row level security;            alter table roadmap_aim force row level security;
create policy ra_coach on roadmap_aim using (app_role() = 'coach' and can_access_client(client_id))
  with check (app_role() = 'coach' and can_access_client(client_id)
              and exists (select 1 from roadmap_phase p where p.id = phase_id and p.client_id = roadmap_aim.client_id));
create policy ra_client_read on roadmap_aim for select
  using (app_role() = 'client' and can_access_client(client_id) and (kind <> 'weight' or shows_weight(client_id)));
alter table food enable row level security;                   alter table food force row level security;
create policy food_read_cofid on food for select using (coach_id is null and app_role() in ('coach', 'client'));
create policy food_label_coach on food using (coach_id is not null and is_my_coach_row(coach_id))
  with check (source = 'label' and is_my_coach_row(coach_id));
create policy food_label_client_read on food for select using (coach_id = (select c.coach_id from my_client() c));
-- no policy writes CoFID rows: they're loaded by the migration from the extracted file, nothing else
alter table meal_plan_version enable row level security;      alter table meal_plan_version force row level security;
create policy mpv_coach on meal_plan_version using (app_role() = 'coach' and can_access_client(client_id))
  with check (app_role() = 'coach' and can_access_client(client_id));
create policy mpv_client_read on meal_plan_version for select
  using (app_role() = 'client' and can_access_client(client_id) and status in ('published', 'superseded'));
alter table meal enable row level security;                   alter table meal force row level security;
create policy meal_coach on meal using (app_role() = 'coach' and can_access_client(client_id))
  with check (app_role() = 'coach' and can_access_client(client_id)
              and exists (select 1 from meal_plan_version v where v.id = meal_plan_version_id and v.client_id = meal.client_id));
create policy meal_client_read on meal for select using (app_role() = 'client' and can_access_client(client_id) and client_sees_meal(id));
alter table meal_item enable row level security;              alter table meal_item force row level security;
create policy mi_coach on meal_item using (app_role() = 'coach' and can_access_client(client_id))
  with check (app_role() = 'coach' and can_access_client(client_id)
              and exists (select 1 from meal m where m.id = meal_id and m.client_id = meal_item.client_id));
create policy mi_client_read on meal_item for select using (app_role() = 'client' and can_access_client(client_id) and client_sees_meal(meal_id));
alter table meal_swap enable row level security;              alter table meal_swap force row level security;
-- the client swaps within their own published plan; the API also checks the food is in the same group
create policy ms_client on meal_swap using (app_role() = 'client' and can_access_client(client_id))
  with check (app_role() = 'client' and can_access_client(client_id) and client_sees_meal(meal_id)
              and exists (select 1 from meal m where m.id = meal_id and m.client_id = meal_swap.client_id));
create policy ms_coach_read on meal_swap for select using (app_role() = 'coach' and can_access_client(client_id));

-- Invites and onboarding. Invites are coach-only: a client never reads the table, and the link is
-- checked by accept_invite on the server (security definer), which compares the hash, checks it's
-- unused, unrevoked and in date, marks it used and links the user. Wrong, used or old links all get
-- the same answer, so a link can't be used to find out who's a client.
alter table client_invite enable row level security;          alter table client_invite force row level security;
create policy inv_coach on client_invite using (is_my_coach_row(coach_id) and can_access_client(client_id))
  with check (is_my_coach_row(coach_id) and can_access_client(client_id));
create or replace function accept_invite(raw_token bytea, new_user uuid) returns uuid language plpgsql
  security definer set search_path = public as $$
declare inv client_invite;
begin
  select * into inv from client_invite
   where token_hash = sha256(raw_token) and used_at is null and revoked_at is null and expires_at > now()
   for update;
  if not found then return null; end if;
  update client set user_id = new_user, status = 'onboarding' where id = inv.client_id and user_id is null;
  if not found then return null; end if;           -- already has a login: leave the invite as it is
  update client_invite set used_at = now() where id = inv.id;
  return inv.client_id;
end $$;
revoke all on function accept_invite(bytea, uuid) from public;  -- the auth server's role is granted it, nothing else
alter table onboarding_step enable row level security;         alter table onboarding_step force row level security;
create policy os_coach on onboarding_step using (is_my_coach_row(coach_id)) with check (is_my_coach_row(coach_id));
create policy os_client_read on onboarding_step for select using (enabled and coach_id = (select c.coach_id from my_client() c));
alter table client_onboarding enable row level security;       alter table client_onboarding force row level security;
create policy co_coach on client_onboarding using (app_role() = 'coach' and can_access_client(client_id))
  with check (app_role() = 'coach' and can_access_client(client_id));
create policy co_client_read on client_onboarding for select using (app_role() = 'client' and can_access_client(client_id));
alter table client_onboarding_done enable row level security;  alter table client_onboarding_done force row level security;
create policy cod_client on client_onboarding_done using (app_role() = 'client' and can_access_client(client_id))
  with check (app_role() = 'client' and can_access_client(client_id)
              and exists (select 1 from onboarding_step s where s.id = step_id and s.enabled
                          and s.coach_id = (select c.coach_id from my_client() c)));
create policy cod_coach_read on client_onboarding_done for select using (app_role() = 'coach' and can_access_client(client_id));
-- Invite and onboarding policies verified 2026-12-05 on PGlite: see the note in docs/04-database.md.

-- Reminders. Automations are Rhys's alone; clients never read the rules, only what reached them.
-- notification and notification_pref use these policies, not the generic client_id one.
alter table automation enable row level security;         alter table automation force row level security;
create policy au_coach on automation using (is_my_coach_row(coach_id)) with check (is_my_coach_row(coach_id));
alter table notification_pref enable row level security;  alter table notification_pref force row level security;
create policy np_client on notification_pref using (app_role() = 'client' and can_access_client(client_id))
  with check (app_role() = 'client' and can_access_client(client_id));
create policy np_coach_read on notification_pref for select using (app_role() = 'coach' and can_access_client(client_id));
alter table push_subscription enable row level security;  alter table push_subscription force row level security;
create policy ps_own on push_subscription using (user_id = app_user_id()) with check (user_id = app_user_id());
alter table notification enable row level security;       alter table notification force row level security;
create policy n_own_read on notification for select using (user_id = app_user_id());
create policy n_coach_read on notification for select using (app_role() = 'coach' and client_id is not null and can_access_client(client_id));
-- no insert/update/delete policy for app_rw: the sender writes, and a person can only mark their own as read
create or replace function mark_notification_read(nid uuid) returns boolean language sql volatile
  security definer set search_path = public as $$
  with u as (update notification set read_at = now() where id = nid and user_id = app_user_id() and read_at is null returning 1)
  select exists (select 1 from u)
$$;
-- Reminder policies verified 2026-12-05 on PGlite: see docs/04-database.md.

-- Roadmap and meal plan policies verified 2026-12-05 on PGlite (30 checks): a client reads only the live meal plan,
-- never a draft; reads CoFID plus their own coach's label foods; swaps only inside their live plan; can't edit the plan,
-- the roadmap or its aims; never gets the weight aim when Rhys has hidden it (Rhys still does); label foods that don't
-- add up or name no product are rejected; nobody but the migration writes CoFID rows; one live plan per client.
-- From Rhys policies verified 2026-12-05 on PGlite: Level 1 and Level 2 clients each read only what reaches
-- them (everyone, their tier, or them by name) from their own coach; taken-down announcements vanish; a file
-- attached to an announcement opens for whoever got it; clients see no audience rows, can't send announcements
-- or wins, and can only mark their own reads; another coach can't target Rhys's tiers or clients.
-- Tier policies verified 2026-12-05 on PGlite: a client reads only non-draft versions for their own tier, sees no
-- coaching_tier rows and can't write templates; a coach can't write another coach's tier; one draft and one live per tier.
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
