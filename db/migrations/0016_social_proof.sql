-- Social proof: Rhys asks a client for a few words, a Google review, or to use a win, and the client
-- answers. Nothing is usable for Rhys's marketing without the client's yes, and a client can change
-- or take back that yes any time (each change is kept in `consent`, kind 'testimonial_use').
--
-- Rules held here as well as in the app:
--  * Only Rhys asks, only of his own clients. A new ask never carries an answer: the client gives it.
--  * A client reads and answers only their own asks, and can only change what Rhys may use.
--  * Wins are snapshots of real logged sets (or weeks on plan). Never bodyweight, photos, food or volume.
--  * Review asks go the same way to everyone. Google bans review gating, so nothing here looks at stars
--    or answers to decide who gets asked.

-- Rhys's settings: just his Google review link for now. https on a Google domain only.
create table proof_setting (
  coach_id        uuid primary key references coach(user_id),
  review_url      text check (review_url is null or (length(review_url) <= 300
                    and review_url ~ '^https://([a-z0-9-]+\.)*(google\.com|g\.page|goo\.gl)(/[^\s]*)?$')),
  updated_at      timestamptz not null default now()
);

-- A suggestion Rhys said "not now" to. Suggestions are worked out fresh; this only hides one.
create table proof_dismissed (
  coach_id        uuid not null references coach(user_id),
  client_id       uuid not null references client(id),
  key             text not null check (length(key) between 1 and 200),
  at              timestamptz not null default now(),
  primary key (coach_id, key)
);

create table proof_ask (
  id              uuid primary key,
  coach_id        uuid not null references coach(user_id),
  client_id       uuid not null references client(id),
  kind            text not null check (kind in ('testimonial', 'win', 'review')),
  source_key      text not null check (length(source_key) between 1 and 200),  -- the suggestion or win it came from
  -- for a win: what Rhys would share, as it'll be shown, fixed when he asks
  win             jsonb check (win is null or (
                    win->>'kind' in ('pr', 'lift', 'goal', 'weeks')
                    and length(win::text) <= 1000
                    and win::text !~* '(body ?weight|body ?fat|weigh-?in|calorie|kcal|macro|protein|carb|volume|tonnage|photo|\mstones?\M|\mlbs?\M)')),
  review_url      text check (review_url is null or length(review_url) <= 300),
  asked_at        timestamptz not null default now(),
  -- the client's answer
  answered_at     timestamptz,
  quote           text check (quote is null or length(quote) between 1 and 600),
  stars           int check (stars is null or stars between 1 and 5),
  use             text check (use is null or use in ('first_name', 'anonymous', 'private', 'no')),
  use_changed_at  timestamptz,
  withdrawn_at    timestamptz,                              -- was a yes, isn't any more
  check (kind <> 'win' or win is not null),
  check (kind = 'win' or win is null),
  check (kind <> 'review' or review_url is not null),
  check (kind = 'testimonial' or (quote is null and stars is null)),
  check (kind <> 'testimonial' or use is null or use in ('first_name', 'anonymous', 'private')),
  check (kind <> 'win' or use is null or use in ('first_name', 'anonymous', 'no')),
  check (kind <> 'review' or use is null),
  check (answered_at is not null or (use is null and quote is null and stars is null)),
  check (answered_at is null or kind = 'review' or use is not null),
  check (answered_at is null or kind <> 'testimonial' or quote is not null)
);
create index on proof_ask (client_id, asked_at desc);
create index on proof_ask (coach_id, asked_at desc);
-- one open ask for words, and one for a review, per client; a win is asked about once
create unique index proof_ask_one_open on proof_ask (client_id, kind) where answered_at is null and kind in ('testimonial', 'review');
create unique index proof_ask_one_win on proof_ask (client_id, source_key) where kind = 'win';

-- Each answer and change, as consent with a version, linked to the ask it was about.
alter table consent add column if not exists ref uuid;
alter table consent add column if not exists detail text check (detail is null or length(detail) <= 40);

-- A new ask is only ever a question: whatever was sent, the answer starts empty. After that only
-- the client changes it, and only the answer: the words once, what Rhys can use as often as they like.
create or replace function proof_ask_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    new.asked_at := now();
    new.answered_at := null; new.quote := null; new.stars := null; new.use := null;
    new.use_changed_at := null; new.withdrawn_at := null;
    return new;
  end if;
  if app_role() <> 'client' then raise exception 'only the client answers'; end if;
  if new.id <> old.id or new.coach_id <> old.coach_id or new.client_id <> old.client_id or new.kind <> old.kind
     or new.source_key <> old.source_key or new.win is distinct from old.win or new.review_url is distinct from old.review_url
     or new.asked_at <> old.asked_at then
    raise exception 'only the answer can change';
  end if;
  if old.answered_at is not null and (new.quote is distinct from old.quote or new.stars is distinct from old.stars) then
    raise exception 'those words are already with Rhys';
  end if;
  new.answered_at := coalesce(old.answered_at, now());
  if new.use is distinct from old.use then
    new.use_changed_at := now();
    if new.use in ('first_name', 'anonymous') then new.withdrawn_at := null;
    elsif old.use in ('first_name', 'anonymous') then new.withdrawn_at := now();
    else new.withdrawn_at := old.withdrawn_at;
    end if;
  else
    new.use_changed_at := old.use_changed_at;
    new.withdrawn_at := old.withdrawn_at;
  end if;
  return new;
end $$;
create trigger proof_ask_guard before insert or update on proof_ask for each row execute function proof_ask_guard();

-- Runs as the client (consent's own RLS lets them add their rows), in the same transaction.
create or replace function proof_ask_consent() returns trigger language plpgsql as $$
begin
  if new.kind in ('testimonial', 'win') and new.use is distinct from old.use then
    insert into consent (id, client_id, kind, version, granted, ref, detail)
    values (gen_random_uuid(), new.client_id, 'testimonial_use', 'proof-v1', new.use in ('first_name', 'anonymous'), new.id, new.use);
  end if;
  return null;
end $$;
create trigger proof_ask_consent after update on proof_ask for each row execute function proof_ask_consent();

alter table proof_setting enable row level security;    alter table proof_setting force row level security;
create policy pst_coach on proof_setting using (is_my_coach_row(coach_id)) with check (is_my_coach_row(coach_id));
alter table proof_dismissed enable row level security;  alter table proof_dismissed force row level security;
create policy pd_coach on proof_dismissed using (is_my_coach_row(coach_id) and can_access_client(client_id))
  with check (is_my_coach_row(coach_id) and can_access_client(client_id));
alter table proof_ask enable row level security;        alter table proof_ask force row level security;
create policy pa_coach_read on proof_ask for select using (is_my_coach_row(coach_id) and can_access_client(client_id));
create policy pa_coach_ask on proof_ask for insert with check (is_my_coach_row(coach_id) and can_access_client(client_id));
create policy pa_client_read on proof_ask for select using (app_role() = 'client' and can_access_client(client_id));
create policy pa_client_answer on proof_ask for update using (app_role() = 'client' and can_access_client(client_id))
  with check (app_role() = 'client' and can_access_client(client_id));
-- nobody deletes an ask: the history of what was asked and answered stays

-- What Rhys can use right now: a yes, not taken back. Read through the caller's own RLS.
create view proof_usable with (security_invoker = true) as
  select id, coach_id, client_id, kind, quote, stars, win, use, answered_at, use_changed_at
    from proof_ask
   where kind in ('testimonial', 'win') and use in ('first_name', 'anonymous') and withdrawn_at is null;
grant select on proof_usable to app_rw;

-- Two new notification kinds: the client's "Rhys has asked you something", and Rhys's "they've
-- answered". Added to whatever the list already holds, so kinds from other migrations stay.
do $$
declare def text;
begin
  select pg_get_constraintdef(oid) into def from pg_constraint
   where conname = 'automation_kind_check' and conrelid = 'automation'::regclass;
  if def is not null and def not like '%rhys_asks%' then
    alter table automation drop constraint automation_kind_check;
    execute 'alter table automation add constraint automation_kind_check '
      || replace(def, 'ARRAY[', 'ARRAY[''rhys_asks''::text, ''coach_proof''::text, ');
  end if;
end $$;
