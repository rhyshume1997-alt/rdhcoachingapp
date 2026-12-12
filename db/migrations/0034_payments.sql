-- Payments in the live app, with a month's notice (docs/08 D-33).
--
-- Money, cards and bank details stay in Stripe. What's kept here:
--   client_price        each client's own monthly price and Stripe payment link, or that they pay
--                       another way (bank transfer or cash). Rhys writes it; a client reads only
--                       their own row. tier_price (0029) stays as Numbers' fallback estimate only.
--   billing_setting     Rhys's one Stripe customer portal link (billing.stripe.com).
--   client_notice       every notice a client gives, and whether they took it back. Clients read
--                       their own, Rhys reads his clients'. Nobody writes it but give_notice() and
--                       withdraw_notice(), so it works with or without a Stripe subscription.
--   subscription_mirror, invoice_mirror, billing_customer
--                       what Stripe says, written only by the stripe_sync_*() functions below,
--                       which the webhook calls as Rhys after checking Stripe's signature.
--
-- Notice is one month. With a billing date (subscription_mirror.current_period_end), coaching ends
-- at the first period end that's at least a month after the notice day. Without one, it ends one
-- calendar month after the notice day and Rhys stops the payment in Stripe by hand. The same rule is
-- noticeEndDate() in src/domain/business/billing.ts.

-- ───────────────────────── 1. each client's price, and Rhys's portal link ─────────────────────────
create table if not exists client_price (
  client_id         uuid primary key references client(id) on delete cascade,
  coach_id          uuid not null references coach(user_id),
  monthly_pence     int check (monthly_pence between 0 and 1000000),
  pay_url           text check (pay_url ~ '^https://buy\.stripe\.com/.+'),
  -- bank transfer or cash: the client sees their price, with no Pay button and no portal link
  pays_another_way  boolean not null default false,
  updated_at        timestamptz not null default now()
);
alter table client_price enable row level security;  alter table client_price force row level security;
-- a client reads their own row and nobody else's; Rhys reads his own clients'
drop policy if exists cp_read on client_price;
create policy cp_read on client_price for select using (can_access_client(client_id));
-- only Rhys writes, and only for his own clients
drop policy if exists cp_coach_insert on client_price;
drop policy if exists cp_coach_update on client_price;
drop policy if exists cp_coach_delete on client_price;
create policy cp_coach_insert on client_price for insert with check (is_my_coach_row(coach_id) and can_access_client(client_id));
create policy cp_coach_update on client_price for update
  using (is_my_coach_row(coach_id) and can_access_client(client_id)) with check (is_my_coach_row(coach_id) and can_access_client(client_id));
create policy cp_coach_delete on client_price for delete using (is_my_coach_row(coach_id) and can_access_client(client_id));
grant select, insert, update, delete on client_price to app_rw;

create table if not exists billing_setting (
  coach_id    uuid primary key references coach(user_id),
  portal_url  text check (portal_url ~ '^https://billing\.stripe\.com/.+'),
  updated_at  timestamptz not null default now()
);
alter table billing_setting enable row level security;  alter table billing_setting force row level security;
drop policy if exists bs_coach on billing_setting;
create policy bs_coach on billing_setting using (is_my_coach_row(coach_id)) with check (is_my_coach_row(coach_id));
grant select, insert, update, delete on billing_setting to app_rw;

-- ───────────────────────── 2. notice ─────────────────────────
create table if not exists client_notice (
  id            uuid primary key default gen_random_uuid(),
  client_id     uuid not null references client(id) on delete cascade,
  coach_id      uuid not null references coach(user_id),
  given_at      timestamptz not null default now(),
  given_on      date not null,                    -- the London day they gave notice
  ends_on       date not null check (ends_on > given_on),
  -- 'period': the end of a paid period a month or more away (a billing date was known)
  -- 'month':  one calendar month on, as no billing date was known
  rule          text not null check (rule in ('period', 'month')),
  reason        text check (length(reason) <= 60),
  withdrawn_at  timestamptz
);
create index if not exists client_notice_client on client_notice (client_id, given_at desc);
alter table client_notice enable row level security;  alter table client_notice force row level security;
drop policy if exists cn_read on client_notice;
create policy cn_read on client_notice for select using (can_access_client(client_id));
-- no insert, update or delete for app_rw: only the two functions below write notice
-- (0002 grants app_rw everything on new tables by default, so take it back)
revoke insert, update, delete, truncate on client_notice from app_rw;
grant select on client_notice to app_rw;

-- What Stripe will end the subscription on, as Stripe last said (cancel_at), so Rhys can see it's set.
alter table subscription_mirror add column if not exists cancel_at date;
-- The card or bank's last four digits aren't kept: no card or bank numbers in the app at all.
update subscription_mirror set method_last4 = null where method_last4 is not null;
alter table subscription_mirror drop constraint if exists subscription_mirror_no_last4;
alter table subscription_mirror add constraint subscription_mirror_no_last4 check (method_last4 is null);

-- The mirrors are Stripe's, never the app's: app_rw reads them (RLS), and only the functions write.
revoke insert, update, delete, truncate on subscription_mirror, invoice_mirror, billing_customer from app_rw;
grant select on subscription_mirror, invoice_mirror, billing_customer to app_rw;

-- One step, for the client only. Returns the day coaching ends. Giving notice again while one's
-- open returns the same day and changes nothing.
create or replace function give_notice(reason text) returns date language plpgsql volatile
  security definer set search_path = public as $$
declare
  me client;
  s subscription_mirror;
  today date := (now() at time zone 'Europe/London')::date;
  month_on date := (today + interval '1 month')::date;
  open_end date;
  d date;
  how text := 'month';
  k int := 0;
begin
  if app_role() is distinct from 'client' then raise exception 'only a client gives notice' using errcode = '42501'; end if;
  select * into me from my_client();
  if me.id is null then return null; end if;
  perform pg_advisory_xact_lock(hashtext('notice:' || me.id::text));
  select n.ends_on into open_end from client_notice n
   where n.client_id = me.id and n.withdrawn_at is null and n.ends_on >= today order by n.given_at desc limit 1;
  if open_end is not null then return open_end; end if;

  d := month_on;
  select * into s from subscription_mirror where client_id = me.id and status <> 'ended';
  if found then
    -- period ends are counted from the one Stripe last gave, so the 31st stays the 31st where it can
    loop
      d := (s.current_period_end + make_interval(months => k))::date;
      exit when d >= month_on or k > 1200;
      k := k + 1;
    end loop;
    if d >= month_on then how := 'period'; else d := month_on; end if;
  end if;

  insert into client_notice (client_id, coach_id, given_on, ends_on, rule, reason)
  values (me.id, me.coach_id, today, d, how, nullif(left(trim(coalesce(reason, '')), 60), ''));
  update subscription_mirror set status = 'ending', ends_on = d, notice_given_at = now(),
         end_reason = nullif(left(trim(coalesce(reason, '')), 60), ''), updated_at = now()
   where client_id = me.id and status <> 'ended';
  insert into audit_log (actor_id, client_id, action, target) values (app_user_id(), me.id, 'notice.give', d::text);
  return d;
end $$;

-- Changed their mind: allowed until the day before coaching ends. True if there was one to take back.
create or replace function withdraw_notice() returns boolean language plpgsql volatile
  security definer set search_path = public as $$
declare
  me client;
  today date := (now() at time zone 'Europe/London')::date;
  n int;
begin
  if app_role() is distinct from 'client' then raise exception 'only a client withdraws notice' using errcode = '42501'; end if;
  select * into me from my_client();
  if me.id is null then return false; end if;
  perform pg_advisory_xact_lock(hashtext('notice:' || me.id::text));
  update client_notice set withdrawn_at = now()
   where client_id = me.id and withdrawn_at is null and ends_on > today;
  get diagnostics n = row_count;
  if n = 0 then return false; end if;
  update subscription_mirror set status = 'active', ends_on = null, notice_given_at = null, end_reason = null, updated_at = now()
   where client_id = me.id and status = 'ending';
  insert into audit_log (actor_id, client_id, action) values (app_user_id(), me.id, 'notice.withdraw');
  return true;
end $$;

-- ───────────────────────── 3. what a client sees ─────────────────────────
-- Their tier's name, their own price and payment link, and Rhys's portal link. Someone who pays
-- another way gets no link and no portal. Nothing for anyone who isn't a client.
drop function if exists my_payments();
create function my_payments()
returns table (tier_name text, monthly_pence int, pay_url text, portal_url text, pays_another_way boolean) language sql stable
  security definer set search_path = public as $$
  select t.name, p.monthly_pence,
         case when not coalesce(p.pays_another_way, false) then p.pay_url end,
         case when not coalesce(p.pays_another_way, false) then b.portal_url end,
         coalesce(p.pays_another_way, false)
    from my_client() me
    left join coaching_tier t on t.id = me.tier_id and t.coach_id = me.coach_id
    left join client_price p on p.client_id = me.id and p.coach_id = me.coach_id
    left join billing_setting b on b.coach_id = me.coach_id
   where me.id is not null
$$;

-- ───────────────────────── 4. Stripe sync ─────────────────────────
-- Called by /api/stripe/webhook as Rhys, only after Stripe's signature checks out. Each matches the
-- client by email among Rhys's own clients and writes only the mirror rows. Returns the client id,
-- or null if nobody matched.

-- A Stripe customer, by email. Leaves an existing link to another client alone.
create or replace function stripe_sync_customer(cus text, mail text) returns uuid language plpgsql volatile
  security definer set search_path = public as $$
declare cid uuid;
begin
  if app_role() is distinct from 'coach' or cus !~ '^cus_[A-Za-z0-9]+$' then return null; end if;
  select b.client_id into cid from billing_customer b join client c on c.id = b.client_id
   where b.stripe_customer_id = cus and c.coach_id = app_user_id();
  if cid is not null then return cid; end if;
  if coalesce(trim(mail), '') = '' then return null; end if;
  select c.id into cid from client c
   where c.coach_id = app_user_id() and c.email is not null and lower(c.email::text) = lower(trim(mail))
   order by (c.status = 'archived'), c.created_at desc limit 1;
  if cid is null then return null; end if;
  insert into billing_customer (client_id, stripe_customer_id) values (cid, cus)
    on conflict (client_id) do update set stripe_customer_id = excluded.stripe_customer_id;
  return cid;
end $$;

-- A subscription's state. 'ending' is kept while the client has notice open; Stripe's own end
-- (cancel_at) is mirrored so Rhys can see it's set.
create or replace function stripe_sync_subscription(cus text, sub text, st text, pence int, period_end date, cancel date)
returns uuid language plpgsql volatile security definer set search_path = public as $$
declare cid uuid; tid uuid; open_end date; today date := (now() at time zone 'Europe/London')::date;
begin
  if app_role() is distinct from 'coach' or sub !~ '^sub_[A-Za-z0-9]+$' then return null; end if;
  if st not in ('active', 'past_due', 'paused', 'ended') then return null; end if;
  select b.client_id, c.tier_id into cid, tid from billing_customer b join client c on c.id = b.client_id
   where b.stripe_customer_id = cus and c.coach_id = app_user_id();
  if cid is null then return null; end if;
  select n.ends_on into open_end from client_notice n
   where n.client_id = cid and n.withdrawn_at is null and n.ends_on >= today order by n.given_at desc limit 1;
  insert into subscription_mirror (client_id, stripe_subscription_id, tier_id, amount_pence, status, current_period_end, ends_on, cancel_at, updated_at)
  values (cid, sub, tid, greatest(coalesce(pence, 0), 0),
          case when st = 'active' and open_end is not null then 'ending' else st end,
          period_end, open_end, cancel, now())
  on conflict (client_id) do update set
    stripe_subscription_id = excluded.stripe_subscription_id, tier_id = excluded.tier_id, amount_pence = excluded.amount_pence,
    status = excluded.status, current_period_end = excluded.current_period_end,
    ends_on = coalesce(excluded.ends_on, case when excluded.status = 'ended' then subscription_mirror.ends_on end),
    cancel_at = excluded.cancel_at, updated_at = now();
  insert into audit_log (actor_id, client_id, action, target) values (app_user_id(), cid, 'stripe.subscription', st);
  return cid;
end $$;

create or replace function stripe_sync_invoice(cus text, inv text, issued date, pence int, st text)
returns uuid language plpgsql volatile security definer set search_path = public as $$
declare cid uuid;
begin
  if app_role() is distinct from 'coach' or inv !~ '^in_[A-Za-z0-9]+$' or st not in ('paid', 'failed', 'refunded') then return null; end if;
  select b.client_id into cid from billing_customer b join client c on c.id = b.client_id
   where b.stripe_customer_id = cus and c.coach_id = app_user_id();
  if cid is null then return null; end if;
  insert into invoice_mirror (id, client_id, issued_on, amount_pence, status) values (inv, cid, issued, greatest(coalesce(pence, 0), 0), st)
    on conflict (id) do update set status = excluded.status, amount_pence = excluded.amount_pence
    where invoice_mirror.client_id = excluded.client_id;
  return cid;
end $$;

-- ───────────────────────── 5. Rhys hears about notice ─────────────────────────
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
  if 'coach_notice' = any(have) then return; end if;
  alter table automation drop constraint automation_kind_check;
  execute 'alter table automation add constraint automation_kind_check check (kind in ('
    || (select string_agg(quote_literal(k), ', ' order by k) from unnest(have || array['coach_notice']) as k) || '))';
end $$;
