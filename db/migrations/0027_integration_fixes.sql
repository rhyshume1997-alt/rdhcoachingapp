-- Integration fix for the branches merged together after #2.
--
-- 0013 (Rhys's PR reactions) added 'rhys_reacted' to automation_kind_check, then 0015 (client
-- questions) rewrote the same check from a list that didn't have it, so in a database migrated
-- from zero a 'rhys_reacted' automation row can't be saved. 0016 only adds to whatever is there.
--
-- This puts back every kind the app uses (src/domain/coaching/automations.ts), and keeps any kind
-- a migration before this one added, so nothing another branch put in is lost.
do $$
declare
  have text[];
  want text[] := array[
    'checkin_eve', 'checkin_day', 'checkin_late', 'session_morning', 'habits_evening',
    'onboarding_nudge', 'rhys_replied', 'from_rhys', 'plan_changed', 'booking_cancelled', 'goal_agreed',
    'rhys_reacted', 'rhys_asks',
    'coach_digest', 'coach_checkin_late', 'coach_quiet', 'coach_onboarding_stuck', 'coach_phase_ending',
    'coach_booking', 'coach_goal_proposed', 'coach_intake_answered', 'coach_proof'];
  def text;
  allk text[];
begin
  select pg_get_constraintdef(oid) into def from pg_constraint
   where conname = 'automation_kind_check' and conrelid = 'automation'::regclass;
  -- the kinds already allowed, read from the check itself ('x'::text, ...)
  select coalesce(array_agg(m[1]), '{}') into have
    from regexp_matches(coalesce(def, ''), '''([a-z_]+)''::text', 'g') as m;
  select array_agg(distinct k order by k) into allk from unnest(want || have) as k;
  alter table automation drop constraint if exists automation_kind_check;
  -- written as kind in (...), so Postgres keeps it as ANY (ARRAY[...]) like the other migrations expect
  execute 'alter table automation add constraint automation_kind_check check (kind in ('
    || (select string_agg(quote_literal(k), ', ') from unnest(allk) as k) || '))';
end $$;
