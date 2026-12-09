-- Reminders in live mode. Rhys's automation rows were already here; this adds what sending needs.

-- The days a client usually trains (1 = Monday). Training-day reminders only go on these days,
-- so a rest day never gets one. Empty means no training-day reminders at all.
alter table notification_pref add column if not exists training_days int[] not null default '{}'
  check (training_days <@ array[1,2,3,4,5,6,7]);

-- Clients read their own coach's automation settings, to see what they get and when.
drop policy if exists au_client_read on automation;
create policy au_client_read on automation for select
  using (app_role() = 'client' and coach_id = (select c.coach_id from my_client() c));

-- Rhys can see whether a client has turned on notifications (not the keys).
create or replace function client_has_push(cid uuid) returns boolean language sql stable
  security definer set search_path = public as $$
  select app_role() = 'coach' and exists (
    select 1 from client c join push_subscription s on s.user_id = c.user_id
     where c.id = cid and c.coach_id = app_user_id())
$$;

-- What the sender writes. It runs as Rhys (role coach), for Rhys's own clients or Rhys:
-- the row goes in once per dedupe key; a repeat returns null and nothing is sent again.
create or replace function record_notification(cid uuid, k text, key text, t text, b text, ch text)
returns uuid language plpgsql volatile security definer set search_path = public as $$
declare uid uuid; nid uuid := gen_random_uuid();
begin
  if app_role() <> 'coach' then return null; end if;
  if cid is null then uid := app_user_id();
  else select c.user_id into uid from client c where c.id = cid and c.coach_id = app_user_id() and c.user_id is not null;
  end if;
  if uid is null then return null; end if;
  insert into notification (id, user_id, client_id, kind, dedupe_key, title, body, channel)
  values (nid, uid, cid, k, key, left(t, 60), left(b, 200), ch)
  on conflict (dedupe_key) do nothing;
  if not found then return null; end if;
  return nid;
end $$;

-- Where to push: the devices of one of Rhys's clients (or Rhys's own, with cid null).
create or replace function push_targets(cid uuid)
returns table (id uuid, endpoint text, p256dh text, auth text) language sql stable
  security definer set search_path = public as $$
  select s.id, s.endpoint, s.p256dh, s.auth from push_subscription s
   where app_role() = 'coach'
     and s.user_id = case when cid is null then app_user_id()
                          else (select c.user_id from client c where c.id = cid and c.coach_id = app_user_id()) end
$$;

-- After a push: remember it worked, or drop a device the push service says is gone.
create or replace function push_result(sid uuid, ok boolean) returns void language sql volatile
  security definer set search_path = public as $$
  with mine as (
    select s.id from push_subscription s
     where s.id = sid and app_role() = 'coach'
       and (s.user_id = app_user_id() or exists (select 1 from client c where c.user_id = s.user_id and c.coach_id = app_user_id()))
  ), upd as (update push_subscription set last_ok_at = now() where ok and id in (select id from mine) returning 1)
  delete from push_subscription where not ok and id in (select id from mine)
$$;

-- The tick runs for each coach; listing them needs no app data.
create or replace function coach_user_ids() returns setof uuid language sql stable
  security definer set search_path = public as $$ select user_id from coach $$;
revoke all on function coach_user_ids() from public;

-- A browser has one push endpoint. If someone else signed in on this browser before, their
-- subscription is dropped so their reminders can't land on this phone; then it's saved as yours.
create or replace function claim_push_endpoint(ep text, k1 text, k2 text) returns void language plpgsql volatile
  security definer set search_path = public as $$
begin
  if app_user_id() is null then return; end if;
  delete from push_subscription where endpoint = ep and user_id <> app_user_id();
  insert into push_subscription (id, user_id, endpoint, p256dh, auth) values (gen_random_uuid(), app_user_id(), ep, k1, k2)
  on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth;
end $$;
