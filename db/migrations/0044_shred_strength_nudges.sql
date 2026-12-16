-- Shred 8, part 2: the strength test (pick 2 or 3 lifts in week 1, test, repeat in week 8), each
-- person's tracker choice and leaderboard opt-in, the editable nudges, and the end-of-programme note.
--
-- The estimated one rep max is worked out HERE (a trigger), not on the phone, so the number can't be
-- made up. Lifts lock after week 1; start results only go in during week 1 and end results only in
-- week 8 (checked in Postgres for a client, London dates).

alter table group_programme add column if not exists e1rm_formula text not null default 'epley' check (e1rm_formula in ('epley', 'brzycki'));
alter table group_programme add column if not exists after_note text not null default '' check (length(after_note) <= 600);

-- ───────────── each person's own choices in a group ─────────────
create table if not exists group_member_pref (
  group_id          uuid not null references coach_group(id) on delete cascade,
  client_id         uuid not null references client(id) on delete cascade,
  tracker           text check (tracker in ('app', 'mfp')),        -- picked once, then they stick with it
  leaderboard_named boolean not null default false,                 -- opt in to being shown by first name
  updated_at        timestamptz not null default now(),
  primary key (group_id, client_id)
);

create or replace function group_member_pref_guard() returns trigger language plpgsql as $$
begin
  if app_role() = 'client' and tg_op = 'UPDATE' and old.tracker is not null and new.tracker is distinct from old.tracker then
    raise exception 'you picked how you track at the start, and it stays' using errcode = 'check_violation';
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists group_member_pref_guard on group_member_pref;
create trigger group_member_pref_guard before insert or update on group_member_pref for each row execute function group_member_pref_guard();

-- ───────────── lifts and results ─────────────
create table if not exists strength_lift (
  id         uuid primary key,
  group_id   uuid not null references coach_group(id) on delete cascade,
  client_id  uuid not null references client(id) on delete cascade,
  slot       smallint not null check (slot between 1 and 3),
  name       text not null check (length(btrim(name)) between 2 and 40),
  created_at timestamptz not null default now(),
  unique (group_id, client_id, slot)
);
create unique index if not exists strength_lift_name on strength_lift (group_id, client_id, lower(btrim(name)));

create table if not exists strength_result (
  id         uuid primary key,
  group_id   uuid not null references coach_group(id) on delete cascade,
  client_id  uuid not null references client(id) on delete cascade,
  lift_id    uuid not null references strength_lift(id) on delete cascade,
  phase      text not null check (phase in ('start', 'end')),
  weight_kg  numeric(6,2) not null check (weight_kg > 0 and weight_kg <= 1000),
  reps       smallint not null check (reps between 1 and 10),
  e1rm_kg    numeric(6,1) not null,                                 -- worked out by the trigger below
  formula    text not null,
  tested_on  date not null,
  unique (lift_id, phase)
);

-- the programme's London dates, for the guards
create or replace function shred_window(gid uuid) returns table (starts_on date, ends_on date, formula text) language sql stable
  security definer set search_path = public as $$
  select p.starts_on, p.ends_on, p.e1rm_formula from group_programme p where p.group_id = gid
$$;

create or replace function strength_lift_guard() returns trigger language plpgsql as $$
declare w record; today date := (now() at time zone 'Europe/London')::date; gid uuid := coalesce(new.group_id, old.group_id);
begin
  if app_role() = 'client' then
    select * into w from shred_window(gid);
    if w.starts_on is null or today < w.starts_on or today > w.starts_on + 6 then
      raise exception 'your lifts are picked in week 1 and locked after' using errcode = 'check_violation';
    end if;
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists strength_lift_guard on strength_lift;
create trigger strength_lift_guard before insert or update or delete on strength_lift for each row execute function strength_lift_guard();

create or replace function strength_result_guard() returns trigger language plpgsql as $$
declare w record; today date := (now() at time zone 'Europe/London')::date;
begin
  select * into w from shred_window(new.group_id);
  if w.starts_on is null then raise exception 'not a programme group' using errcode = 'check_violation'; end if;
  if app_role() = 'client' then
    if new.phase = 'start' and (today < w.starts_on or today > w.starts_on + 6) then
      raise exception 'the first test is in week 1' using errcode = 'check_violation';
    end if;
    if new.phase = 'end' and (today < w.ends_on - 6 or today > w.ends_on) then
      raise exception 'the re-test is in week 8' using errcode = 'check_violation';
    end if;
  end if;
  if not exists (select 1 from strength_lift l where l.id = new.lift_id and l.client_id = new.client_id and l.group_id = new.group_id) then
    raise exception 'that isn''t one of your lifts' using errcode = 'check_violation';
  end if;
  new.formula := w.formula;
  new.e1rm_kg := case
    when new.reps = 1 then round(new.weight_kg, 1)
    when w.formula = 'brzycki' then round(new.weight_kg * 36 / (37 - new.reps), 1)
    else round(new.weight_kg * (1 + new.reps / 30.0), 1)
  end;
  new.tested_on := today;
  return new;
end $$;
drop trigger if exists strength_result_guard on strength_result;
create trigger strength_result_guard before insert or update on strength_result for each row execute function strength_result_guard();

-- ───────────── the leaderboard ─────────────
-- Returns each person who has finished (every lift tested at the start and at the end) as a percentage
-- improvement and nothing else: no client id, no loads, no lift names. The name shows only for people
-- who opted in. `who` is an opaque number, stable for the group.
create or replace function group_strength_rows(gid uuid) returns table (who int, pct numeric, display_name text, is_me boolean)
  language sql stable security definer set search_path = public as $$
  with allowed as (
    select 1 where (app_role() = 'client' and i_am_in_group(gid))
                or (app_role() = 'coach' and exists (select 1 from coach_group g where g.id = gid and g.coach_id = app_user_id()))
  ), per_lift as (
    select l.client_id, l.id lift_id,
           max(r.e1rm_kg) filter (where r.phase = 'start') s, max(r.e1rm_kg) filter (where r.phase = 'end') e
    from strength_lift l left join strength_result r on r.lift_id = l.id
    where l.group_id = gid and exists (select 1 from allowed)
    group by l.client_id, l.id
  ), per_client as (
    select client_id, count(*) n, count(*) filter (where s is not null and e is not null and s > 0) done,
           avg((e / s - 1) * 100) filter (where s is not null and e is not null and s > 0) pct
    from per_lift group by client_id
  )
  select (row_number() over (order by md5(pc.client_id::text || gid::text)))::int,
         round(pc.pct, 1),
         case when coalesce(pf.leaderboard_named, false) then cl.preferred_name end,
         (cl.user_id = app_user_id())
  from per_client pc join client cl on cl.id = pc.client_id
  left join group_member_pref pf on pf.group_id = gid and pf.client_id = pc.client_id
  where pc.n >= 2 and pc.done = pc.n
$$;

-- ───────────── the nudges (Rhys only; members never read them) ─────────────
create table if not exists group_nudge (
  group_id    uuid not null references coach_group(id) on delete cascade,
  kind        text not null check (kind in ('start', 'stopped', 'retest7', 'retest8', 'finish')),
  enabled     boolean not null default true,
  title       text not null check (length(title) between 1 and 60),
  body        text not null check (length(body) between 1 and 200),
  hour        smallint not null default 9 check (hour between 7 and 20),
  gap_days    smallint not null default 2 check (gap_days between 1 and 14),      -- 'stopped': days without tracking
  repeat_days smallint not null default 3 check (repeat_days between 1 and 14),   -- 'stopped': days before another
  primary key (group_id, kind)
);

-- ───────────── row level security ─────────────
grant select, insert, update, delete on group_member_pref, strength_lift, strength_result, group_nudge to app_rw;

alter table group_member_pref enable row level security; alter table group_member_pref force row level security;
drop policy if exists gmp_coach on group_member_pref;
create policy gmp_coach on group_member_pref
  using (exists (select 1 from coach_group g where g.id = group_id and is_my_coach_row(g.coach_id)) and can_access_client(client_id))
  with check (exists (select 1 from coach_group g where g.id = group_id and is_my_coach_row(g.coach_id)) and can_access_client(client_id));
drop policy if exists gmp_own on group_member_pref;
create policy gmp_own on group_member_pref
  using (app_role() = 'client' and exists (select 1 from client c where c.id = client_id and c.user_id = app_user_id()) and i_am_in_group(group_id))
  with check (app_role() = 'client' and exists (select 1 from client c where c.id = client_id and c.user_id = app_user_id()) and i_am_in_group(group_id));

alter table strength_lift enable row level security; alter table strength_lift force row level security;
drop policy if exists sl_coach_read on strength_lift;
create policy sl_coach_read on strength_lift for select using (app_role() = 'coach' and can_access_client(client_id));
drop policy if exists sl_own on strength_lift;
create policy sl_own on strength_lift
  using (app_role() = 'client' and exists (select 1 from client c where c.id = client_id and c.user_id = app_user_id()) and i_am_in_group(group_id))
  with check (app_role() = 'client' and exists (select 1 from client c where c.id = client_id and c.user_id = app_user_id()) and i_am_in_group(group_id));

alter table strength_result enable row level security; alter table strength_result force row level security;
drop policy if exists sr_coach_read on strength_result;
create policy sr_coach_read on strength_result for select using (app_role() = 'coach' and can_access_client(client_id));
drop policy if exists sr_own on strength_result;
create policy sr_own on strength_result
  using (app_role() = 'client' and exists (select 1 from client c where c.id = client_id and c.user_id = app_user_id()) and i_am_in_group(group_id))
  with check (app_role() = 'client' and exists (select 1 from client c where c.id = client_id and c.user_id = app_user_id()) and i_am_in_group(group_id));

alter table group_nudge enable row level security; alter table group_nudge force row level security;
drop policy if exists gn_coach on group_nudge;
create policy gn_coach on group_nudge
  using (exists (select 1 from coach_group g where g.id = group_id and is_my_coach_row(g.coach_id)))
  with check (exists (select 1 from coach_group g where g.id = group_id and is_my_coach_row(g.coach_id)));

-- ───────────── at most 2 scheduled notifications a day, group nudges included ─────────────
create or replace function record_notification(cid uuid, k text, key text, t text, b text, ch text)
returns uuid language plpgsql volatile security definer set search_path = public as $$
declare uid uuid; nid uuid := gen_random_uuid();
begin
  if app_role() <> 'coach' then return null; end if;
  if cid is null then uid := app_user_id();
  else select c.user_id into uid from client c where c.id = cid and c.coach_id = app_user_id() and c.user_id is not null;
  end if;
  if uid is null then return null; end if;
  if cid is not null and (k in ('checkin_eve', 'checkin_day', 'checkin_late', 'session_morning', 'habits_evening', 'onboarding_nudge') or k like 'gn\_%') then
    perform pg_advisory_xact_lock(hashtext('rdh.remind'), hashtext(cid::text));
    if (select count(distinct n.kind) from notification n
         where n.client_id = cid
           and (n.kind in ('checkin_eve', 'checkin_day', 'checkin_late', 'session_morning', 'habits_evening', 'onboarding_nudge') or n.kind like 'gn\_%')
           and right(n.dedupe_key, 10) = right(key, 10) and n.kind <> k) >= 2 then
      return null;
    end if;
  end if;
  insert into notification (id, user_id, client_id, kind, dedupe_key, title, body, channel)
  values (nid, uid, cid, k, key, left(t, 60), left(b, 200), ch)
  on conflict (dedupe_key) do nothing;
  if not found then return null; end if;
  return nid;
end $$;
