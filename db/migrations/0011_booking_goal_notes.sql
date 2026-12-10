-- Notes for bookings and goals. Clients hear when Rhys cancels their session or agrees a goal;
-- Rhys hears straight away when someone books, cancels or suggests a goal.
alter table automation drop constraint if exists automation_kind_check;
alter table automation add constraint automation_kind_check check (kind in (
  'checkin_eve', 'checkin_day', 'checkin_late', 'session_morning', 'habits_evening',
  'onboarding_nudge', 'rhys_replied', 'from_rhys', 'plan_changed', 'booking_cancelled', 'goal_agreed',
  'coach_digest', 'coach_checkin_late', 'coach_quiet', 'coach_onboarding_stuck', 'coach_phase_ending',
  'coach_booking', 'coach_goal_proposed'));
