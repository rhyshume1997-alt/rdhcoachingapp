-- Moving up: Rhys's tiers are one ladder in his order (coaching_tier.sort). A client earns the next
-- tier by meeting Rhys's rules (src/domain/coaching/tier-ladder.ts). Once a day the app checks, moves
-- anyone who's ready up one tier and tells Rhys. Rhys can move anyone up or down by hand.
--
-- Whether someone's ready is worked out from their logs every time and never stored. What's kept:
--   tier_ladder_setting  Rhys's numbers, his adherence questions per tier, and the on/off switch
--                        (on when there's no row). Coach only: clients have no policy on it.
--   client.tier_since    when they reached the tier they're on. Set by Postgres whenever the tier
--                        changes, never by the app.
--   client.tier_understood_at  Rhys's "Understands this level" tick. Cleared when the tier changes.
--   client_tier_move     every tier change, written only by the trigger: from, to, when, who (auto
--                        or coach) and the rule lines it passed. Rhys reads his own clients'; a
--                        client reads only their own, for the one line on Today.
--   tier_ladder_check    the London day each client was last checked, so the daily check runs once.

-- ───────────────────────── 1. Rhys's settings ─────────────────────────
create table if not exists tier_ladder_setting (
  coach_id    uuid primary key references coach(user_id),
  enabled     boolean not null default true,
  -- {weeksOnTier, checkinsPct, checkinsOf, ..., picks: {tierId: {daily: [ids], checkin: [ids]}}}
  rules       jsonb not null default '{}' check (jsonb_typeof(rules) = 'object' and length(rules::text) < 40000),
  updated_at  timestamptz not null default now()
);
alter table tier_ladder_setting enable row level security;  alter table tier_ladder_setting force row level security;
drop policy if exists tls_coach on tier_ladder_setting;
create policy tls_coach on tier_ladder_setting using (is_my_coach_row(coach_id)) with check (is_my_coach_row(coach_id));
grant select, insert, update on tier_ladder_setting to app_rw;

-- ───────────────────────── 2. when they reached their tier, and the tick ─────────────────────────
alter table client add column if not exists tier_since timestamptz;
alter table client add column if not exists tier_understood_at timestamptz;
-- Clients already here: nothing says when they reached their tier, so the safest guess is the
-- latest one we have: the day they joined the app, else the day they started, else now.
update client cl set tier_since = coalesce(
    (select min(i.used_at) from client_invite i where i.client_id = cl.id),
    case when cl.user_id is not null then (select u.created_at from app_user u where u.id = cl.user_id) end,
    (cl.started_on + time '12:00') at time zone 'Europe/London',
    now())
 where cl.tier_since is null;
alter table client alter column tier_since set default now();
alter table client alter column tier_since set not null;

-- A new tier means a fresh start: the time on it counts from now and the tick comes off.
create or replace function client_tier_reset() returns trigger language plpgsql as $$
begin
  if new.tier_id is distinct from old.tier_id then
    new.tier_since := now();
    new.tier_understood_at := null;
  elsif new.tier_since is distinct from old.tier_since and app_role() in ('coach', 'client') then
    new.tier_since := old.tier_since;   -- the app never sets it: only a tier change moves it
  end if;
  return new;
end $$;
drop trigger if exists client_tier_reset on client;
create trigger client_tier_reset before update on client for each row execute function client_tier_reset();

-- ───────────────────────── 3. the moves ─────────────────────────
create table if not exists client_tier_move (
  id             uuid primary key default gen_random_uuid(),
  client_id      uuid not null references client(id) on delete cascade,
  coach_id       uuid not null references coach(user_id),
  from_tier_id   uuid references coaching_tier(id),
  to_tier_id     uuid not null references coaching_tier(id),
  to_tier_name   text not null,                                  -- as it was called then: the client can't read coaching_tier
  direction      text not null check (direction in ('up', 'down', 'set')),
  how            text not null check (how in ('auto', 'coach')),
  reasons        jsonb not null default '[]' check (jsonb_typeof(reasons) = 'array' and length(reasons::text) < 4000),
  moved_at       timestamptz not null default now(),
  moved_on       date not null default (now() at time zone 'Europe/London')::date,
  coach_seen_at  timestamptz,                                    -- Rhys has seen it on Today
  client_seen_at timestamptz                                     -- the client has seen the line on Today
);
create index if not exists client_tier_move_client on client_tier_move (client_id, moved_at desc);
-- the backstop for "once a day": never two moves up on their own for one person on one day
create unique index if not exists client_tier_move_auto_daily on client_tier_move (client_id, moved_on) where how = 'auto';
alter table client_tier_move enable row level security;  alter table client_tier_move force row level security;
drop policy if exists ctm_coach_read on client_tier_move;
create policy ctm_coach_read on client_tier_move for select using (app_role() = 'coach' and coach_id = app_user_id() and can_access_client(client_id));
drop policy if exists ctm_coach_seen on client_tier_move;
create policy ctm_coach_seen on client_tier_move for update using (app_role() = 'coach' and coach_id = app_user_id() and can_access_client(client_id))
  with check (app_role() = 'coach' and coach_id = app_user_id() and can_access_client(client_id));
drop policy if exists ctm_client_read on client_tier_move;
create policy ctm_client_read on client_tier_move for select using (app_role() = 'client' and can_access_client(client_id));
drop policy if exists ctm_client_seen on client_tier_move;
create policy ctm_client_seen on client_tier_move for update using (app_role() = 'client' and can_access_client(client_id))
  with check (app_role() = 'client' and can_access_client(client_id));
-- no insert or delete for app_rw: only the trigger below writes moves. Updates are the two "seen"
-- stamps. (0002 grants app_rw everything on new tables by default, so take it back first.)
revoke insert, update, delete, truncate on client_tier_move from app_rw;
grant select on client_tier_move to app_rw;
grant update (coach_seen_at, client_seen_at) on client_tier_move to app_rw;

-- Rhys stamps only his "seen", a client only theirs, and only once.
create or replace function client_tier_move_seen() returns trigger language plpgsql as $$
begin
  if app_role() = 'coach' then
    if new.client_seen_at is distinct from old.client_seen_at then raise exception 'only the client marks that seen'; end if;
    new.coach_seen_at := coalesce(old.coach_seen_at, now());
  elsif app_role() = 'client' then
    if new.coach_seen_at is distinct from old.coach_seen_at then raise exception 'only Rhys marks that seen'; end if;
    new.client_seen_at := coalesce(old.client_seen_at, now());
  end if;
  return new;
end $$;
drop trigger if exists client_tier_move_seen on client_tier_move;
create trigger client_tier_move_seen before update on client_tier_move for each row execute function client_tier_move_seen();

-- Every tier change is logged here, however it happened (the ladder, Move up or down on their page,
-- the tier picker, Questions & habits). ladder_move() says who and why through two settings that
-- only last for its own statement; anything else is Rhys by hand.
create or replace function client_tier_logged() returns trigger language plpgsql
  security definer set search_path = public as $$
declare
  how text := coalesce(nullif(current_setting('rdh.tier_move_how', true), ''), 'coach');
  why jsonb := coalesce(nullif(current_setting('rdh.tier_move_reasons', true), '')::jsonb, '[]'::jsonb);
  dir text := 'set';
  f coaching_tier; t coaching_tier;
begin
  if new.tier_id is null or new.tier_id is not distinct from old.tier_id then return null; end if;
  select * into t from coaching_tier where id = new.tier_id;
  select * into f from coaching_tier where id = old.tier_id;
  if f.id is not null then
    dir := case when (t.sort, t.name, t.id::text) > (f.sort, f.name, f.id::text) then 'up' else 'down' end;
  end if;
  insert into client_tier_move (client_id, coach_id, from_tier_id, to_tier_id, to_tier_name, direction, how, reasons, coach_seen_at)
  values (new.id, new.coach_id, old.tier_id, new.tier_id, t.name, dir, how, why,
          case when how = 'coach' then now() end);   -- Rhys did it, so there's nothing to tell him
  return null;
end $$;
revoke all on function client_tier_logged() from public;
drop trigger if exists client_tier_logged on client;
create trigger client_tier_logged after update of tier_id on client for each row execute function client_tier_logged();

-- ───────────────────────── 4. one move, one step ─────────────────────────
-- Moves a client one tier up (dir 1) or down (-1) on their coach's ladder, as the caller: RLS
-- decides whose client it is. Returns the new tier, or null if nothing moved (they'd moved
-- already, there's nowhere to go, or a move on their own isn't allowed today). Never more than one
-- step. A move on their own ('auto') is only ever up, only for someone who's joined, active and
-- ticked, only with the ladder on, and only once a London day.
create or replace function ladder_move(cid uuid, expect_from uuid, dir int, how text, why jsonb)
returns uuid language plpgsql volatile as $$
declare cl client; to_tier uuid;
begin
  if app_role() is distinct from 'coach' then raise exception 'only Rhys moves people between tiers' using errcode = '42501'; end if;
  if dir not in (-1, 1) or how not in ('auto', 'coach') then raise exception 'bad move' using errcode = '22023'; end if;
  select * into cl from client where id = cid for update;
  if not found then return null; end if;
  if cl.tier_id is null or cl.tier_id is distinct from expect_from or cl.status = 'archived' then return null; end if;
  if how = 'auto' then
    if dir <> 1 or cl.user_id is null or cl.status not in ('active', 'onboarding') or cl.tier_understood_at is null then return null; end if;
    if exists (select 1 from tier_ladder_setting s where s.coach_id = cl.coach_id and not s.enabled) then return null; end if;
    if exists (select 1 from client_tier_move m where m.client_id = cid and m.how = 'auto' and m.moved_on = (now() at time zone 'Europe/London')::date) then return null; end if;
  end if;
  with ladder as (
    select t.id, row_number() over (order by t.sort, t.name, t.id::text) r
      from coaching_tier t where t.coach_id = cl.coach_id and t.archived_at is null)
  select b.id into to_tier from ladder a join ladder b on b.r = a.r + dir where a.id = cl.tier_id;
  if to_tier is null then return null; end if;
  perform set_config('rdh.tier_move_how', how, true), set_config('rdh.tier_move_reasons', coalesce(why, '[]'::jsonb)::text, true);
  update client set tier_id = to_tier where id = cid;
  perform set_config('rdh.tier_move_how', '', true), set_config('rdh.tier_move_reasons', '', true);
  return to_tier;
end $$;
grant execute on function ladder_move(uuid, uuid, int, text, jsonb) to app_rw;

-- ───────────────────────── 5. the daily check ─────────────────────────
create table if not exists tier_ladder_check (
  client_id   uuid primary key references client(id) on delete cascade,
  coach_id    uuid not null references coach(user_id),
  checked_on  date not null
);
alter table tier_ladder_check enable row level security;  alter table tier_ladder_check force row level security;
drop policy if exists tlc_coach on tier_ladder_check;
create policy tlc_coach on tier_ladder_check using (is_my_coach_row(coach_id) and can_access_client(client_id))
  with check (is_my_coach_row(coach_id) and can_access_client(client_id));
grant select, insert, update on tier_ladder_check to app_rw;

-- the note Rhys gets when someone moves up on their own
do $$
declare
  def text;
  have text[];
begin
  select pg_get_constraintdef(oid) into def from pg_constraint
   where conname = 'automation_kind_check' and conrelid = 'automation'::regclass;
  if def is null then return; end if;
  select coalesce(array_agg(m[1]), '{}') into have
    from regexp_matches(def, '''([a-z_]+)''::text', 'g') as m;
  if 'coach_moved_up' = any(have) then return; end if;
  alter table automation drop constraint automation_kind_check;
  execute 'alter table automation add constraint automation_kind_check check (kind in ('
    || (select string_agg(quote_literal(k), ', ' order by k) from unnest(have || array['coach_moved_up']) as k) || '))';
end $$;
