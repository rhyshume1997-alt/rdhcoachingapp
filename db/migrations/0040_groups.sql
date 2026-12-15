-- Group coaching: Rhys makes a group, adds a bundle of people to it at once, and writes a welcome
-- and a weekly focus the members read. Separate from 1:1: a person in a group is still one of Rhys's
-- clients, but the group is its own list and its own page.
--
-- Members only ever see their own group's words. They never see who else is in it (no list, no
-- count): the member table lets a client read their own row and nothing else.

create table if not exists coach_group (
  id            uuid primary key,
  coach_id      uuid not null references coach(user_id),
  name          text not null check (length(name) between 1 and 60),
  welcome       text not null default '' check (length(welcome) <= 2000),   -- pinned for new members
  focus         text not null default '' check (length(focus) <= 1000),     -- this week's focus, from Rhys
  focus_on      date,                                                        -- the day Rhys last changed the focus
  created_at    timestamptz not null default now(),
  archived_at   timestamptz
);
create index if not exists coach_group_coach on coach_group (coach_id, archived_at);

create table if not exists coach_group_member (
  group_id   uuid not null references coach_group(id) on delete cascade,
  client_id  uuid not null references client(id) on delete cascade,
  added_at   timestamptz not null default now(),
  primary key (group_id, client_id)
);
create index if not exists coach_group_member_client on coach_group_member (client_id);

-- is the signed-in client in this group? (security definer, so the member table's own policy
-- doesn't have to let them read other members)
create or replace function i_am_in_group(gid uuid) returns boolean language sql stable
  security definer set search_path = public as $$
  select app_role() = 'client' and exists (
    select 1 from coach_group_member m join client c on c.id = m.client_id
    where m.group_id = gid and c.user_id = app_user_id()
  )
$$;

grant select, insert, update, delete on coach_group, coach_group_member to app_rw;

alter table coach_group enable row level security;
alter table coach_group force row level security;
drop policy if exists cg_coach on coach_group;
create policy cg_coach on coach_group using (is_my_coach_row(coach_id)) with check (is_my_coach_row(coach_id));
drop policy if exists cg_member_read on coach_group;
create policy cg_member_read on coach_group for select using (archived_at is null and i_am_in_group(id));

alter table coach_group_member enable row level security;
alter table coach_group_member force row level security;
drop policy if exists cgm_coach on coach_group_member;
create policy cgm_coach on coach_group_member
  using (exists (select 1 from coach_group g where g.id = group_id and is_my_coach_row(g.coach_id)) and can_access_client(client_id))
  with check (exists (select 1 from coach_group g where g.id = group_id and is_my_coach_row(g.coach_id)) and can_access_client(client_id));
drop policy if exists cgm_own_read on coach_group_member;
create policy cgm_own_read on coach_group_member for select
  using (app_role() = 'client' and exists (select 1 from client c where c.id = client_id and c.user_id = app_user_id()));
