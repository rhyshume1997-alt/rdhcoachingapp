-- Daily questions: a short list per tier that clients answer on Today (sleep 1 to 10, mood, what got
-- in the way, one thing that went well, calories). Versioned like the tier's check-in and habits: Rhys
-- edits a draft and publishes it. Clients only ever read the published version for their own tier.
--
-- Answers are one row per client per day. A client writes only their own, only for today or
-- yesterday (London), and only against the version that's live for their tier now. Only answers to
-- questions on that version are kept. Rhys reads his own clients' answers and never writes them.
-- Nothing here counts toward consistency, points, the at-risk radar or patterns, and answers never
-- go in a notification.

-- body: {"questions": Question[]} (src/domain/coaching/plans.ts), at most 8 questions
create table daily_question_version (
  id             uuid primary key,
  tier_id        uuid not null references coaching_tier(id),
  version        int not null check (version >= 1),
  status         plan_status not null default 'draft',
  body           jsonb not null check (
                   jsonb_typeof(body) = 'object' and jsonb_typeof(body->'questions') = 'array'
                   and jsonb_array_length(body->'questions') <= 8 and length(body::text) < 30000),
  published_at   timestamptz,
  unique (tier_id, version),
  check ((status = 'draft') = (published_at is null))
);
create unique index daily_question_one_draft on daily_question_version (tier_id) where status = 'draft';
create unique index daily_question_one_live  on daily_question_version (tier_id) where status = 'published';
alter table daily_question_version enable row level security;  alter table daily_question_version force row level security;
create policy dqv_coach on daily_question_version using (owns_tier(tier_id)) with check (owns_tier(tier_id));
-- only what's live: a client never reads a draft, or an old version
create policy dqv_client_read on daily_question_version for select using (status = 'published' and on_tier(tier_id));

create table daily_answer (
  client_id      uuid not null references client(id),
  day            date not null,
  version_id     uuid not null references daily_question_version(id),
  answers        jsonb not null check (jsonb_typeof(answers) = 'object' and length(answers::text) < 20000),
  updated_at     timestamptz not null default now(),
  primary key (client_id, day)
);
create index daily_answer_day on daily_answer (client_id, day desc);

-- today or yesterday in London: the only days a client can write
create or replace function daily_answerable(d date) returns boolean language sql stable as $$
  select d between (now() at time zone 'Europe/London')::date - 1 and (now() at time zone 'Europe/London')::date
$$;

alter table daily_answer enable row level security;  alter table daily_answer force row level security;
create policy da_client_read on daily_answer for select using (app_role() = 'client' and can_access_client(client_id));
create policy da_client_insert on daily_answer for insert
  with check (app_role() = 'client' and can_access_client(client_id) and daily_answerable(day)
              and exists (select 1 from daily_question_version v where v.id = version_id and v.status = 'published' and on_tier(v.tier_id)));
create policy da_client_update on daily_answer for update
  using (app_role() = 'client' and can_access_client(client_id) and daily_answerable(day))
  with check (app_role() = 'client' and can_access_client(client_id) and daily_answerable(day)
              and exists (select 1 from daily_question_version v where v.id = version_id and v.status = 'published' and on_tier(v.tier_id)));
create policy da_client_delete on daily_answer for delete
  using (app_role() = 'client' and can_access_client(client_id) and daily_answerable(day));
create policy da_coach_read on daily_answer for select using (app_role() = 'coach' and can_access_client(client_id));

-- Keeps only answers to questions on the row's version (the server cleans them too), and stamps the time.
create or replace function daily_answer_guard() returns trigger language plpgsql
  security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and (new.client_id is distinct from old.client_id or new.day is distinct from old.day) then
    raise exception 'daily answers can''t move between clients or days';
  end if;
  new.answers := coalesce((
    select jsonb_object_agg(a.key, a.value) from jsonb_each(new.answers) a
     where a.key in (select q->>'id' from daily_question_version v, jsonb_array_elements(v.body->'questions') q where v.id = new.version_id)
       and jsonb_typeof(a.value) in ('string', 'number')), '{}'::jsonb);
  new.updated_at := now();
  return new;
end $$;
create trigger daily_answer_guard before insert or update on daily_answer for each row execute function daily_answer_guard();

grant select, insert, update, delete on daily_question_version, daily_answer to app_rw;
grant execute on function daily_answerable(date) to app_rw;
