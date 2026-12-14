-- Saved replies: bits of text Rhys uses again and again when he replies to check-ins.
-- Rhys's alone. There's no client policy, so a client never sees one, not even its title.

create table if not exists coach_snippet (
  id          uuid primary key,
  coach_id    uuid not null references coach(user_id),
  title       text not null check (length(title) between 1 and 60),
  body        text not null check (length(body) between 1 and 4000),
  sort        int  not null default 0,
  created_at  timestamptz not null default now()
);
create index if not exists coach_snippet_coach on coach_snippet (coach_id, sort, created_at);

grant select, insert, update, delete on coach_snippet to app_rw;
alter table coach_snippet enable row level security;
alter table coach_snippet force row level security;
drop policy if exists cs_coach on coach_snippet;
create policy cs_coach on coach_snippet using (is_my_coach_row(coach_id)) with check (is_my_coach_row(coach_id));
