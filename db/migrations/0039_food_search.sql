-- Food search, Copy yesterday and saved meals.
--
-- 1. An entry can now come from a UK CoFID food as well as a scanned packet. source 'cofid' keeps the
--    CoFID food code in source_ref (e.g. '18-290'); 'off' keeps the barcode, as before. Either way the
--    row is whole: name, amount, unit, source and ref, or none of them. A 'cofid' row has to name a
--    real CoFID food in the food table.
-- 2. saved_meal: a client's own list of things to add again in one tap. The client reads and writes
--    their own; Rhys can read his clients' (like nutrition_entry). At most 30 each, 20 things in each.
--    Items keep which food and how much, never numbers for a sourced food (the server works them out
--    again from the source every time); typed items keep the client's own typed numbers.

alter table nutrition_entry drop constraint if exists nutrition_entry_source_check;
alter table nutrition_entry drop constraint if exists nutrition_entry_source_ref_check;
alter table nutrition_entry add constraint nutrition_entry_source_known check (source is null or source in ('off', 'cofid'));
alter table nutrition_entry add constraint nutrition_entry_source_ref_shape check (
  source_ref is null
  or (source = 'off' and source_ref ~ '^[0-9]{8,14}$')
  or (source = 'cofid' and source_ref ~ '^[0-9]{2}-[0-9]{3,4}$')
);
-- nutrition_entry_source_whole (0037) still holds: all five set, on a macros row, or none.

-- a 'cofid' row must be a CoFID food that exists. Runs as the caller; CoFID rows are readable by every client.
create or replace function nutrition_entry_cofid_known() returns trigger language plpgsql as $$
begin
  if new.source = 'cofid' and not exists (
    select 1 from food where coach_id is null and source = 'CoFID 2021' and source_ref = new.source_ref) then
    raise exception 'unknown CoFID food %', new.source_ref using errcode = 'check_violation';
  end if;
  return new;
end $$;
drop trigger if exists nutrition_entry_cofid_known on nutrition_entry;
create trigger nutrition_entry_cofid_known before insert on nutrition_entry
  for each row execute function nutrition_entry_cofid_known();

create index if not exists nutrition_entry_sourced on nutrition_entry (client_id, created_at desc) where source is not null;

-- each item: {"source":"off"|"cofid","ref","amount","name","unit"} or {"kind":"macros","proteinG","carbsG","fatG"} or {"kind":"kcal","kcal"}
create or replace function saved_meal_items_ok(items jsonb) returns boolean language sql immutable as $$
  select jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 1 and 20
     and not exists (
       select 1 from jsonb_array_elements(items) i
        where not (
          case
            when i ? 'source' then
              coalesce((i->>'source' = 'off' and i->>'ref' ~ '^[0-9]{8,14}$')
                    or (i->>'source' = 'cofid' and i->>'ref' ~ '^[0-9]{2}-[0-9]{3,4}$'), false)
              and jsonb_typeof(i->'amount') = 'number' and (i->>'amount')::numeric between 1 and 2000
              and coalesce(length(i->>'name') between 1 and 120, false)
              and coalesce(i->>'unit' in ('g', 'ml'), false)
            when i->>'kind' = 'macros' then
              coalesce((i->>'proteinG')::numeric between 0 and 2000 and (i->>'carbsG')::numeric between 0 and 2000
                and (i->>'fatG')::numeric between 0 and 2000, false)
            when i->>'kind' = 'kcal' then coalesce((i->>'kcal')::numeric between 1 and 10000, false)
            else false
          end))
$$;

create table if not exists saved_meal (
  id          uuid primary key,
  client_id   uuid not null references client(id),
  name        text not null check (length(trim(name)) between 1 and 40),
  items       jsonb not null check (saved_meal_items_ok(items)),
  created_at  timestamptz not null default now()
);
create index if not exists saved_meal_client on saved_meal (client_id, created_at);

alter table saved_meal enable row level security;   alter table saved_meal force row level security;
drop policy if exists sm_client on saved_meal;
create policy sm_client on saved_meal using (app_role() = 'client' and can_access_client(client_id))
  with check (app_role() = 'client' and can_access_client(client_id));
drop policy if exists sm_coach_read on saved_meal;
create policy sm_coach_read on saved_meal for select using (app_role() = 'coach' and can_access_client(client_id));
-- save, use and remove; no edits
revoke update on saved_meal from app_rw;

-- at most 30 a client. One save at a time per client, so two at once can't both squeeze in.
create or replace function saved_meal_cap() returns trigger language plpgsql as $$
begin
  perform pg_advisory_xact_lock(hashtext('rdh.saved_meal'), hashtext(new.client_id::text));
  if (select count(*) from saved_meal where client_id = new.client_id) >= 30 then
    raise exception 'saved meal limit' using errcode = 'check_violation';
  end if;
  return new;
end $$;
drop trigger if exists saved_meal_cap on saved_meal;
create trigger saved_meal_cap before insert on saved_meal for each row execute function saved_meal_cap();
