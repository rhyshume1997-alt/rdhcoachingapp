-- Rhys reacting to a client's personal record. A new PR shows on Rhys's Today; Rhys taps 🔥 or
-- "Strong AF" and the client hears about it from Rhys. It never sends itself: a row only exists
-- because Rhys tapped. One reaction per record (one per exercise per day, the way records are counted).
create table record_reaction (
  id              uuid primary key,
  client_id       uuid not null references client(id),
  exercise_id     uuid not null references exercise(id),
  day             date not null,                       -- the London date of the session with the record
  kind            text not null check (kind in ('fire', 'strong_af')),
  created_at      timestamptz not null default now(),
  unique (client_id, exercise_id, day)
);

alter table record_reaction enable row level security;   alter table record_reaction force row level security;
-- Rhys: his own clients only.
create policy rr_coach on record_reaction using (app_role() = 'coach' and can_access_client(client_id))
  with check (app_role() = 'coach' and can_access_client(client_id));
-- Clients: read their own. They can't write any.
create policy rr_client_read on record_reaction for select using (app_role() = 'client' and can_access_client(client_id));

-- The client notification that goes when Rhys reacts.
alter table automation drop constraint if exists automation_kind_check;
alter table automation add constraint automation_kind_check check (kind in (
  'checkin_eve', 'checkin_day', 'checkin_late', 'session_morning', 'habits_evening',
  'onboarding_nudge', 'rhys_replied', 'from_rhys', 'plan_changed', 'booking_cancelled', 'goal_agreed', 'rhys_reacted',
  'coach_digest', 'coach_checkin_late', 'coach_quiet', 'coach_onboarding_stuck', 'coach_phase_ending',
  'coach_booking', 'coach_goal_proposed'));
