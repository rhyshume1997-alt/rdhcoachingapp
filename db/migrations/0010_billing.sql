-- Payments and bring a friend, live. Stripe holds the money and the card and bank details. These
-- rows only mirror ids and statuses. app_rw still can't write the mirror tables: the webhook handler,
-- which runs as Rhys (app.role = coach), writes them through the functions below, each of which
-- checks the client is one of Rhys's. Clients write nothing here except give_notice(),
-- withdraw_notice() and their own referral code.

-- Stripe events already handled. Stripe can send an event more than once.
create table stripe_event (
  id              text primary key check (id like 'evt_%'),
  kind            text not null check (length(kind) <= 80),
  handled_at      timestamptz not null default now()
);
alter table stripe_event enable row level security; alter table stripe_event force row level security;
revoke all on stripe_event from app_rw;

-- Card or bank fingerprints (Stripe's hash, not the number), only for the same-card referral check.
-- Nobody reads these through the app: no policies, no grants.
create table billing_fingerprint (
  client_id       uuid primary key references client(id),
  fingerprint     text not null check (length(fingerprint) between 8 and 64)
);
alter table billing_fingerprint enable row level security; alter table billing_fingerprint force row level security;
revoke all on billing_fingerprint from app_rw;

-- What still has to be told to Stripe after a notice or a change of mind (the tick retries it).
alter table subscription_mirror add column stripe_sync text check (stripe_sync in ('cancel', 'resume'));
-- The price on each payment link, read from Stripe when Rhys saves it.
alter table payment_link add column amount_pence int check (amount_pence >= 0);
alter table payment_link add column price_interval text check (price_interval in ('day', 'week', 'month', 'year'));
-- The Stripe coupon behind the friend's discount, made when Rhys saves the offer.
alter table referral_offer add column friend_coupon_id text check (length(friend_coupon_id) between 1 and 80);
alter table referral_offer add column friend_coupon_percent int check (friend_coupon_percent between 0 and 50);
-- The friend's discount on this code, so a code made before Rhys changed the offer gets remade.
alter table referral_code add column friend_percent int check (friend_percent between 0 and 50);

create or replace function _is_my_billing_client(cid uuid) returns boolean language sql stable
  security definer set search_path = public as $$
  select app_role() = 'coach' and exists (select 1 from client c where c.id = cid and c.coach_id = app_user_id())
$$;
revoke all on function _is_my_billing_client(uuid) from public;

-- First time this event has been handled? Records it. Rhys's server only.
create or replace function stripe_event_done(eid text, k text) returns boolean language plpgsql volatile
  security definer set search_path = public as $$
begin
  if app_role() <> 'coach' then return false; end if;
  insert into stripe_event (id, kind) values (eid, left(k, 80)) on conflict (id) do nothing;
  return found;
end $$;
create or replace function stripe_event_seen(eid text) returns boolean language sql stable
  security definer set search_path = public as $$
  select app_role() = 'coach' and exists (select 1 from stripe_event where id = eid)
$$;

create or replace function stripe_set_customer(cid uuid, cus text, fp text) returns boolean language plpgsql volatile
  security definer set search_path = public as $$
begin
  if not _is_my_billing_client(cid) then return false; end if;
  insert into billing_customer (client_id, stripe_customer_id) values (cid, cus)
  on conflict (client_id) do update set stripe_customer_id = excluded.stripe_customer_id;
  if fp is not null then
    insert into billing_fingerprint (client_id, fingerprint) values (cid, fp)
    on conflict (client_id) do update set fingerprint = excluded.fingerprint;
  end if;
  return true;
end $$;

-- Mirror a subscription as Stripe has it. A notice given in the app that Stripe hasn't caught up
-- with yet stays a notice (and a change of mind stays withdrawn); a cancel set in Stripe's dashboard
-- shows up as ending.
create or replace function stripe_set_subscription(cid uuid, sid text, amount int, st text, period_end date,
  kind text, last4 text, cancel_at_end boolean) returns text language plpgsql volatile
  security definer set search_path = public as $$
declare prev subscription_mirror; next_status text;
begin
  if not _is_my_billing_client(cid) then return null; end if;
  select * into prev from subscription_mirror where client_id = cid;
  next_status := case
    when st = 'ended' then 'ended'
    when prev.stripe_subscription_id = sid and prev.stripe_sync = 'cancel' then 'ending'
    when prev.stripe_subscription_id = sid and prev.stripe_sync = 'resume' then st
    when cancel_at_end then 'ending'
    else st end;
  insert into subscription_mirror (client_id, stripe_subscription_id, tier_id, amount_pence, status, current_period_end,
                                   method_kind, method_last4, ends_on, updated_at)
  values (cid, sid, (select tier_id from client where id = cid), amount, next_status, period_end, kind, last4,
          case when next_status = 'ending' then period_end end, now())
  on conflict (client_id) do update set
    stripe_subscription_id = excluded.stripe_subscription_id,
    tier_id = coalesce(subscription_mirror.tier_id, excluded.tier_id),
    amount_pence = excluded.amount_pence, status = excluded.status, current_period_end = excluded.current_period_end,
    method_kind = coalesce(excluded.method_kind, subscription_mirror.method_kind),
    method_last4 = coalesce(excluded.method_last4, subscription_mirror.method_last4),
    ends_on = case when excluded.status = 'ending' then excluded.current_period_end
                   when excluded.status = 'ended' then coalesce(subscription_mirror.ends_on, current_date) end,
    notice_given_at = case when excluded.status in ('ending', 'ended') then subscription_mirror.notice_given_at end,
    end_reason = case when excluded.status in ('ending', 'ended') then subscription_mirror.end_reason end,
    stripe_sync = case when excluded.status = 'ended' or subscription_mirror.stripe_subscription_id <> excluded.stripe_subscription_id then null
                       when subscription_mirror.stripe_sync = 'cancel' and cancel_at_end then null
                       when subscription_mirror.stripe_sync = 'resume' and not cancel_at_end then null
                       else subscription_mirror.stripe_sync end,
    updated_at = now();
  return prev.status;
end $$;

create or replace function stripe_set_invoice(iid text, cid uuid, issued date, amount int, st text) returns boolean
  language plpgsql volatile security definer set search_path = public as $$
begin
  if not _is_my_billing_client(cid) then return false; end if;
  insert into invoice_mirror (id, client_id, issued_on, amount_pence, status) values (iid, cid, issued, amount, st)
  on conflict (id) do update set amount_pence = excluded.amount_pence,
    status = case when invoice_mirror.status = 'refunded' then 'refunded' else excluded.status end
  where invoice_mirror.client_id = excluded.client_id;
  return true;
end $$;

-- Stripe has been told about the notice (or the change of mind). The client's own call or Rhys's tick.
create or replace function stripe_sync_done(cid uuid, what text) returns boolean language sql volatile
  security definer set search_path = public as $$
  with u as (update subscription_mirror set stripe_sync = null
              where client_id = cid and stripe_sync = what and (_is_my_billing_client(cid) or client_id = (select id from my_client()))
              returning 1)
  select exists (select 1 from u)
$$;

-- One step, as before, and now also marks it for Stripe.
create or replace function give_notice(reason text) returns date language sql volatile
  security definer set search_path = public as $$
  update subscription_mirror s set status = 'ending', ends_on = s.current_period_end, notice_given_at = now(),
         end_reason = left(reason, 60), stripe_sync = 'cancel', updated_at = now()
   from my_client() c where s.client_id = c.id and s.status in ('active', 'past_due', 'paused')
  returning s.ends_on
$$;
create or replace function withdraw_notice() returns boolean language sql volatile
  security definer set search_path = public as $$
  with u as (update subscription_mirror s set status = 'active', ends_on = null, notice_given_at = null, end_reason = null,
                    stripe_sync = 'resume', updated_at = now()
              from my_client() c where s.client_id = c.id and s.status = 'ending' and s.ends_on >= current_date returning 1)
  select exists (select 1 from u)
$$;

-- A client's own referral code (made in Stripe first), or Rhys making one for them.
create or replace function referral_code_set(cid uuid, c text, promo text, pct int) returns boolean language plpgsql volatile
  security definer set search_path = public as $$
begin
  if not (_is_my_billing_client(cid) or cid = (select id from my_client())) then return false; end if;
  insert into referral_code (client_id, code, stripe_promotion_code_id, friend_percent) values (cid, c, promo, pct)
  on conflict (client_id) do update set code = excluded.code, stripe_promotion_code_id = excluded.stripe_promotion_code_id,
    friend_percent = excluded.friend_percent;
  return true;
end $$;

-- A friend paid with a referral code. Blocked (never rewarded) for the same person, a returning
-- client or, later, the same card. One referral per friend, ever.
create or replace function referral_record(friend uuid, promo text, returning_client boolean, friend_email text) returns text
  language plpgsql volatile security definer set search_path = public as $$
declare ref uuid; ref_email text; norm_f text; norm_r text; why text;
begin
  if not _is_my_billing_client(friend) then return null; end if;
  select rc.client_id into ref from referral_code rc join client c on c.id = rc.client_id
   where rc.stripe_promotion_code_id = promo and c.coach_id = app_user_id();
  if ref is null then return null; end if;
  select u.email into ref_email from client c join app_user u on u.id = c.user_id where c.id = ref;
  norm_f := regexp_replace(lower(trim(coalesce(friend_email, ''))), '\+[^@]*@', '@');
  norm_r := regexp_replace(lower(trim(coalesce(ref_email, ''))), '\+[^@]*@', '@');
  why := case when ref = friend or (norm_f <> '' and norm_f = norm_r) then 'self'
              when returning_client then 'returning_client' end;
  insert into referral (id, referrer_client_id, friend_client_id, status, blocked_reason)
  values (gen_random_uuid(), ref, friend, case when why is null then 'joined' else 'blocked' end, why)
  on conflict (friend_client_id) do nothing;
  return coalesce(why, 'joined');
end $$;

-- The friend's first payment cleared. Same card or bank account as the referrer blocks it.
create or replace function referral_paid(friend uuid) returns text language plpgsql volatile
  security definer set search_path = public as $$
declare r referral; same boolean;
begin
  if not _is_my_billing_client(friend) then return null; end if;
  select * into r from referral where friend_client_id = friend and status = 'joined';
  if r.id is null then return null; end if;
  select exists (select 1 from billing_fingerprint a join billing_fingerprint b on a.fingerprint = b.fingerprint
                  where a.client_id = r.referrer_client_id and b.client_id = friend) into same;
  if same then
    update referral set status = 'blocked', blocked_reason = 'same_card' where id = r.id;
    return 'blocked';
  end if;
  update referral set status = 'paid', paid_at = now() where id = r.id;
  return 'paid';
end $$;

-- The referrer's discount went on in Stripe.
create or replace function referral_rewarded(rid uuid) returns boolean language sql volatile
  security definer set search_path = public as $$
  with u as (update referral r set status = 'rewarded', rewarded_at = now()
              where r.id = rid and r.status = 'paid' and _is_my_billing_client(r.referrer_client_id) returning 1)
  select exists (select 1 from u)
$$;

grant execute on function stripe_event_done(text, text), stripe_event_seen(text), stripe_set_customer(uuid, text, text),
  stripe_set_subscription(uuid, text, int, text, date, text, text, boolean), stripe_set_invoice(text, uuid, date, int, text),
  stripe_sync_done(uuid, text), referral_code_set(uuid, text, text, int), referral_record(uuid, text, boolean, text),
  referral_paid(uuid), referral_rewarded(uuid) to app_rw;

-- A client can read the payment link for their own tier, to start paying. Nobody else's.
create policy pl_client_read on payment_link for select using (on_tier(tier_id));
