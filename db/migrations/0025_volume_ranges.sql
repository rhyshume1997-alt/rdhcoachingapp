-- Rhys's weekly-sets ranges for the red/amber/green marker in the programme editor. One row with
-- muscle '*' is his default; a row per muscle overrides it. Coach only: clients never see volume.
create table if not exists volume_range (
  coach_id    uuid not null references coach(user_id),
  muscle      text not null check (muscle = '*' or muscle ~ '^[a-z_]{2,30}$'),
  red_below   int not null,
  green_min   int not null,
  green_max   int not null,
  red_above   int not null,
  must_train  boolean not null default false,   -- 0 sets shows red rather than "Not trained"
  updated_at  timestamptz not null default now(),
  primary key (coach_id, muscle),
  check (0 <= red_below and red_below <= green_min and green_min <= green_max and green_max <= red_above and red_above <= 60)
);
grant select, insert, update, delete on volume_range to app_rw;
alter table volume_range enable row level security;  alter table volume_range force row level security;
create policy vr_coach on volume_range using (is_my_coach_row(coach_id)) with check (is_my_coach_row(coach_id));
