-- Who did what: a switch for each kind of client activity Rhys can be buzzed about, and one for
-- private previews. Widens the automation kind check the way 0036 did, keeping whatever's there.
-- 'auto_rhys' is the client-side switch for automatic messages (0052).
do $$
declare
  def text;
  have text[];
  want text[] := array['coach_habits','coach_measure','coach_food','coach_checkin','coach_pr','coach_cardio','coach_daily','coach_private','auto_rhys'];
begin
  select pg_get_constraintdef(oid) into def from pg_constraint
   where conname = 'automation_kind_check' and conrelid = 'automation'::regclass;
  if def is null then return; end if;
  select coalesce(array_agg(m[1]), '{}') into have
    from regexp_matches(def, '''([a-z_]+)''::text', 'g') as m;
  if want <@ have then return; end if;
  alter table automation drop constraint automation_kind_check;
  execute 'alter table automation add constraint automation_kind_check check (kind in ('
    || (select string_agg(quote_literal(k), ', ' order by k) from (select unnest(have) union select unnest(want)) as x(k)) || '))';
end $$;

-- Food is grouped on the lock screen by asking when their last food row went in.
create index if not exists notification_coach_kind on notification (user_id, kind, sent_at desc) where client_id is null;
