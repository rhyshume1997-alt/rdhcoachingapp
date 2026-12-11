-- Fixes from the pressure test (many clients at once against a test server).
--
-- 1. The food day total could drift from the entries: two adds at once each summed from their own
--    snapshot, so nutrition_log kept whichever finished last. The trigger now takes a lock per
--    client and day first, so the second add waits and then sums with the first one in.
-- 2. Bookings: the weekly limit could be beaten by booking several at once, and two bookings at once
--    could deadlock (the client got an error). book_session() and move_booking() now take one lock
--    per coach before checking anything, so bookings for Rhys go one at a time (it's one diary), and
--    a deadlock or serialisation failure is answered 'taken' instead of an error. Rhys moving a
--    booking takes the same lock (lock_coach_diary()).
-- 3. Each booking counts its moves, so a booking moved back to a time it had before still tells the
--    other side (the notification's dedupe key carries the count).
-- 4. Rhys's Google review link: only a link that opens the review form (g.page/r/…,
--    search.google.com/local/writereview…, maps.app.goo.gl/…), the same rule the app checks
--    (reviewLinkProblem). Links that only fit the old, looser rule are cleared: Rhys pastes his
--    review link again (asks already sent keep their own copy).
-- 5. shows_weight() only answers for a client the caller can see.
-- 6. Team wins: no weight change in kg, lb or pounds, no phone numbers and never the client's name.
-- 7. 'booking_moved' is allowed as an automation kind, ready for Rhys moving a booking to have its
--    own reminder settings.
-- 8. At most 2 scheduled reminders per client per day, checked again when each one is recorded.
-- 9. A client's check-in has to be for a real week: their form's due day, within a week of today.
-- 10. Clients brought across from a spreadsheet keep their full name alongside the first name.

-- ───────────────────────── 1. food day total ─────────────────────────
create or replace function sync_nutrition_day() returns trigger language plpgsql as $$
declare
  cid uuid := coalesce(new.client_id, old.client_id);
  d date := coalesce(new.day, old.day);
begin
  -- one at a time per client and day; every statement after this sees what the others committed
  perform pg_advisory_xact_lock(hashtext('rdh.food'), hashtext(cid::text || d::text));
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

-- Put right any day totals that already drifted.
update nutrition_log l set protein_g = s.p, carbs_g = s.c, fat_g = s.f, kcal = s.k, updated_at = now()
  from (select client_id, day, sum(protein_g) p, sum(carbs_g) c, sum(fat_g) f, sum(kcal) k from nutrition_entry group by client_id, day) s
 where l.client_id = s.client_id and l.day = s.day and l.source = 'entries'
   and (l.kcal is distinct from s.k or l.protein_g is distinct from s.p or l.carbs_g is distinct from s.c or l.fat_g is distinct from s.f);

-- ───────────────────────── 2. bookings ─────────────────────────
alter table booking add column if not exists moves int not null default 0 check (moves >= 0);

-- One diary per coach: whoever books, moves or Rhys himself takes this first, so the checks (free,
-- weekly limit) always see the bookings that went in just before.
create or replace function lock_coach_diary(cid uuid) returns void language sql volatile as $$
  select pg_advisory_xact_lock(hashtext('rdh.booking'), hashtext(cid::text))
$$;

create or replace function book_session(type_id uuid, start_at timestamptz, new_id uuid) returns text language plpgsql volatile
  security definer set search_path = public as $$
declare
  c client; t session_type; local_start timestamp; end_at timestamptz; wk_start date;
begin
  select * into c from my_client();
  if c.id is null then return 'not_a_client'; end if;
  perform lock_coach_diary(c.coach_id);
  select * into t from session_type where id = type_id and coach_id = c.coach_id and enabled;
  if t.id is null then return 'no_such_type'; end if;
  if exists (select 1 from session_type_tier x where x.session_type_id = t.id)
     and not exists (select 1 from session_type_tier x where x.session_type_id = t.id and x.tier_id = c.tier_id) then return 'not_on_plan'; end if;
  if start_at < now() + make_interval(hours => t.notice_hours) then return 'too_soon'; end if;
  local_start := start_at at time zone 'Europe/London';
  end_at := start_at + make_interval(mins => t.minutes);
  if not exists (select 1 from coach_hours h where h.coach_id = c.coach_id and h.weekday = extract(isodow from local_start)
                 and local_start::time >= h.opens and (local_start + make_interval(mins => t.minutes))::time <= h.closes
                 and mod(extract(epoch from (local_start::time - h.opens))::int / 60, t.minutes) = 0) then return 'not_a_slot'; end if;
  if exists (select 1 from busy_times(start_at, end_at) r where r && tstzrange(start_at, end_at)) then return 'taken'; end if;
  wk_start := local_start::date - (extract(isodow from local_start)::int - 1);
  if (select count(*) from booking b where b.client_id = c.id and b.session_type_id = t.id and b.status = 'booked'
        and (b.starts_at at time zone 'Europe/London')::date between wk_start and wk_start + 6) >= t.per_week then return 'week_full'; end if;
  insert into booking (id, coach_id, client_id, session_type_id, starts_at, ends_at) values (new_id, c.coach_id, c.id, t.id, start_at, end_at);
  return 'booked';
exception when exclusion_violation or deadlock_detected or serialization_failure then return 'taken';
end $$;

create or replace function move_booking(bid uuid, start_at timestamptz) returns text language plpgsql volatile
  security definer set search_path = public as $$
declare
  c client; b booking; t session_type; local_start timestamp; end_at timestamptz; wk_start date;
begin
  select * into c from my_client();
  if c.id is null then return 'not_a_client'; end if;
  perform lock_coach_diary(c.coach_id);
  select bk.* into b from booking bk where bk.id = bid and bk.client_id = c.id and bk.status = 'booked' for update;
  if b.id is null then return 'not_found'; end if;
  select * into t from session_type where id = b.session_type_id and coach_id = c.coach_id and enabled;
  if t.id is null then return 'no_such_type'; end if;
  if exists (select 1 from session_type_tier x where x.session_type_id = t.id)
     and not exists (select 1 from session_type_tier x where x.session_type_id = t.id and x.tier_id = c.tier_id) then return 'not_on_plan'; end if;
  if b.starts_at < now() + make_interval(hours => greatest(t.notice_hours, t.cancel_hours)) then return 'message_rhys'; end if;
  if start_at = b.starts_at then return 'same_time'; end if;
  if start_at < now() + make_interval(hours => t.notice_hours) then return 'too_soon'; end if;
  local_start := start_at at time zone 'Europe/London';
  end_at := start_at + make_interval(mins => t.minutes);
  if not exists (select 1 from coach_hours h where h.coach_id = c.coach_id and h.weekday = extract(isodow from local_start)
                 and local_start::time >= h.opens and (local_start + make_interval(mins => t.minutes))::time <= h.closes
                 and mod(extract(epoch from (local_start::time - h.opens))::int / 60, t.minutes) = 0) then return 'not_a_slot'; end if;
  if exists (select 1 from booking x where x.coach_id = c.coach_id and x.status = 'booked' and x.id <> b.id
               and tstzrange(x.starts_at, x.ends_at) && tstzrange(start_at, end_at))
     or exists (select 1 from coach_block_ranges(c.coach_id, start_at, end_at) r where r && tstzrange(start_at, end_at)) then return 'taken'; end if;
  wk_start := local_start::date - (extract(isodow from local_start)::int - 1);
  if (select count(*) from booking x where x.client_id = c.id and x.session_type_id = t.id and x.status = 'booked' and x.id <> b.id
        and (x.starts_at at time zone 'Europe/London')::date between wk_start and wk_start + 6) >= t.per_week then return 'week_full'; end if;
  update booking set starts_at = start_at, ends_at = end_at, moves = moves + 1 where id = b.id;
  return 'moved';
exception when exclusion_violation or deadlock_detected or serialization_failure then return 'taken';
end $$;

-- ───────────────────────── 4. Rhys's review link ─────────────────────────
-- the host part in lower case and no default port, the way the app now stores it
update proof_setting
   set review_url = regexp_replace(lower(substring(review_url from '^https://[^/?#]*')), ':443$', '') || substring(review_url from '^https://[^/?#]*(.*)$')
 where review_url ~* '^https://';
update proof_setting set review_url = regexp_replace(review_url, '#.*$', '') where review_url like '%#%';
update proof_setting set review_url = null, updated_at = now()
 where review_url is not null and not (length(review_url) <= 300 and review_url ~ (
   '^https://(g\.page/r/[A-Za-z0-9_-]{1,100}(/review)?/?(\?[A-Za-z0-9_.~=&%+-]{0,200})?'
   || '|search\.google\.com/local/writereview\?[A-Za-z0-9_.~=&%+-]{1,250}'
   || '|maps\.app\.goo\.gl/[A-Za-z0-9_-]{1,100}/?(\?[A-Za-z0-9_.~=&%+-]{0,200})?)$'));
alter table proof_setting drop constraint if exists proof_setting_review_url_check;
alter table proof_setting add constraint proof_setting_review_url_check check (review_url is null or (length(review_url) <= 300 and review_url ~ (
   '^https://(g\.page/r/[A-Za-z0-9_-]{1,100}(/review)?/?(\?[A-Za-z0-9_.~=&%+-]{0,200})?'
   || '|search\.google\.com/local/writereview\?[A-Za-z0-9_.~=&%+-]{1,250}'
   || '|maps\.app\.goo\.gl/[A-Za-z0-9_-]{1,100}/?(\?[A-Za-z0-9_.~=&%+-]{0,200})?)$')));

-- ───────────────────────── 5. shows_weight ─────────────────────────
create or replace function shows_weight(cid uuid) returns boolean language sql stable
  security definer set search_path = public as $$
  select case when can_access_client(cid) then coalesce((select show_weight_aim from client where id = cid), true) else false end
$$;

-- ───────────────────────── 6. team wins ─────────────────────────
-- Runs after team_win_guard (triggers go in name order), so it checks the win as it will be stored.
create or replace function team_win_words() returns trigger language plpgsql as $$
declare
  nm text;
  w text;
  body text := new.win::text;
begin
  if body ~* ('(\m(lost|lose|losing|down|dropped|drop|shed|minus|gained|gain)\s*[0-9]+([.,][0-9]+)?\s*(kg|kgs|kilos?|lbs?|pounds?)\M'
             || '|[0-9]+([.,][0-9]+)?\s*(kg|kgs|kilos?|lbs?|pounds?)\s*(lost|down|off|lighter|heavier|gained|up)\M'
             || '|(^|[^0-9.])[-−]\s*[0-9]+([.,][0-9]+)?\s*(kg|kgs|kilos?|lbs?)\M|\mkilos?\M|\mpounds?\M)') then
    raise exception 'no weight change in a team win' using errcode = 'check_violation';
  end if;
  if body ~ '\+?[0-9]([ -]?[0-9]){9,}' then
    raise exception 'no phone numbers in a team win' using errcode = 'check_violation';
  end if;
  select preferred_name into nm from client where id = new.client_id;
  for w in select x from regexp_split_to_table(coalesce(nm, ''), '\s+') x where length(x) >= 2 loop
    if body ~* ('\m' || regexp_replace(w, '([^[:alnum:]])', '\\\1', 'g') || '\M') then
      raise exception 'no names in a team win' using errcode = 'check_violation';
    end if;
  end loop;
  return new;
end $$;
drop trigger if exists team_win_words on team_win;
create trigger team_win_words before insert on team_win for each row execute function team_win_words();

-- ───────────────────────── 7. booking_moved ─────────────────────────
do $$
declare
  def text;
  have text[];
  allk text[];
begin
  select pg_get_constraintdef(oid) into def from pg_constraint
   where conname = 'automation_kind_check' and conrelid = 'automation'::regclass;
  select coalesce(array_agg(m[1]), '{}') into have
    from regexp_matches(coalesce(def, ''), '''([a-z_]+)''::text', 'g') as m;
  select array_agg(distinct k order by k) into allk from unnest(have || array['booking_moved']) as k;
  alter table automation drop constraint if exists automation_kind_check;
  execute 'alter table automation add constraint automation_kind_check check (kind in ('
    || (select string_agg(quote_literal(k), ', ') from unnest(allk) as k) || '))';
end $$;

-- ───────────────────────── 8. at most 2 scheduled reminders a day ─────────────────────────
-- The tick works out each client's reminders afresh every few minutes. It now counts what already
-- went today, and this is the backstop: a third scheduled reminder for the same client on the same
-- date (the date at the end of its dedupe key) is never recorded, so it's never sent. Events
-- (Rhys replied, a booking moved...) aren't capped.
create or replace function record_notification(cid uuid, k text, key text, t text, b text, ch text)
returns uuid language plpgsql volatile security definer set search_path = public as $$
declare uid uuid; nid uuid := gen_random_uuid();
begin
  if app_role() <> 'coach' then return null; end if;
  if cid is null then uid := app_user_id();
  else select c.user_id into uid from client c where c.id = cid and c.coach_id = app_user_id() and c.user_id is not null;
  end if;
  if uid is null then return null; end if;
  if cid is not null and k in ('checkin_eve', 'checkin_day', 'checkin_late', 'session_morning', 'habits_evening', 'onboarding_nudge') then
    perform pg_advisory_xact_lock(hashtext('rdh.remind'), hashtext(cid::text));
    if (select count(distinct n.kind) from notification n
         where n.client_id = cid and n.kind in ('checkin_eve', 'checkin_day', 'checkin_late', 'session_morning', 'habits_evening', 'onboarding_nudge')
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

-- ───────────────────────── 9. a check-in is for a real week ─────────────────────────
-- The app only takes this week's check-in (or the last one, just after it was due). This is the
-- backstop in Postgres: a client's check-in must fall on their form's due day and within a week
-- either side of today, so a made-up date months away never goes in. Unchanged otherwise (0027).
create or replace function checkin_guard() returns trigger language plpgsql as $$
declare due_day int; today date := (now() at time zone 'Europe/London')::date;
begin
  if app_role() = 'client' then
    if tg_op = 'UPDATE' and old.status = 'submitted' then raise exception 'check-in already sent'; end if;
    if tg_op = 'INSERT' or new.due_on is distinct from old.due_on then
      select (v.body->>'dueDay')::int into due_day from checkin_template_version v where v.id = new.template_version_id;
      if due_day is null or extract(isodow from new.due_on)::int <> due_day or new.due_on < today - 9 or new.due_on > today + 7 then
        raise exception 'that check-in is for a different week' using errcode = 'check_violation';
      end if;
    end if;
    new.coach_reply := case when tg_op = 'UPDATE' then old.coach_reply else null end;
    new.reviewed_at := case when tg_op = 'UPDATE' then old.reviewed_at else null end;
    new.reply_extras := case when tg_op = 'UPDATE' then old.reply_extras else null end;
  elsif app_role() = 'coach' then
    if new.answers is distinct from old.answers or new.status is distinct from old.status or new.submitted_at is distinct from old.submitted_at
       or new.client_id is distinct from old.client_id or new.template_version_id is distinct from old.template_version_id or new.due_on is distinct from old.due_on
       or new.tweak is distinct from old.tweak then
      raise exception 'Rhys can only reply to a check-in';
    end if;
  end if;
  return new;
end $$;

-- ───────────────────────── 10. imported clients: first name and full name ─────────────────────────
-- A client brought across from a spreadsheet is called by their first name in the app
-- (preferred_name); the full name from the sheet is kept here for Rhys. Null for anyone added by hand.
alter table client add column if not exists full_name text check (full_name is null or length(full_name) between 1 and 120);
