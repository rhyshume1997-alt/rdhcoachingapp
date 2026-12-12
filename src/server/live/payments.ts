import "server-only";
import { noticeEndDate, paymentLinkFor, paymentLinkProblem, portalLinkProblem } from "@/domain/business/billing";
import { all, asLogin, asUser, one, type Tx, type Who } from "../db";
import { isUuid } from "../crypto";
import { londonDate } from "../env";
import { customerEmail, subscription, subscriptionFacts, stripeApiOn, stripeWebhookSecret } from "../stripe";

/**
 * Payments in the live app. Rhys sets a monthly price and a Stripe payment link per tier, and one
 * customer portal link. A client sees their own tier's, pays in Stripe, changes card or bank details
 * in Stripe's portal, and gives notice here in one tap (a month: see noticeEndDate()). Postgres
 * works out the end date and keeps the notice (give_notice(), withdraw_notice()). Nothing here
 * holds a card or bank number. Stripe's own state reaches the app only through the signed webhook.
 */

export type ClientWho = Who & { clientId: string };

/* ------------------------------ Rhys ------------------------------ */

export interface PayPlan { tierId: string; name: string; pence: number | null; url: string | null; clients: number }
export interface NoticeRow {
  id: string;
  clientId: string;
  name: string;
  givenOn: string;
  endsOn: string;
  /** "period": the end of a paid period a month or more on; "month": a calendar month, no billing date known */
  rule: "period" | "month";
  reason: string | null;
  withdrawnAt: string | null;
  /** what Stripe says: whether there's a subscription, and the day Stripe will stop it, if set */
  stripe: { subscription: boolean; cancelAt: string | null };
}
export interface PaymentsBoard {
  today: string;
  plans: PayPlan[];
  portalUrl: string | null;
  notices: NoticeRow[];
  stripe: { webhook: boolean; api: boolean };
}

const NOTICE_COLS = `n.id, n.client_id "clientId", coalesce(cl.full_name, cl.preferred_name) name,
  to_char(n.given_on, 'YYYY-MM-DD') "givenOn", to_char(n.ends_on, 'YYYY-MM-DD') "endsOn", n.rule, n.reason,
  to_char(n.withdrawn_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') "withdrawnAt",
  (s.client_id is not null) "hasSub", to_char(s.cancel_at, 'YYYY-MM-DD') "cancelAt"`;
type NoticeDb = Omit<NoticeRow, "stripe"> & { hasSub: boolean; cancelAt: string | null };
const toNotice = (r: NoticeDb): NoticeRow => ({
  id: r.id, clientId: r.clientId, name: r.name, givenOn: r.givenOn, endsOn: r.endsOn, rule: r.rule, reason: r.reason, withdrawnAt: r.withdrawnAt,
  stripe: { subscription: r.hasSub, cancelAt: r.cancelAt },
});

/** Notice still running (not withdrawn, not ended), soonest end first. As Rhys, through RLS. */
export async function openNotices(c: Tx, today = londonDate()): Promise<NoticeRow[]> {
  return (await all<NoticeDb>(c, `
    select ${NOTICE_COLS}
      from client_notice n join client cl on cl.id = n.client_id
      left join subscription_mirror s on s.client_id = n.client_id
     where n.withdrawn_at is null and n.ends_on >= $1::date
     order by n.ends_on, n.given_at`, [today])).map(toNotice);
}

export async function paymentsBoard(coach: Who): Promise<PaymentsBoard> {
  const today = londonDate();
  return asUser(coach, async (c) => {
    const plans = await all<PayPlan>(c, `
      select t.id "tierId", t.name, p.monthly_pence pence, l.url,
             (select count(*)::int from client cl where cl.tier_id = t.id and cl.status in ('active', 'onboarding', 'paused')) clients
        from coaching_tier t
        left join tier_price p on p.tier_id = t.id
        left join payment_link l on l.tier_id = t.id and l.coach_id = t.coach_id
       where t.archived_at is null order by t.sort, t.name`);
    const portal = await one<{ url: string | null }>(c, "select portal_url url from billing_setting where coach_id = $1", [coach.userId]);
    // running notices, then the last 60 days of ended or withdrawn ones
    const notices = (await all<NoticeDb>(c, `
      select ${NOTICE_COLS}
        from client_notice n join client cl on cl.id = n.client_id
        left join subscription_mirror s on s.client_id = n.client_id
       where (n.withdrawn_at is null and n.ends_on >= $1::date)
          or coalesce((n.withdrawn_at at time zone 'Europe/London')::date, n.ends_on) >= $1::date - 60
       order by (n.withdrawn_at is null and n.ends_on >= $1::date) desc, n.ends_on, n.given_at desc`, [today])).map(toNotice);
    return { today, plans, portalUrl: portal?.url ?? null, notices, stripe: { webhook: stripeWebhookSecret() != null, api: stripeApiOn() } };
  });
}

export interface ClientPay {
  pence: number | null;
  linked: boolean;
  subscription: { status: string; periodEnd: string; cancelAt: string | null } | null;
  notices: NoticeRow[];
}

/** One client's price, what Stripe says, and their notices (newest first), for their page. */
export async function clientPayments(coach: Who, clientId: string): Promise<ClientPay | null> {
  if (!isUuid(clientId)) return null;
  return asUser(coach, async (c) => {
    const cl = await one<{ pence: number | null; linked: boolean }>(c, `
      select p.monthly_pence pence, exists (select 1 from billing_customer b where b.client_id = cl.id) linked
        from client cl left join tier_price p on p.tier_id = cl.tier_id where cl.id = $1`, [clientId]);
    if (!cl) return null;
    const sub = await one<NonNullable<ClientPay["subscription"]>>(c, `
      select status, to_char(current_period_end, 'YYYY-MM-DD') "periodEnd", to_char(cancel_at, 'YYYY-MM-DD') "cancelAt"
        from subscription_mirror where client_id = $1`, [clientId]);
    const notices = (await all<NoticeDb>(c, `
      select ${NOTICE_COLS}
        from client_notice n join client cl on cl.id = n.client_id
        left join subscription_mirror s on s.client_id = n.client_id
       where n.client_id = $1 order by n.given_at desc limit 12`, [clientId])).map(toNotice);
    return { pence: cl.pence, linked: cl.linked, subscription: sub, notices };
  });
}

type Res = { ok: true } | { ok: false; error: string };

/** A tier's monthly price and payment link. Blank clears either. Both checked here and in Postgres. */
export async function savePlan(coach: Who, tierId: string, pence: number | null, url: string): Promise<Res> {
  if (coach.role !== "coach") return { ok: false, error: "Only Rhys can set prices." };
  if (!isUuid(tierId)) return { ok: false, error: "Pick a tier." };
  if (pence != null && (!Number.isInteger(pence) || pence < 0 || pence > 1_000_000)) return { ok: false, error: "That price doesn't look right." };
  const link = url.trim();
  const bad = paymentLinkProblem(link);
  if (bad) return { ok: false, error: bad };
  return asUser(coach, async (c) => {
    if (!(await one(c, "select 1 from coaching_tier where id = $1 and archived_at is null", [tierId]))) return { ok: false, error: "Pick a tier." };
    if (pence == null) await c.query("delete from tier_price where tier_id = $1", [tierId]);
    else await c.query(`insert into tier_price (tier_id, coach_id, monthly_pence) values ($1, $2, $3)
      on conflict (tier_id) do update set monthly_pence = excluded.monthly_pence, updated_at = now()`, [tierId, coach.userId, pence]);
    if (!link) await c.query("delete from payment_link where tier_id = $1 and coach_id = $2", [tierId, coach.userId]);
    else await c.query(`insert into payment_link (coach_id, tier_id, url) values ($1, $2, $3)
      on conflict (coach_id, tier_id) do update set url = excluded.url`, [coach.userId, tierId, new URL(link).toString()]);
    await c.query("insert into audit_log (actor_id, client_id, action, target) values ($1, null, 'payments.plan', $2)", [coach.userId, tierId]);
    return { ok: true };
  });
}

/** Rhys's Stripe customer portal link. Blank clears it. */
export async function savePortal(coach: Who, url: string): Promise<Res> {
  if (coach.role !== "coach") return { ok: false, error: "Only Rhys can set this." };
  const link = url.trim();
  const bad = portalLinkProblem(link);
  if (bad) return { ok: false, error: bad };
  return asUser(coach, async (c) => {
    await c.query(`insert into billing_setting (coach_id, portal_url) values ($1, $2)
      on conflict (coach_id) do update set portal_url = excluded.portal_url, updated_at = now()`, [coach.userId, link ? new URL(link).toString() : null]);
    await c.query("insert into audit_log (actor_id, client_id, action) values ($1, null, 'payments.portal')", [coach.userId]);
    return { ok: true };
  });
}

/* ------------------------------ the client ------------------------------ */

export interface MyNotice { givenOn: string; endsOn: string; rule: "period" | "month"; ended: boolean }
export interface MyPayments {
  today: string;
  tier: string | null;
  pence: number | null;
  /** Rhys's payment link with their client id added, or null */
  payUrl: string | null;
  portalUrl: string | null;
  /** what Stripe last said about their subscription, if anything */
  subscription: { status: "active" | "past_due" | "ending" | "paused" | "ended"; periodEnd: string } | null;
  /** their notice: running, or ended. A withdrawn one isn't shown */
  notice: MyNotice | null;
  /** the day coaching would end if they gave notice today */
  preview: { endsOn: string; fromBillingDate: boolean };
}

export async function myPayments(who: ClientWho): Promise<MyPayments> {
  const today = londonDate();
  return asUser(who, async (c) => {
    const p = await one<{ tier_name: string | null; monthly_pence: number | null; pay_url: string | null; portal_url: string | null }>(c, "select * from my_payments()");
    const sub = await one<NonNullable<MyPayments["subscription"]>>(c,
      "select status, to_char(current_period_end, 'YYYY-MM-DD') \"periodEnd\" from subscription_mirror where client_id = $1", [who.clientId]);
    const n = await one<{ givenOn: string; endsOn: string; rule: "period" | "month" }>(c, `
      select to_char(given_on, 'YYYY-MM-DD') "givenOn", to_char(ends_on, 'YYYY-MM-DD') "endsOn", rule
        from client_notice where client_id = $1 and withdrawn_at is null order by given_at desc limit 1`, [who.clientId]);
    const live = sub && sub.status !== "ended" ? sub.periodEnd : null;
    return {
      today,
      tier: p?.tier_name ?? null,
      pence: p?.monthly_pence ?? null,
      payUrl: p?.pay_url ? paymentLinkFor(p.pay_url, who.clientId) : null,
      portalUrl: p?.portal_url ?? null,
      subscription: sub,
      notice: n ? { ...n, ended: n.endsOn < today } : null,
      preview: noticeEndDate(today, live),
    };
  });
}

export type NoticeResult = { ok: true; endsOn: string; rule: "period" | "month"; noticeId: string; coachId: string; name: string; subscriptionId: string | null } | { ok: false; error: string };

/** One tap. Postgres works out the end date; giving notice twice keeps the first. */
export async function giveMyNotice(who: ClientWho, reason: string | null): Promise<NoticeResult> {
  if (who.role !== "client") return { ok: false, error: "Only you can give your notice." };
  const r = typeof reason === "string" ? reason.trim().slice(0, 60) : "";
  return asUser(who, async (c) => {
    const d = await one<{ d: string | null }>(c, "select to_char(give_notice($1), 'YYYY-MM-DD') d", [r || null]);
    if (!d?.d) return { ok: false, error: "That didn't go. Try again." };
    const n = await one<{ id: string; rule: "period" | "month" }>(c, "select id, rule from client_notice where client_id = $1 and withdrawn_at is null order by given_at desc limit 1", [who.clientId]);
    const me = await one<{ coach_id: string; name: string }>(c, "select coach_id, coalesce(full_name, preferred_name) name from client where id = $1", [who.clientId]);
    const s = await one<{ id: string }>(c, "select stripe_subscription_id id from subscription_mirror where client_id = $1 and status <> 'ended'", [who.clientId]);
    return { ok: true, endsOn: d.d, rule: n!.rule, noticeId: n!.id, coachId: me!.coach_id, name: me!.name, subscriptionId: s?.id ?? null };
  });
}

export type WithdrawResult = { ok: true; coachId: string; name: string; subscriptionId: string | null } | { ok: false; error: string };

export async function withdrawMyNotice(who: ClientWho): Promise<WithdrawResult> {
  if (who.role !== "client") return { ok: false, error: "Only you can withdraw your notice." };
  return asUser(who, async (c) => {
    const done = await one<{ ok: boolean }>(c, "select withdraw_notice() ok");
    if (!done?.ok) return { ok: false, error: "There's no notice to withdraw." };
    const me = await one<{ coach_id: string; name: string }>(c, "select coach_id, coalesce(full_name, preferred_name) name from client where id = $1", [who.clientId]);
    const s = await one<{ id: string }>(c, "select stripe_subscription_id id from subscription_mirror where client_id = $1 and status <> 'ended'", [who.clientId]);
    return { ok: true, coachId: me!.coach_id, name: me!.name, subscriptionId: s?.id ?? null };
  });
}

/* ------------------------------ Stripe's webhook ------------------------------ */

type Ev = { id?: unknown; type?: unknown; data?: { object?: Record<string, unknown> } };
const str = (v: unknown) => (typeof v === "string" ? v : null);
const idOf = (v: unknown) => str(v) ?? str((v as { id?: unknown } | null)?.id);
const day = (unix: unknown) => (typeof unix === "number" ? londonDate(new Date(unix * 1000)) : null);

/**
 * One verified Stripe event into the mirrors, as Rhys (the webhook has no person behind it, so it
 * acts as each coach in turn, like the reminder tick; the stripe_sync_*() functions only ever touch
 * that coach's own clients). Matches by email. Returns what happened, for the response.
 */
export async function applyStripeEvent(e: Ev): Promise<"synced" | "no match" | "ignored"> {
  const type = str(e.type) ?? "";
  const o = e.data?.object ?? {};
  const coaches = await asLogin((c) => all<{ id: string }>(c, "select coach_user_ids() id"));
  for (const { id } of coaches) {
    const coach: Who = { userId: id, role: "coach" };
    const r = await applyFor(coach, type, o);
    if (r !== "no match") return r;
  }
  return coaches.length ? "no match" : "ignored";
}

async function customerFor(c: Tx, customer: string | null, email: string | null): Promise<string | null> {
  if (!customer) return null;
  const known = await one<{ id: string | null }>(c, "select stripe_sync_customer($1, $2) id", [customer, email]);
  if (known?.id) return known.id;
  // only the id came with the event: ask Stripe for the email (needs the secret key)
  const mail = email ?? (await customerEmail(customer));
  return mail ? (await one<{ id: string | null }>(c, "select stripe_sync_customer($1, $2) id", [customer, mail]))?.id ?? null : null;
}

async function syncSubscription(c: Tx, sub: Record<string, unknown>, deleted: boolean): Promise<boolean> {
  const f = subscriptionFacts(sub, deleted);
  if (!f) return false;
  if (!(await customerFor(c, f.customer, null))) return false;
  const r = await one<{ id: string | null }>(c, "select stripe_sync_subscription($1, $2, $3, $4, $5::date, $6::date) id", [f.customer, f.id, f.status, f.pence, f.periodEnd, f.cancelAt]);
  return Boolean(r?.id);
}

async function applyFor(coach: Who, type: string, o: Record<string, unknown>): Promise<"synced" | "no match" | "ignored"> {
  if (type === "customer.created" || type === "customer.updated") {
    return asUser(coach, async (c) => ((await customerFor(c, idOf(o.id), str(o.email))) ? "synced" : "no match"));
  }
  if (type === "checkout.session.completed") {
    const email = str((o.customer_details as { email?: unknown } | undefined)?.email) ?? str(o.customer_email);
    const subId = idOf(o.subscription);
    // the subscription's full details aren't in this event: fetch them if the key's there
    const sub = subId && stripeApiOn() ? await subscription(subId) : null;
    return asUser(coach, async (c) => {
      if (!(await customerFor(c, idOf(o.customer), email))) return "no match";
      if (sub) await syncSubscription(c, sub, false);
      return "synced";
    });
  }
  if (type.startsWith("customer.subscription.")) {
    return asUser(coach, async (c) => ((await syncSubscription(c, o, type === "customer.subscription.deleted")) ? "synced" : "no match"));
  }
  if (type === "invoice.paid" || type === "invoice.payment_succeeded" || type === "invoice.payment_failed") {
    const inv = idOf(o.id), cus = idOf(o.customer), issued = day(o.created);
    if (!inv || !cus || !issued) return "ignored";
    const pence = type === "invoice.payment_failed" ? Number(o.amount_due ?? 0) : Number(o.amount_paid ?? 0);
    return asUser(coach, async (c) => {
      if (!(await customerFor(c, cus, str(o.customer_email)))) return "no match";
      const r = await one<{ id: string | null }>(c, "select stripe_sync_invoice($1, $2, $3::date, $4, $5) id", [cus, inv, issued, pence, type === "invoice.payment_failed" ? "failed" : "paid"]);
      return r?.id ? "synced" : "no match";
    });
  }
  if (type === "charge.refunded") {
    const inv = idOf(o.invoice), cus = idOf(o.customer), issued = day(o.created);
    if (!inv || !cus || !issued || o.refunded !== true) return "ignored";
    return asUser(coach, async (c) => {
      const r = await one<{ id: string | null }>(c, "select stripe_sync_invoice($1, $2, $3::date, $4, 'refunded') id", [cus, inv, issued, Number(o.amount ?? 0)]);
      return r?.id ? "synced" : "no match";
    });
  }
  return "ignored";
}
