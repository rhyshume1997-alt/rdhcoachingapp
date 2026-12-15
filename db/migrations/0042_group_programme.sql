-- A group can be a dated programme (Shred 8): start and end day, a cap on people, a WhatsApp link,
-- an Eat Out Guide page, and live calls with a Zoom link each. Members read their own group's rows
-- only, through i_am_in_group(); Rhys reads and writes his own.

create table if not exists group_programme (
  group_id       uuid primary key references coach_group(id) on delete cascade,
  starts_on      date not null,
  ends_on        date not null,
  member_cap     int  not null default 20 check (member_cap between 1 and 30),
  whatsapp_url   text not null default '' check (whatsapp_url = '' or whatsapp_url ~ '^https://chat\.whatsapp\.com/[A-Za-z0-9_-]+$'),
  eat_out_guide  text not null default '' check (length(eat_out_guide) <= 8000),
  check (ends_on > starts_on)
);

create table if not exists group_call (
  id         uuid primary key,
  group_id   uuid not null references coach_group(id) on delete cascade,
  day        date not null,
  at_time    time not null default '18:30',            -- London time
  title      text not null check (length(title) between 1 and 80),
  zoom_url   text not null default '' check (zoom_url = '' or zoom_url ~ '^https://[A-Za-z0-9.-]+\.[a-z]{2,}/.+$')
);
create index if not exists group_call_group on group_call (group_id, day);

grant select, insert, update, delete on group_programme, group_call to app_rw;

alter table group_programme enable row level security;
alter table group_programme force row level security;
drop policy if exists gp_coach on group_programme;
create policy gp_coach on group_programme
  using (exists (select 1 from coach_group g where g.id = group_id and is_my_coach_row(g.coach_id)))
  with check (exists (select 1 from coach_group g where g.id = group_id and is_my_coach_row(g.coach_id)));
drop policy if exists gp_member_read on group_programme;
create policy gp_member_read on group_programme for select
  using (i_am_in_group(group_id) and exists (select 1 from coach_group g where g.id = group_id and g.archived_at is null));

alter table group_call enable row level security;
alter table group_call force row level security;
drop policy if exists gc_coach on group_call;
create policy gc_coach on group_call
  using (exists (select 1 from coach_group g where g.id = group_id and is_my_coach_row(g.coach_id)))
  with check (exists (select 1 from coach_group g where g.id = group_id and is_my_coach_row(g.coach_id)));
drop policy if exists gc_member_read on group_call;
create policy gc_member_read on group_call for select
  using (i_am_in_group(group_id) and exists (select 1 from coach_group g where g.id = group_id and g.archived_at is null));
