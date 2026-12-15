-- Rhys's own photos for the app's screens (the group page, From Rhys, the welcome). He uploads them
-- on his phone; the server re-encodes each to a plain JPEG with all metadata dropped, under a random
-- name outside the web root (MEDIA_DIR). Never in git.
--
-- A photo with people in it can't be saved unless Rhys has ticked that everyone shown has said yes
-- (Postgres refuses it). Rhys can take one down at any time, and it stops showing at once.

create table if not exists brand_photo (
  id           uuid primary key,
  coach_id     uuid not null references coach(user_id),
  object_key   text not null unique,
  bytes        int  not null check (bytes > 0),
  width        int,
  height       int,
  slot         text not null check (slot in ('welcome', 'from_rhys', 'group', 'spare')),
  alt          text not null default '' check (length(alt) <= 140),
  has_people   boolean not null default true,
  people_ok    boolean not null default false,       -- Rhys confirms everyone shown has said yes
  created_at   timestamptz not null default now(),
  deleted_at   timestamptz,
  constraint brand_photo_people_yes check (not has_people or people_ok)
);
create index if not exists brand_photo_coach on brand_photo (coach_id, slot, created_at);

grant select, insert, update on brand_photo to app_rw;
alter table brand_photo enable row level security;
alter table brand_photo force row level security;
drop policy if exists bp_coach on brand_photo;
create policy bp_coach on brand_photo using (is_my_coach_row(coach_id)) with check (is_my_coach_row(coach_id));
-- a client reads their own coach's live photos for the screens that show them (never a spare)
drop policy if exists bp_client_read on brand_photo;
create policy bp_client_read on brand_photo for select
  using (app_role() = 'client' and deleted_at is null and slot <> 'spare' and coach_id = (select c.coach_id from my_client() c));
