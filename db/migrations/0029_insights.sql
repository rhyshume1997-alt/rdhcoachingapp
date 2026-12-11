-- Numbers (/rhys/insights): Rhys's business and coaching dashboard. Everything on it is worked out
-- fresh from the logs each time it's opened; the only things kept here are a reliable date for when
-- someone left, a record of status changes (so leaving, pausing and coming back can be counted later)
-- and the monthly price Rhys sets per tier for the revenue estimate. All coach only: clients have no
-- policy on any of it, so a client can't read when anyone left, or what anyone pays.

-- 1. When a client left. Leaving is status 'archived'; archived_at is cleared if Rhys brings them
-- back, and nothing else said what day it was. Set by Postgres when the status changes, never by
-- the app: the London date they became archived, cleared if they come back.
alter table client add column if not exists ended_on date;
create or replace function client_ended_on() returns trigger language plpgsql as $$
begin
  if new.status = 'archived' then
    if tg_op = 'INSERT' then
      new.ended_on := coalesce(new.ended_on, (now() at time zone 'Europe/London')::date);
    elsif old.status <> 'archived' then
      new.ended_on := (now() at time zone 'Europe/London')::date;
    else
      new.ended_on := coalesce(old.ended_on, (now() at time zone 'Europe/London')::date);
    end if;
  else
    new.ended_on := null;
  end if;
  return new;
end $$;
drop trigger if exists client_ended_on on client;
create trigger client_ended_on before insert or update of status on client for each row execute function client_ended_on();

-- Clients already archived: the best evidence of the day they went, in this order: the end of a paid
-- period they gave notice on (if it's passed), the day Rhys archived them (archived_at), the last
-- time Rhys changed their status (audit_log), and failing all that the day they were added.
update client cl set ended_on = coalesce(
    (select s.ends_on from subscription_mirror s where s.client_id = cl.id and s.status in ('ending', 'ended')
       and s.ends_on <= (now() at time zone 'Europe/London')::date),
    (cl.archived_at at time zone 'Europe/London')::date,
    (select (max(a.at) at time zone 'Europe/London')::date from audit_log a
      where a.client_id = cl.id and a.action = 'client.update' and a.target like '%status%'),
    (cl.created_at at time zone 'Europe/London')::date)
 where cl.status = 'archived' and cl.ended_on is null;

-- 2. Every status change, kept by Postgres (insert and status updates only). Lets Numbers count
-- pauses that turned into leaving, and past clients who came back. Coach read only; nobody writes it
-- but the trigger, so it can't be edited after the fact.
create table if not exists client_status_change (
  id            bigint generated always as identity primary key,
  client_id     uuid not null references client(id) on delete cascade,
  coach_id      uuid not null references coach(user_id),
  from_status   client_status,            -- null for a new client, or when it was filled in from older rows
  to_status     client_status not null,
  at            timestamptz not null default now(),
  backfilled    boolean not null default false
);
create index if not exists client_status_change_client on client_status_change (client_id, at);
alter table client_status_change enable row level security;
alter table client_status_change force row level security;
drop policy if exists csc_coach_read on client_status_change;
create policy csc_coach_read on client_status_change for select
  using (app_role() = 'coach' and coach_id = app_user_id() and can_access_client(client_id));
grant select on client_status_change to app_rw;

-- security definer: app_rw has no insert grant, so only this trigger writes the history
create or replace function client_status_logged() returns trigger language plpgsql
  security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    insert into client_status_change (client_id, coach_id, from_status, to_status)
    values (new.id, new.coach_id, case when tg_op = 'UPDATE' then old.status end, new.status);
  end if;
  return null;
end $$;
revoke all on function client_status_logged() from public;
drop trigger if exists client_status_logged on client;
create trigger client_status_logged after insert or update of status on client for each row execute function client_status_logged();

-- What's known about clients from before this: when they're archived, and when they were paused.
-- The status before is unknown, so these don't count as a pause that turned into leaving.
insert into client_status_change (client_id, coach_id, from_status, to_status, at, backfilled)
select cl.id, cl.coach_id, null, 'archived', coalesce(cl.archived_at, (cl.ended_on + time '12:00') at time zone 'Europe/London'), true
  from client cl where cl.status = 'archived'
   and not exists (select 1 from client_status_change x where x.client_id = cl.id);
insert into client_status_change (client_id, coach_id, from_status, to_status, at, backfilled)
select cl.id, cl.coach_id, null, 'paused', coalesce(cl.paused_at, cl.created_at), true
  from client cl where cl.status = 'paused'
   and not exists (select 1 from client_status_change x where x.client_id = cl.id);

-- 3. Rhys's monthly price per tier, for "Estimate from your tier prices". Payments happen outside the
-- app (Stripe or WhatsApp): this is a number Rhys types in, never a charge, a card or a bank detail.
create table if not exists tier_price (
  tier_id       uuid primary key references coaching_tier(id) on delete cascade,
  coach_id      uuid not null references coach(user_id),
  monthly_pence int not null check (monthly_pence between 0 and 1000000),
  updated_at    timestamptz not null default now()
);
alter table tier_price enable row level security;
alter table tier_price force row level security;
drop policy if exists tp_coach on tier_price;
create policy tp_coach on tier_price
  using (is_my_coach_row(coach_id) and owns_tier(tier_id))
  with check (is_my_coach_row(coach_id) and owns_tier(tier_id));
grant select, insert, update, delete on tier_price to app_rw;

-- 4. For the numbers that read sets by session (lifts going up): a plain index on the foreign key.
create index if not exists logged_set_session on logged_set (session_id);

-- 5. The counting behind Numbers. RLS checks each row with can_access_client(), which costs about
-- 17µs a row: fine for a client's own week, far too slow for two years of everyone's logs. So the
-- heavy counts run here instead, as coach-only functions that apply the same rule once (the caller
-- is a coach, and the client is theirs: client.coach_id = app_user_id()) and hand back counts per
-- week or month, never rows of anyone's logs. Anyone else, clients included, gets nothing back.
create or replace function insights_mine() returns setof uuid language sql stable parallel restricted
  security definer set search_path = public as $$
  select id from client where app_role() = 'coach' and coach_id = app_user_id()
$$;

-- Finished sessions, ticked habits and days with food logged, per client per week (Monday). Weeks are
-- counted as whole days since a Monday (2000-01-03), which is far cheaper than date_trunc on every row.
-- Counted for everyone first, then only the caller's clients are handed back.
create or replace function insights_weekly(since date)
  returns table (client_id uuid, kind text, w text, k text, n int) language sql stable
  security definer set search_path = public set work_mem = '32MB' set jit = off as $$
  with weeks as (
    select array_agg((d::date)::timestamp at time zone 'Europe/London' order by d) b
      from generate_series(date '2000-01-03' + ((since - date '2000-01-03') / 7) * 7, current_date + 7, interval '7 days') d),
  counted as materialized (
    select s.client_id, 's' kind, (select date '2000-01-03' + ((since - date '2000-01-03') / 7) * 7) + 7 * (width_bucket(s.started_at, (select b from weeks)) - 1) d, null k, count(*)::int n
      from workout_session s where s.status = 'finished' and s.started_at >= (select b[1] from weeks) group by 1, 3
    union all
    select h.client_id, 'h', date '2000-01-03' + ((h.day - date '2000-01-03') / 7) * 7, h.habit_key, count(*)::int
      from habit_log h where h.done and h.day >= since group by 1, 3, 4
    union all
    -- a day counts as logged if anything was entered; what was eaten isn't read
    select f.client_id, 'f', date '2000-01-03' + ((f.day - date '2000-01-03') / 7) * 7, null, count(*)::int
      from nutrition_log f where f.day >= since
       and (f.protein_g is not null or f.carbs_g is not null or f.fat_g is not null or f.kcal is not null) group by 1, 3)
  select c.client_id, c.kind, to_char(c.d, 'YYYY-MM-DD'), c.k, c.n from counted c where c.client_id in (select insights_mine())
$$;

-- Sent check-ins: dates, reply time, what the reply carried, and only the answers asked for (the
-- scale questions the at-risk rules read). Never photos, never a weight.
create or replace function insights_checkins(since date, keys text[])
  returns table (client_id uuid, due_on text, sent_on text, submitted_at text, replied_at text, loom boolean, numbers boolean, photos boolean, answers jsonb)
  language sql stable security definer set search_path = public set jit = off as $$
  select k.client_id, to_char(k.due_on, 'YYYY-MM-DD'), to_char((k.submitted_at at time zone 'Europe/London')::date, 'YYYY-MM-DD'),
         to_char(k.submitted_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
         case when k.coach_reply is not null then to_char(coalesce(k.reviewed_at, k.submitted_at), 'YYYY-MM-DD"T"HH24:MI:SS"Z"') end,
         coalesce(k.reply_extras ? 'loom', false), coalesce(k.reply_extras ? 'numbers', false), coalesce(k.reply_extras ? 'photos', false),
         (select jsonb_object_agg(e.key, e.value) from jsonb_each(k.answers) e where e.key = any(keys) and jsonb_typeof(e.value) in ('number', 'string'))
    from checkin k
   where k.status = 'submitted' and k.submitted_at >= since - 1 and k.client_id in (select id from insights_mine() id)
$$;

-- One pass over every logged set, for two numbers:
--  * Lifts going up, per client: of the lifts trained in both the 4 weeks to `today` and the 4 before,
--    how many have a better best by estimated 1RM; and the same for the 4 weeks before that. The
--    checkin-insights rule: warm-ups and technique sets left out, 1 to 12 reps, the exercise done.
--  * PRs per month from `since`: a lift whose best that month (heaviest weight, or best estimated 1RM)
--    beat everything before it. Weighted lifts only, warm-ups and technique sets never count. A lift's
--    first month is never a PR. Everything before `since` is one block, used only as the best to beat.
-- Only sets from finished sessions. Months are found with width_bucket, not date_trunc on every row.
-- Counted for everyone first, then only the caller's clients are used.
create or replace function insights_sets(since date, today date)
  returns table (client_id uuid, mo text, up0 int, of0 int, up1 int, of1 int, prs int) language sql stable
  security definer set search_path = public set work_mem = '32MB' set jit = off as $$
  -- the edges of every month from `since` and of the three 4-week windows, so one width_bucket per set
  -- says both which month it's in and which window
  with edges as (
    select array_agg(t order by t) b from (
      select (d::date)::timestamp at time zone 'Europe/London' t from generate_series(date_trunc('month', since)::date, today + 1, interval '1 month') d
      union
      select (today - k)::timestamp at time zone 'Europe/London' from unnest(array[83, 55, 27, -1]) k) x),
  bucket as (
    select i, date_trunc('month', e.b[i] at time zone 'Europe/London')::date mo,
           case when e.b[i] >= (today + 1)::timestamp at time zone 'Europe/London' then null
                when e.b[i] >= (today - 27)::timestamp at time zone 'Europe/London' then 0
                when e.b[i] >= (today - 55)::timestamp at time zone 'Europe/London' then 1
                when e.b[i] >= (today - 83)::timestamp at time zone 'Europe/London' then 2 end lb
      from edges e, generate_subscripts(e.b, 1) i),
  g as materialized (
    select l.client_id, l.exercise_id, width_bucket(l.completed_at, (select b from edges)) i,
           max(l.load_kg::float8) filter (where pr) top,
           max(l.load_kg::float8 * case when l.reps = 1 then 1 else 1 + l.reps / 30.0::float8 end) filter (where pr) e1,
           max(l.load_kg::float8 * case when l.reps = 1 then 1 else 1 + l.reps / 30.0::float8 end) filter (where l.type in ('working', 'top', 'backoff', 'amrap') and l.reps <= 12) le
      from (select l.*, l.type not in ('warmup', 'restpause', 'cluster', 'drop', 'myorep')
                   and l.exercise_id = any (array(select x.id from exercise x where x.loading not in ('bodyweight', 'assisted'))) pr
              from logged_set l
             where l.completed_at is not null and l.reps > 0 and l.load_kg > 0
               and not (l.session_id = any (array(select s.id from workout_session s where s.status <> 'finished')))) l
     group by 1, 2, 3),
  -- bucket 0 is everything before `since`: only ever the best to beat
  mine as (select g.*, k.mo, k.lb from g left join bucket k on k.i = g.i where g.client_id in (select insights_mine())),
  lift as (
    select client_id, exercise_id, max(le) filter (where lb = 0) n0, max(le) filter (where lb = 1) w0, max(le) filter (where lb = 2) w1
      from mine where lb is not null group by 1, 2),
  pm as (select client_id, exercise_id, mo, max(top) top, max(e1) e1 from mine where top is not null group by 1, 2, 3),
  pw as (
    select mo, top, e1, max(top) over q prev_top, max(e1) over q prev_e1 from pm
    window q as (partition by client_id, exercise_id order by mo nulls first rows between unbounded preceding and 1 preceding))
  select x.client_id, null, (count(*) filter (where n0 > w0 + 1e-9))::int, (count(*) filter (where n0 is not null and w0 is not null))::int,
         (count(*) filter (where w0 > w1 + 1e-9))::int, (count(*) filter (where w0 is not null and w1 is not null))::int, null::int
    from lift x group by x.client_id
  union all
  select null, to_char(pw.mo, 'YYYY-MM'), null, null, null, null, count(*)::int
    from pw where pw.mo is not null and pw.prev_top is not null and (pw.top > pw.prev_top or pw.e1 > pw.prev_e1 + 1e-9) group by pw.mo
$$;

-- Lift goals hit: the day of the first working set at the goal's weight for its reps, on or after the
-- day it was agreed (the Proof page's rule), or the day it was marked hit.
create or replace function insights_goal_hits()
  returns table (hit text) language sql stable
  security definer set search_path = public set jit = off as $$
  select to_char(coalesce((g.hit_at at time zone 'Europe/London')::date, h.d), 'YYYY-MM-DD')
    from client_goal g
    left join lateral (
      select min((l.completed_at at time zone 'Europe/London')::date) d
        from logged_set l join workout_session ws on ws.id = l.session_id and ws.status = 'finished'
        join exercise x on x.id = l.exercise_id and x.loading not in ('bodyweight', 'assisted')
       where g.kind = 'lift' and l.client_id = g.client_id and l.exercise_id = g.exercise_id
         and l.completed_at >= ((g.set_at at time zone 'Europe/London')::date)::timestamp at time zone 'Europe/London'
         and l.load_kg >= g.target_kg and l.reps >= g.reps and l.type not in ('warmup', 'restpause', 'cluster', 'drop', 'myorep')) h on true
   where g.status = 'agreed' and g.archived_at is null and g.client_id in (select id from insights_mine() id)
$$;

revoke all on function insights_mine(), insights_weekly(date), insights_checkins(date, text[]), insights_sets(date, date), insights_goal_hits() from public;
grant execute on function insights_mine(), insights_weekly(date), insights_checkins(date, text[]), insights_sets(date, date), insights_goal_hits() to app_rw;
