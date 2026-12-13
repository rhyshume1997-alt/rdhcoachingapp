-- What sits under a roadmap's phases, the way Rhys plans it in his sheets (src/domain/coaching/roadmap-plan.ts):
--   roadmap_week         a few goals for each week of the roadmap. The client reads their own.
--   roadmap_week_target  the target weight for each week, in its own table so Postgres can drop it for a
--                        client Rhys has hidden the weight aim from (shows_weight), like roadmap_aim.
--   roadmap_span         goals for a month, a quarter or the year: a start week and how many weeks.
-- None of it is judged or worked out from; status still comes from logs only.

create table if not exists roadmap_week (
  client_id  uuid not null references client(id),
  week_start date not null,
  points     text[] not null default '{}' check (cardinality(points) <= 8),
  primary key (client_id, week_start)
);
create table if not exists roadmap_week_target (
  client_id  uuid not null references client(id),
  week_start date not null,
  target_kg  numeric(5,2) not null check (target_kg between 25 and 350),
  primary key (client_id, week_start)
);
create table if not exists roadmap_span (
  id         uuid primary key,
  client_id  uuid not null references client(id),
  kind       text not null check (kind in ('month', 'quarter', 'year')),
  starts_on  date not null,
  weeks      int not null check (weeks between 1 and 60),
  title      text not null default '' check (length(title) <= 60),
  points     text[] not null default '{}' check (cardinality(points) <= 8)
);
create index if not exists roadmap_span_client on roadmap_span (client_id, starts_on);

alter table roadmap_week enable row level security;         alter table roadmap_week force row level security;
drop policy if exists rw_coach on roadmap_week;
create policy rw_coach on roadmap_week using (app_role() = 'coach' and can_access_client(client_id))
  with check (app_role() = 'coach' and can_access_client(client_id));
drop policy if exists rw_client_read on roadmap_week;
create policy rw_client_read on roadmap_week for select using (app_role() = 'client' and can_access_client(client_id));

alter table roadmap_week_target enable row level security;  alter table roadmap_week_target force row level security;
drop policy if exists rwt_coach on roadmap_week_target;
create policy rwt_coach on roadmap_week_target using (app_role() = 'coach' and can_access_client(client_id))
  with check (app_role() = 'coach' and can_access_client(client_id));
drop policy if exists rwt_client_read on roadmap_week_target;
create policy rwt_client_read on roadmap_week_target for select
  using (app_role() = 'client' and can_access_client(client_id) and shows_weight(client_id));

alter table roadmap_span enable row level security;         alter table roadmap_span force row level security;
drop policy if exists rs_coach on roadmap_span;
create policy rs_coach on roadmap_span using (app_role() = 'coach' and can_access_client(client_id))
  with check (app_role() = 'coach' and can_access_client(client_id));
drop policy if exists rs_client_read on roadmap_span;
create policy rs_client_read on roadmap_span for select using (app_role() = 'client' and can_access_client(client_id));

grant select, insert, update, delete on roadmap_week, roadmap_week_target, roadmap_span to app_rw;
