-- Bringing clients across from another app. Rhys can only read body_metric (clients log their own),
-- so a weight from before someone joins goes in through this one function: coach only, his own
-- client, only while they haven't joined yet, a believable kg, and never over a day already there.
create or replace function import_weight(cid uuid, d date, kg numeric)
returns boolean language plpgsql volatile security definer set search_path = public as $$
begin
  if app_role() <> 'coach' then return false; end if;
  if kg is null or kg < 25 or kg > 350 then return false; end if;
  if d is null or d > (now() at time zone 'Europe/London')::date then return false; end if;
  if not exists (select 1 from client c where c.id = cid and c.coach_id = app_user_id() and c.user_id is null) then return false; end if;
  insert into body_metric (client_id, day, weight_kg) values (cid, d, round(kg, 2))
  on conflict (client_id, day) do nothing;
  return found;
end $$;
