-- Rhys hears when a client finishes a workout: a new coach automation, on by default.
-- Widen the automation kind check the same way 0034 did, keeping whatever's there.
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
  if 'coach_session_done' = any(have) then return; end if;
  alter table automation drop constraint automation_kind_check;
  execute 'alter table automation add constraint automation_kind_check check (kind in ('
    || (select string_agg(quote_literal(k), ', ' order by k) from unnest(have || array['coach_session_done']) as k) || '))';
end $$;
