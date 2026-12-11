-- Templates: a programme or a set of food targets Rhys writes once and gives to many clients.
-- They're Rhys's alone. Clients have no policy on any of these tables, so they never see one,
-- not even its name. A template keeps every version it's been saved as; a client's programme or
-- targets remember the template version they came from (source_template_version_id).

create table if not exists programme_template (
  id          uuid primary key,
  coach_id    uuid not null references coach(user_id),
  name        text not null check (length(name) between 1 and 80),
  note        text not null default '' check (length(note) <= 500),      -- for Rhys only
  -- the one unsaved draft while Rhys works on it (a ProgrammeBody); versions are what gets applied
  draft       jsonb check (draft is null or (jsonb_typeof(draft) = 'object' and pg_column_size(draft) <= 262144)),
  archived_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists programme_template_coach on programme_template (coach_id, archived_at);

create table if not exists programme_template_version (
  id          uuid primary key,
  template_id uuid not null references programme_template(id),
  coach_id    uuid not null references coach(user_id),
  version     int not null check (version > 0),
  body        jsonb not null check (jsonb_typeof(body) = 'object' and pg_column_size(body) <= 262144),
  created_at  timestamptz not null default now(),
  unique (template_id, version)
);

create table if not exists target_template (
  id          uuid primary key,
  coach_id    uuid not null references coach(user_id),
  name        text not null check (length(name) between 1 and 80),
  note        text not null default '' check (length(note) <= 500),
  archived_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists target_template_coach on target_template (coach_id, archived_at);

create table if not exists target_template_version (
  id          uuid primary key,
  template_id uuid not null references target_template(id),
  coach_id    uuid not null references coach(user_id),
  version     int not null check (version > 0),
  -- {"training": {proteinG, carbsG, fatG, daysPerWeek}, "rest": {...}}
  body        jsonb not null check (jsonb_typeof(body) = 'object' and pg_column_size(body) <= 4096),
  created_at  timestamptz not null default now(),
  unique (template_id, version)
);

grant select, insert, update, delete on programme_template, programme_template_version, target_template, target_template_version to app_rw;

alter table programme_template enable row level security;          alter table programme_template force row level security;
alter table programme_template_version enable row level security;  alter table programme_template_version force row level security;
alter table target_template enable row level security;             alter table target_template force row level security;
alter table target_template_version enable row level security;     alter table target_template_version force row level security;

create policy pt_coach on programme_template using (is_my_coach_row(coach_id)) with check (is_my_coach_row(coach_id));
create policy ptv_coach on programme_template_version using (is_my_coach_row(coach_id))
  with check (is_my_coach_row(coach_id) and exists (select 1 from programme_template t where t.id = template_id and t.coach_id = programme_template_version.coach_id));
create policy tt_coach on target_template using (is_my_coach_row(coach_id)) with check (is_my_coach_row(coach_id));
create policy ttv_coach on target_template_version using (is_my_coach_row(coach_id))
  with check (is_my_coach_row(coach_id) and exists (select 1 from target_template t where t.id = template_id and t.coach_id = target_template_version.coach_id));

-- A saved version never changes, so a client's programme can always point back at exactly what it came from.
create or replace function template_version_frozen() returns trigger language plpgsql as $$
begin
  raise exception 'a template version never changes; save a new one';
end $$;
drop trigger if exists ptv_frozen on programme_template_version;
create trigger ptv_frozen before update or delete on programme_template_version for each row execute function template_version_frozen();
drop trigger if exists ttv_frozen on target_template_version;
create trigger ttv_frozen before update or delete on target_template_version for each row execute function template_version_frozen();

-- Where a client's programme or targets came from. Null means Rhys wrote them for that client.
alter table programme_version add column if not exists source_template_version_id uuid references programme_template_version(id);
alter table nutrition_target_version add column if not exists source_template_version_id uuid references target_template_version(id);

-- Foreign keys skip RLS, so check here that the template is one the person saving can see
-- (that is, one of Rhys's own). The select runs as the caller, under the policies above.
create or replace function source_template_check() returns trigger language plpgsql as $$
begin
  if new.source_template_version_id is null then return new; end if;
  if tg_op = 'UPDATE' and new.source_template_version_id is not distinct from old.source_template_version_id then return new; end if;
  if tg_table_name = 'programme_version' then
    if not exists (select 1 from programme_template_version v where v.id = new.source_template_version_id) then raise exception 'no such template'; end if;
  else
    if not exists (select 1 from target_template_version v where v.id = new.source_template_version_id) then raise exception 'no such template'; end if;
  end if;
  return new;
end $$;
drop trigger if exists pv_source_check on programme_version;
create trigger pv_source_check before insert or update on programme_version for each row execute function source_template_check();
drop trigger if exists ntv_source_check on nutrition_target_version;
create trigger ntv_source_check before insert or update on nutrition_target_version for each row execute function source_template_check();
