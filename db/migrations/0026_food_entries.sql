-- Food logged as the client goes: each entry is the numbers they typed (grams of protein, carbs and
-- fat, or just calories). No food database, nothing estimated. Calories for macro entries are 4/4/9,
-- worked out on the server. "Copy the day's totals" is one 'total' entry that replaces the day's others.
--
-- nutrition_log stays the day total (Rhys's views, the roadmap and the check-in panel read it). A
-- trigger keeps it in step with the entries, so the two can't drift.

alter table nutrition_log add column if not exists kcal int;

create table nutrition_entry (
  id              uuid primary key,
  client_id       uuid not null references client(id),
  day             date not null,                       -- London date
  kind            text not null check (kind in ('macros', 'kcal', 'total')),
  protein_g       int check (protein_g between 0 and 2000),
  carbs_g         int check (carbs_g between 0 and 2000),
  fat_g           int check (fat_g between 0 and 2000),
  kcal            int not null check (kcal between 0 and 40000),
  created_at      timestamptz not null default now(),
  check (kind <> 'kcal' or (protein_g is null and carbs_g is null and fat_g is null)),
  check (kind = 'kcal' or kcal = coalesce(protein_g, 0) * 4 + coalesce(carbs_g, 0) * 4 + coalesce(fat_g, 0) * 9)
);
create index nutrition_entry_day on nutrition_entry (client_id, day);

alter table nutrition_entry enable row level security;   alter table nutrition_entry force row level security;
-- The client: their own entries, add and remove (no edits; undo is a delete).
create policy ne_client on nutrition_entry using (app_role() = 'client' and can_access_client(client_id))
  with check (app_role() = 'client' and can_access_client(client_id));
-- Rhys: read his own clients'. Nobody else sees them.
create policy ne_coach_read on nutrition_entry for select using (app_role() = 'coach' and can_access_client(client_id));
revoke update on nutrition_entry from app_rw;

-- Keep the day total in step. Runs as the caller, so RLS on nutrition_log still applies.
create function sync_nutrition_day() returns trigger language plpgsql as $$
declare
  cid uuid := coalesce(new.client_id, old.client_id);
  d date := coalesce(new.day, old.day);
begin
  if exists (select 1 from nutrition_entry where client_id = cid and day = d) then
    insert into nutrition_log (client_id, day, protein_g, carbs_g, fat_g, kcal, source, updated_at)
      select cid, d, sum(protein_g), sum(carbs_g), sum(fat_g), sum(kcal), 'entries', now()
        from nutrition_entry where client_id = cid and day = d
    on conflict (client_id, day) do update set protein_g = excluded.protein_g, carbs_g = excluded.carbs_g,
      fat_g = excluded.fat_g, kcal = excluded.kcal, source = 'entries', updated_at = now();
  else
    delete from nutrition_log where client_id = cid and day = d and source = 'entries';
  end if;
  return null;
end $$;

create trigger nutrition_entry_sync after insert or delete on nutrition_entry
  for each row execute function sync_nutrition_day();
