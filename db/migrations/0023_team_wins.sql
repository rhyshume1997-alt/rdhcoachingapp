-- Team wins and Lifting Lab.
--
-- Team wins: a short list inside the client app of other clients' wins, with no names. A win is only
-- there because its owner put it there ("Add to Team wins"), or because they said yes to Rhys using
-- it and Rhys posted it. Taking it back (here, or by changing what Rhys can use) removes it at once.
--  * No names, no author: other clients read the list only through team_feed(), which never returns
--    a client id. Each person can see which items are theirs; nobody else can.
--  * No loads by default (with ~30 clients a load can point at someone). The owner can show them.
--  * Lifts and weeks on plan only. Never bodyweight, photos, food, volume, session counts or
--    comparisons, and no reactions, leaderboards or streaks.
--  * Rhys can hide any item.
-- Lifting Lab is Rhys's WhatsApp community. He can save its invite link (chat.whatsapp.com only).

alter table proof_setting add column if not exists lifting_lab_url text
  check (lifting_lab_url is null or lifting_lab_url ~ '^https://chat\.whatsapp\.com/[A-Za-z0-9]{10,40}$');

create table team_win (
  id              uuid primary key,
  coach_id        uuid not null references coach(user_id),
  client_id       uuid not null references client(id),
  source_key      text not null check (length(source_key) between 1 and 200),   -- the win's key
  kind            text not null check (kind in ('pr', 'lift', 'goal', 'weeks')),
  win             jsonb not null check (
                    win->>'kind' = kind
                    and length(win::text) <= 1000
                    and win::text !~* '(body ?weight|body ?fat|weigh-?in|calorie|kcal|macro|protein|carb|volume|tonnage|photo|session|check-?in|\mstones?\M|\mlbs?\M)'),
  won_on          date not null,
  show_numbers    boolean not null default false,
  posted_by       text not null check (posted_by in ('client', 'coach')),
  ask_id          uuid references proof_ask(id),     -- when Rhys posted it, the yes it rests on
  posted_at       timestamptz not null default now(),
  withdrawn_at    timestamptz,                       -- the client took it off
  hidden_at       timestamptz,                       -- Rhys hid it
  unique (client_id, source_key),
  check (posted_by = 'client' or ask_id is not null)
);
create index on team_win (coach_id, won_on desc);

-- What can be written, by whom. The client adds their own wins and changes only whether the numbers
-- show and whether it's on. Rhys posts only a win the client has said yes to (the snapshot comes from
-- that ask, never from Rhys), never with numbers, and afterwards can only hide or unhide it.
create or replace function team_win_guard() returns trigger language plpgsql as $$
declare a proof_ask; cl client;
begin
  if tg_op = 'INSERT' then
    select * into cl from client where id = new.client_id;
    if cl.id is null or cl.coach_id is null then raise exception 'no such client'; end if;
    new.coach_id := cl.coach_id;
    new.posted_at := now(); new.withdrawn_at := null; new.hidden_at := null;
    if app_role() = 'client' then
      new.posted_by := 'client'; new.ask_id := null;
    elsif app_role() = 'coach' then
      select * into a from proof_ask where id = new.ask_id;
      if a.id is null or a.client_id <> new.client_id or a.kind <> 'win' or a.withdrawn_at is not null
         or a.use is null or a.use not in ('first_name', 'anonymous') then
        raise exception 'only a win they said yes to';
      end if;
      new.posted_by := 'coach'; new.show_numbers := false;
      new.source_key := a.source_key; new.win := a.win; new.kind := a.win->>'kind';
    else
      raise exception 'not allowed';
    end if;
    new.won_on := (new.win->>'date')::date;
    return new;
  end if;
  if new.id <> old.id or new.coach_id <> old.coach_id or new.client_id <> old.client_id or new.source_key <> old.source_key
     or new.kind <> old.kind or new.win <> old.win or new.won_on <> old.won_on or new.posted_by <> old.posted_by
     or new.ask_id is distinct from old.ask_id or new.posted_at <> old.posted_at then
    raise exception 'only whether it shows can change';
  end if;
  if app_role() = 'client' then
    if new.hidden_at is distinct from old.hidden_at then raise exception 'only Rhys hides'; end if;
    if new.withdrawn_at is not null and old.withdrawn_at is null then new.withdrawn_at := now();
    elsif new.withdrawn_at is not null then new.withdrawn_at := old.withdrawn_at;
    end if;
  elsif app_role() = 'coach' then
    if new.show_numbers <> old.show_numbers or new.withdrawn_at is distinct from old.withdrawn_at then raise exception 'only the client changes that'; end if;
    if new.hidden_at is not null and old.hidden_at is null then new.hidden_at := now();
    elsif new.hidden_at is not null then new.hidden_at := old.hidden_at;
    end if;
  else
    raise exception 'not allowed';
  end if;
  return new;
end $$;
create trigger team_win_guard before insert or update on team_win for each row execute function team_win_guard();

-- Each choice the client makes is kept as consent: kind 'team_wins', with the ask or item it was about.
create or replace function team_win_consent() returns trigger language plpgsql as $$
begin
  if app_role() = 'client' and (tg_op = 'INSERT' or new.show_numbers <> old.show_numbers or new.withdrawn_at is distinct from old.withdrawn_at) then
    insert into consent (id, client_id, kind, version, granted, ref, detail)
    values (gen_random_uuid(), new.client_id, 'team_wins', 'team-v1', new.withdrawn_at is null, new.id,
            case when new.withdrawn_at is not null then 'off' when new.show_numbers then 'with_numbers' else 'no_numbers' end);
  end if;
  return null;
end $$;
create trigger team_win_consent after insert or update on team_win for each row execute function team_win_consent();

-- Taking back Rhys's use of a win takes it off Team wins too, in the same step.
create or replace function proof_ask_team_off() returns trigger language plpgsql as $$
begin
  if old.use in ('first_name', 'anonymous') and (new.use is null or new.use not in ('first_name', 'anonymous')) then
    update team_win set withdrawn_at = now() where ask_id = new.id and withdrawn_at is null;
  end if;
  return null;
end $$;
create trigger proof_ask_team_off after update on proof_ask for each row execute function proof_ask_team_off();

alter table team_win enable row level security;  alter table team_win force row level security;
create policy tw_coach_read on team_win for select using (is_my_coach_row(coach_id) and can_access_client(client_id));
create policy tw_coach_post on team_win for insert with check (app_role() = 'coach' and can_access_client(client_id));
create policy tw_coach_hide on team_win for update using (is_my_coach_row(coach_id) and can_access_client(client_id))
  with check (is_my_coach_row(coach_id) and can_access_client(client_id));
create policy tw_client_read on team_win for select using (app_role() = 'client' and can_access_client(client_id));
create policy tw_client_add on team_win for insert with check (app_role() = 'client' and can_access_client(client_id));
create policy tw_client_change on team_win for update using (app_role() = 'client' and can_access_client(client_id))
  with check (app_role() = 'client' and can_access_client(client_id));
-- nobody deletes: what was shared and when stays on record

-- The list other clients see. Security definer so it can read across clients, so it scopes itself:
-- only a signed-in client, only their own coach's clients, nothing withdrawn, hidden or archived,
-- the last 14 days, 20 at most. It returns no client id, name or anything else about who: just the
-- win's kind, the lift, the numbers only when the owner chose to show them, and whether it's yours.
create or replace function team_feed() returns table (id uuid, kind text, title text, numbers text, from_numbers text, won_on date, mine boolean)
  language sql stable security definer set search_path = public as $$
  select t.id, t.kind,
         case when t.kind = 'goal' and not t.show_numbers then null else t.win->>'title' end,
         case when t.show_numbers or t.kind = 'weeks' then t.win->>'big' end,
         case when t.show_numbers then t.win->>'from' end,
         t.won_on,
         t.client_id = me.id
    from my_client() me
    join team_win t on t.coach_id = me.coach_id
    join client a on a.id = t.client_id and a.status <> 'archived'
   where me.id is not null and me.status <> 'archived'
     and t.withdrawn_at is null and t.hidden_at is null
     and t.won_on >= (now() at time zone 'Europe/London')::date - 13
   order by t.won_on desc, t.posted_at desc
   limit 20
$$;
revoke all on function team_feed() from public;
grant execute on function team_feed() to app_rw;

-- A client can open their coach's Lifting Lab group, and read nothing else of Rhys's settings.
create or replace function my_lifting_lab() returns text language sql stable security definer set search_path = public as $$
  select s.lifting_lab_url from my_client() me join proof_setting s on s.coach_id = me.coach_id
   where me.status <> 'archived'
$$;
revoke all on function my_lifting_lab() from public;
grant execute on function my_lifting_lab() to app_rw;
