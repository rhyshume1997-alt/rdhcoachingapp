-- Questions just for one client, and Rhys's Initial Q&A.
--
-- A tweak takes some of the tier's check-in questions away for one client, rewords some (never their
-- id or kind, so answers still line up) and adds a section of their own; the same for the Q&A. Rhys reads and writes his own clients' tweaks; a client reads
-- only their own row (the server merges it into one normal form, so nothing on screen says it's
-- been changed for them). A sent check-in keeps the tweak it was asked with, so old check-ins
-- still show the right questions after Rhys changes it.

create table client_checkin_tweak (
  client_id      uuid primary key references client(id),
  hidden         text[] not null default '{}' check (cardinality(hidden) <= 40),
  extra          jsonb check (extra is null or (jsonb_typeof(extra) = 'object' and length(extra::text) < 60000)),
  edits          jsonb not null default '{}' check (jsonb_typeof(edits) = 'object' and length(edits::text) < 60000),  -- question id -> reworded fields
  intake_hidden  text[] not null default '{}' check (cardinality(intake_hidden) <= 40),
  intake_extra   jsonb check (intake_extra is null or (jsonb_typeof(intake_extra) = 'object' and length(intake_extra::text) < 60000)),
  intake_edits   jsonb not null default '{}' check (jsonb_typeof(intake_edits) = 'object' and length(intake_edits::text) < 60000),
  updated_at     timestamptz not null default now()
);
alter table client_checkin_tweak enable row level security;  alter table client_checkin_tweak force row level security;
create policy cct_coach on client_checkin_tweak using (app_role() = 'coach' and can_access_client(client_id))
  with check (app_role() = 'coach' and can_access_client(client_id));
create policy cct_client_read on client_checkin_tweak for select using (app_role() = 'client' and can_access_client(client_id));
create trigger client_checkin_tweak_keep_owner before update on client_checkin_tweak for each row execute function keep_owner();

-- {hidden, extra, edits} as asked when the check-in was sent. Null for check-ins sent before tweaks existed.
alter table checkin add column tweak jsonb check (tweak is null or jsonb_typeof(tweak) = 'object');

create or replace function checkin_guard() returns trigger language plpgsql as $$
begin
  if app_role() = 'client' then
    if tg_op = 'UPDATE' and old.status = 'submitted' then raise exception 'check-in already sent'; end if;
    new.coach_reply := case when tg_op = 'UPDATE' then old.coach_reply else null end;
    new.reviewed_at := case when tg_op = 'UPDATE' then old.reviewed_at else null end;
  elsif app_role() = 'coach' then
    if new.answers is distinct from old.answers or new.status is distinct from old.status or new.submitted_at is distinct from old.submitted_at
       or new.client_id is distinct from old.client_id or new.template_version_id is distinct from old.template_version_id or new.due_on is distinct from old.due_on
       or new.tweak is distinct from old.tweak then
      raise exception 'Rhys can only reply to a check-in';
    end if;
  end if;
  return new;
end $$;

-- Rhys's Initial Q&A: one per coach, a draft and a published version like a tier's check-in.
create table intake_version (
  id             uuid primary key,
  coach_id       uuid not null references coach(user_id),
  version        int not null check (version >= 1),
  status         plan_status not null default 'draft',
  body           jsonb not null,                    -- IntakeBody: title, intro, sections[questions]
  published_at   timestamptz,
  unique (coach_id, version),
  check ((status = 'draft') = (published_at is null))
);
create unique index intake_one_draft on intake_version (coach_id) where status = 'draft';
create unique index intake_one_live  on intake_version (coach_id) where status = 'published';
alter table intake_version enable row level security;  alter table intake_version force row level security;
create policy iv_coach on intake_version using (is_my_coach_row(coach_id)) with check (is_my_coach_row(coach_id));
create policy iv_client_read on intake_version for select using (status <> 'draft' and coach_id = (select c.coach_id from my_client() c));

-- A client's answers. The client writes their own (part-way in draft, then sent); Rhys can only
-- ask (again), which sets reopened_at. Answers never leave the app: no notification, email or
-- WhatsApp carries them.
create table intake_answer (
  client_id      uuid primary key references client(id),
  version_id     uuid references intake_version(id),  -- the version the sent answers are against
  answers        jsonb,                                -- the last ones sent, keyed by question id
  draft          jsonb,                                -- saved part-way, not sent yet
  extra          jsonb,                                -- {hidden, extra, edits} as asked when sent
  submitted_at   timestamptz,
  reopened_at    timestamptz,                          -- Rhys asked (again)
  updated_at     timestamptz not null default now()
);
alter table intake_answer enable row level security;  alter table intake_answer force row level security;
create policy ia_client on intake_answer using (app_role() = 'client' and can_access_client(client_id))
  with check (app_role() = 'client' and can_access_client(client_id)
              and (version_id is null or exists (select 1 from intake_version v where v.id = version_id and v.status <> 'draft'
                                                   and v.coach_id = (select c.coach_id from my_client() c))));
create policy ia_coach_read on intake_answer for select using (app_role() = 'coach' and can_access_client(client_id));
create policy ia_coach_ask on intake_answer for insert with check (app_role() = 'coach' and can_access_client(client_id));
create policy ia_coach_reopen on intake_answer for update using (app_role() = 'coach' and can_access_client(client_id))
  with check (app_role() = 'coach' and can_access_client(client_id));
create or replace function intake_answer_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and new.client_id is distinct from old.client_id then raise exception 'rows can''t move between clients'; end if;
  if app_role() = 'client' then
    -- only Rhys asks again; a send is stamped by the database, never back-dated
    if tg_op = 'UPDATE' then
      new.reopened_at := old.reopened_at;
      if new.submitted_at is not null and new.submitted_at is distinct from old.submitted_at then new.submitted_at := now(); end if;
    else
      new.reopened_at := null;
      if new.submitted_at is not null then new.submitted_at := now(); end if;
    end if;
  elsif app_role() = 'coach' then
    -- Rhys never writes answers
    if tg_op = 'INSERT' then
      new.version_id := null; new.answers := null; new.draft := null; new.extra := null; new.submitted_at := null;
    else
      new.version_id := old.version_id; new.answers := old.answers; new.draft := old.draft; new.extra := old.extra; new.submitted_at := old.submitted_at;
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger intake_answer_guard before insert or update on intake_answer for each row execute function intake_answer_guard();

-- The Q&A as a step when someone joins. on_since: clients Rhys adds after this are asked.
alter table onboarding_step drop constraint if exists onboarding_step_kind_check;
alter table onboarding_step add constraint onboarding_step_kind_check
  check (kind in ('welcome', 'profile', 'install', 'reminders', 'tour', 'practice', 'checkin', 'custom', 'qa'));
alter table onboarding_step add column on_since timestamptz;
create unique index onboarding_one_qa on onboarding_step (coach_id) where kind = 'qa';

-- Rhys hears (without any answers) when someone sends the Q&A.
alter table automation drop constraint if exists automation_kind_check;
alter table automation add constraint automation_kind_check check (kind in (
  'checkin_eve', 'checkin_day', 'checkin_late', 'session_morning', 'habits_evening',
  'onboarding_nudge', 'rhys_replied', 'from_rhys', 'plan_changed', 'booking_cancelled', 'goal_agreed',
  'coach_digest', 'coach_checkin_late', 'coach_quiet', 'coach_onboarding_stuck', 'coach_phase_ending',
  'coach_booking', 'coach_goal_proposed', 'coach_intake_answered'));
