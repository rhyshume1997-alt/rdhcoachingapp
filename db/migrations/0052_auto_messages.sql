-- Automatic messages in Rhys's words. One row per milestone: on or off, the lines, and when it was
-- switched on (nothing from before that is ever sent). No row means the built-in default: a PB
-- message, which the app already sent, and everything else off.
create table auto_message_rule (
  coach_id uuid not null references coach(user_id) on delete cascade,
  trigger text not null check (trigger in ('pb','first_workout','week_goal','habit_milestone')),
  enabled boolean not null default false,
  lines text[] not null check (cardinality(lines) between 1 and 5),
  days int not null default 5 check (days between 3 and 7),
  active_from timestamptz,
  updated_at timestamptz not null default now(),
  primary key (coach_id, trigger)
);
alter table auto_message_rule enable row level security;
alter table auto_message_rule force row level security;
grant select, insert, update on auto_message_rule to app_rw;
create policy amr_own on auto_message_rule using (app_role() = 'coach' and coach_id = app_user_id())
  with check (app_role() = 'coach' and coach_id = app_user_id());

-- Each milestone a client has had a message for, once. `ref` is the workout, or the Monday of the week.
create table auto_message_sent (
  client_id uuid not null references client(id) on delete cascade,
  trigger text not null check (trigger in ('pb','first_workout','week_goal','habit_milestone')),
  ref text not null check (length(ref) between 1 and 60),
  notification_id uuid references notification(id) on delete set null,
  sent_at timestamptz not null default now(),
  primary key (client_id, trigger, ref)
);
alter table auto_message_sent enable row level security;
alter table auto_message_sent force row level security;
grant select, insert on auto_message_sent to app_rw;
create policy ams_coach on auto_message_sent using (app_role() = 'coach' and can_access_client(client_id))
  with check (app_role() = 'coach' and can_access_client(client_id));
