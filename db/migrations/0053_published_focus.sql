-- One focus a client can see, published with a check-in reply. Rhys's private notes stay in
-- review_focus, which clients can't read: nothing is ever copied from there by the database.
create table published_focus (
  checkin_id uuid primary key references checkin(id) on delete cascade,
  client_id uuid not null references client(id) on delete cascade,
  body text not null check (length(trim(body)) between 1 and 200),
  kind text not null check (kind in ('sessions','workout','habit','food','protein','other')),
  -- the habit's id, or the workout's name
  ref text check (length(ref) between 1 and 120),
  target int check (target between 1 and 7),
  -- seconds into the reply's Loom video
  loom_at int check (loom_at between 0 and 14400),
  starts_on date not null,
  published_at timestamptz not null default now(),
  check ((kind = 'other') = (target is null)),
  check ((kind in ('workout','habit')) = (ref is not null))
);
create index published_focus_client on published_focus (client_id, starts_on desc);
alter table published_focus enable row level security;
alter table published_focus force row level security;
grant select, insert, update, delete on published_focus to app_rw;
create policy pf_coach on published_focus
  using (app_role() = 'coach' and can_access_client(client_id))
  with check (app_role() = 'coach' and can_access_client(client_id)
    and exists (select 1 from checkin k where k.id = checkin_id and k.client_id = published_focus.client_id and k.status = 'submitted'));
-- a client reads their own, and only once the reply it came with is sent
create policy pf_client_read on published_focus for select
  using (app_role() = 'client' and can_access_client(client_id)
    and exists (select 1 from checkin k where k.id = checkin_id and k.coach_reply is not null));
