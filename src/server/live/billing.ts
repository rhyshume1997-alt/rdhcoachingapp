import "server-only";
import { END_REASONS, offerProblems, paymentLinkFor, paymentLinkProblem, referralCode, ukMobile, whatsAppLink } from "@/domain/business/billing";
import { all, asLogin, asUser, one, type Who } from "../db";
import { isUuid } from "../crypto";
import { appUrl, londonDate } from "../env";
import { emailConfigured, noticeEmail, sendEmail } from "../email";
import {
  StripeError, applyReward, findPaymentLink, getCheckoutSession, getInvoice, getSubscription, makeFriendCoupon, makePromotionCode,
  portalUrl, setCancelAtPeriodEnd, stripeConfigured, stripeMode, stripeWebhookConfigured, subSummary, type StripeEvent,
} from "../stripe";
import { tellCoach } from "./reminders";

/**
 * Payments and bring a friend. Stripe holds the money; these functions mirror what Stripe says
 * (through the webhook), tell Stripe about notices given in the app, and hand out codes.
 * Every write to the mirror goes through a Postgres function that checks the client is Rhys's.
 */

const asCoach = (id: string): Who => ({ userId: id, role: "coach" });
const fmtDate = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const iso = (d: unknown) => (d instanceof Date ? d.toISOString().slice(0, 10) : typeof d === "string" ? d.slice(0, 10) : null);
const firstName = (n: string) => n.trim().split(/\s+/)[0] ?? n;

async function coachIds(): Promise<string[]> {
  return (await asLogin((c) => all<{ id: string }>(c, "select coach_user_ids() id"))).map((r) => r.id);
}

/** Which coach a client belongs to, found the way RLS would let each coach see it. */
async function coachForClient(clientId: string): Promise<Who | null> {
  if (!isUuid(clientId)) return null;
  for (const id of await coachIds()) {
    const hit = await asUser(asCoach(id), (c) => one(c, "select 1 from client where id = $1", [clientId]));
    if (hit) return asCoach(id);
  }
  return null;
}
async function clientForCustomer(customer: string): Promise<{ coach: Who; clientId: string } | null> {
  for (const id of await coachIds()) {
    const hit = await asUser(asCoach(id), (c) => one<{ client_id: string }>(c, "select client_id from billing_customer where stripe_customer_id = $1", [customer]));
    if (hit) return { coach: asCoach(id), clientId: hit.client_id };
  }
  return null;
}

/* --------------------------------- webhook --------------------------------- */

/** Pulls the subscription from Stripe and mirrors it. Returns the client's status before. */
async function syncSubscription(coach: Who, clientId: string, subId: string): Promise<{ prev: string | null; now: string | null; latestInvoice: string | null; email: string | null }> {
  const s = subSummary(await getSubscription(subId));
  if (!s.status) return { prev: null, now: null, latestInvoice: s.latestInvoice, email: s.customerEmail };
  const prev = await asUser(coach, async (c) => {
    if (s.customer) await c.query("select stripe_set_customer($1, $2, $3)", [clientId, s.customer, s.fingerprint]);
    const r = await one<{ prev: string | null }>(c, "select stripe_set_subscription($1, $2, $3, $4, $5, $6, $7, $8) prev",
      [clientId, s.id, s.amountPence, s.status, s.periodEnd, s.kind, s.last4, s.cancelAtEnd]);
    return r?.prev ?? null;
  });
  const now = await asUser(coach, (c) => one<{ status: string }>(c, "select status from subscription_mirror where client_id = $1", [clientId]));
  return { prev, now: now?.status ?? null, latestInvoice: s.latestInvoice, email: s.customerEmail };
}

async function syncInvoice(coach: Who, clientId: string, invoiceId: string): Promise<string | null> {
  const inv = await getInvoice(invoiceId);
  const st = inv.status === "paid" ? "paid" : inv.status === "open" || inv.status === "uncollectible" ? "failed" : null;
  if (!st) return inv.subscription;
  const amount = st === "paid" ? inv.amount_paid : inv.amount_due;
  await asUser(coach, async (c) => {
    await c.query("select stripe_set_invoice($1, $2, $3, $4, $5)", [inv.id, clientId, new Date(inv.created * 1000).toISOString().slice(0, 10), amount, st]);
    if (st === "paid" && inv.amount_paid > 0) await c.query("select referral_paid($1)", [clientId]);
  });
  return inv.subscription;
}

async function nameOf(coach: Who, clientId: string): Promise<string> {
  return (await asUser(coach, (c) => one<{ name: string }>(c, "select preferred_name name from client where id = $1", [clientId])))?.name ?? "A client";
}

/** A payment just failed: Rhys hears once a day at most, per client. */
async function tellIfFailed(coach: Who, clientId: string, r: { prev: string | null; now: string | null }) {
  if (r.now !== "past_due" || r.prev === "past_due") return;
  const name = firstName(await nameOf(coach, clientId));
  await tellCoach(coach, "billing", `billing:failed:${clientId}:${londonDate()}`, `${name}'s payment didn't go through`, "Stripe will try again. Worth a quick message.", "/rhys/business").catch(() => null);
}

/**
 * One Stripe event, already checked against its signature. Only the ids in it are used: the objects
 * are fetched again from Stripe. Unknown customers are ignored (the checkout event links them).
 */
export async function handleStripeEvent(e: StripeEvent): Promise<"done" | "seen" | "ignored"> {
  const ids = await coachIds();
  if (!ids.length) return "ignored";
  const anyCoach = asCoach(ids[0]!);
  if (await asUser(anyCoach, (c) => one<{ seen: boolean }>(c, "select stripe_event_seen($1) seen", [e.id])).then((r) => r?.seen)) return "seen";
  const o = e.data.object as Record<string, unknown>;
  let out: "done" | "ignored" = "ignored";

  if (e.type === "checkout.session.completed") {
    const ref = typeof o.client_reference_id === "string" ? o.client_reference_id : null;
    const coach = ref ? await coachForClient(ref) : null;
    if (coach && ref && typeof o.id === "string") {
      const cs = await getCheckoutSession(o.id);
      if (cs.mode === "subscription" && cs.subscription) {
        const before = await asUser(coach, (c) => one<{ sid: string; status: string }>(c, "select stripe_subscription_id sid, status from subscription_mirror where client_id = $1", [ref]));
        const paidBefore = await asUser(coach, (c) => one(c, "select 1 from invoice_mirror where client_id = $1 and status = 'paid' and issued_on < current_date - 2 limit 1", [ref]));
        const r = await syncSubscription(coach, ref, cs.subscription);
        const promo = cs.total_details?.breakdown?.discounts?.map((d) => d.discount.promotion_code).find((p): p is string => typeof p === "string");
        if (promo) {
          const returning = Boolean((before && before.sid !== cs.subscription) || paidBefore);
          await asUser(coach, (c) => c.query("select referral_record($1, $2, $3, $4)", [ref, promo, returning, cs.customer_details?.email ?? r.email]));
        }
        // after the referral is in, so a first payment that's already cleared moves it on
        if (r.latestInvoice) await syncInvoice(coach, ref, r.latestInvoice);
        out = "done";
      }
    }
  } else if (e.type.startsWith("customer.subscription.")) {
    const cus = typeof o.customer === "string" ? o.customer : null;
    const hit = cus ? await clientForCustomer(cus) : null;
    if (hit && typeof o.id === "string") {
      await tellIfFailed(hit.coach, hit.clientId, await syncSubscription(hit.coach, hit.clientId, o.id));
      out = "done";
    }
  } else if (e.type === "invoice.paid" || e.type === "invoice.payment_failed" || e.type === "invoice.payment_succeeded") {
    const cus = typeof o.customer === "string" ? o.customer : null;
    const hit = cus ? await clientForCustomer(cus) : null;
    if (hit && typeof o.id === "string") {
      const sid = await syncInvoice(hit.coach, hit.clientId, o.id);
      if (sid) await tellIfFailed(hit.coach, hit.clientId, await syncSubscription(hit.coach, hit.clientId, sid));
      out = "done";
    }
  } else if (e.type === "charge.refunded") {
    const cus = typeof o.customer === "string" ? o.customer : null;
    const inv = typeof o.invoice === "string" ? o.invoice : null;
    const hit = cus && inv && o.refunded === true ? await clientForCustomer(cus) : null;
    if (hit && inv) {
      const i = await getInvoice(inv);
      await asUser(hit.coach, (c) => c.query("select stripe_set_invoice($1, $2, $3, $4, 'refunded')", [i.id, hit.clientId, new Date(i.created * 1000).toISOString().slice(0, 10), i.amount_paid]));
      out = "done";
    }
  }

  await asUser(anyCoach, (c) => c.query("select stripe_event_done($1, $2)", [e.id, e.type]));
  return out;
}

/* ---------------------------------- tick ---------------------------------- */

/**
 * Every couple of minutes: tell Stripe about notices it hasn't heard of, make the friend coupon if
 * Rhys switched the offer on before Stripe was connected, and give rewards that are due (the
 * friend's first payment cleared 14+ days ago and they're still with Rhys).
 */
export async function runBillingTick(): Promise<{ synced: number; rewarded: number }> {
  if (!stripeConfigured()) return { synced: 0, rewarded: 0 };
  let synced = 0, rewarded = 0;
  for (const id of await coachIds()) {
    const coach = asCoach(id);
    const todo = await asUser(coach, (c) => all<{ client_id: string; sid: string; what: "cancel" | "resume" }>(c,
      "select client_id, stripe_subscription_id sid, stripe_sync what from subscription_mirror where stripe_sync is not null and status <> 'ended'"));
    for (const t of todo) {
      try {
        await setCancelAtPeriodEnd(t.sid, t.what === "cancel");
        await asUser(coach, (c) => c.query("select stripe_sync_done($1, $2)", [t.client_id, t.what]));
        synced++;
      } catch (e) { console.error("stripe notice sync failed", e instanceof StripeError ? e.status : e); }
    }
    await ensureFriendCoupon(coach).catch((e) => console.error("friend coupon failed", e instanceof StripeError ? e.status : e));
    const due = await asUser(coach, (c) => all<{ id: string; sid: string; pct: number }>(c, `
      select r.id, ref.stripe_subscription_id sid, o.referrer_percent_off pct
        from referral r
        join subscription_mirror ref on ref.client_id = r.referrer_client_id and ref.status in ('active', 'past_due')
        join subscription_mirror fr on fr.client_id = r.friend_client_id and fr.status in ('active', 'ending', 'past_due')
        join client c on c.id = r.referrer_client_id
        join referral_offer o on o.coach_id = c.coach_id and o.enabled and o.referrer_percent_off > 0
       where r.status = 'paid' and r.paid_at <= now() - interval '14 days'
         and not exists (select 1 from invoice_mirror i where i.client_id = r.friend_client_id and i.status = 'refunded')`));
    for (const r of due) {
      try {
        await applyReward(r.sid, r.pct, r.id);
        await asUser(coach, (c) => c.query("select referral_rewarded($1)", [r.id]));
        rewarded++;
      } catch (e) { console.error("referral reward failed", e instanceof StripeError ? e.status : e); }
    }
  }
  return { synced, rewarded };
}

async function ensureFriendCoupon(coach: Who): Promise<void> {
  const o = await asUser(coach, (c) => one<{ enabled: boolean; pct: number; coupon: string | null; cpct: number | null }>(c,
    "select enabled, friend_percent_off pct, friend_coupon_id coupon, friend_coupon_percent cpct from referral_offer where coach_id = $1", [coach.userId]));
  if (!o || !o.enabled || o.pct <= 0 || (o.coupon && o.cpct === o.pct)) return;
  const coupon = await makeFriendCoupon(o.pct, coach.userId);
  await asUser(coach, (c) => c.query("update referral_offer set friend_coupon_id = $2, friend_coupon_percent = $3 where coach_id = $1", [coach.userId, coupon, o.pct]));
}

/* ------------------------------ the client's side ------------------------------ */

type SubStatus = "active" | "past_due" | "ending" | "paused" | "ended";
export interface PlanData {
  sub: { status: SubStatus; amountPence: number; nextPaymentOn: string; endsOn: string | null; methodKind: "card" | "bacs" | null; last4: string | null } | null;
  invoices: { id: string; date: string; amountPence: number; status: "paid" | "failed" | "refunded" }[];
  /** Rhys's payment link for their tier, with their id on it, when they've no plan running. */
  startLink: string | null;
  canManage: boolean;
  testMode: boolean;
  whatsapp: string | null;
  referOn: boolean;
}

export async function myPlan(s: Who & { clientId: string; email: string; name: string }): Promise<PlanData> {
  return asUser(s, async (c) => {
    const sub = await one<{ status: SubStatus; amount_pence: number; current_period_end: Date; ends_on: Date | null; method_kind: "card" | "bacs" | null; method_last4: string | null }>(c,
      "select status, amount_pence, current_period_end, ends_on, method_kind, method_last4 from subscription_mirror where client_id = $1", [s.clientId]);
    const invoices = await all<{ id: string; issued_on: Date; amount_pence: number; status: "paid" | "failed" | "refunded" }>(c,
      "select id, issued_on, amount_pence, status from invoice_mirror where client_id = $1 order by issued_on desc, id desc limit 24", [s.clientId]);
    const link = await one<{ url: string }>(c, "select pl.url from payment_link pl join client cl on cl.tier_id = pl.tier_id where cl.id = $1", [s.clientId]);
    const hasCustomer = Boolean(await one(c, "select 1 from billing_customer where client_id = $1", [s.clientId]));
    const wa = await one<{ whatsapp: string | null; whatsapp_on: boolean }>(c, "select whatsapp, whatsapp_on from coach_contact limit 1");
    const offer = await one<{ enabled: boolean }>(c, "select enabled from referral_offer limit 1");
    const running = sub && sub.status !== "ended";
    let startLink: string | null = null;
    if (!running && link?.url) {
      const u = new URL(paymentLinkFor(link.url, s.clientId));
      if (s.email) u.searchParams.set("prefilled_email", s.email);
      startLink = u.toString();
    }
    return {
      sub: sub ? { status: sub.status, amountPence: sub.amount_pence, nextPaymentOn: iso(sub.current_period_end)!, endsOn: iso(sub.ends_on), methodKind: sub.method_kind, last4: sub.method_last4 } : null,
      invoices: invoices.map((i) => ({ id: i.id, date: iso(i.issued_on)!, amountPence: i.amount_pence, status: i.status })),
      startLink,
      canManage: hasCustomer && stripeConfigured(),
      testMode: stripeMode() === "test",
      whatsapp: wa?.whatsapp_on && wa.whatsapp ? whatsAppLink(wa.whatsapp, firstName(s.name)) : null,
      referOn: Boolean(offer?.enabled && stripeConfigured()),
    };
  });
}

/** Stripe's page for card or bank details. */
export async function myPortalUrl(s: Who & { clientId: string }): Promise<string | null> {
  if (!stripeConfigured()) return null;
  const cus = await asUser(s, (c) => one<{ id: string }>(c, "select stripe_customer_id id from billing_customer where client_id = $1", [s.clientId]));
  if (!cus) return null;
  return portalUrl(cus.id, `${appUrl()}/app/plan`);
}

/**
 * One step: the plan ends when the paid period does. Written in Postgres first (so it counts even if
 * Stripe is slow), then Stripe is told (the tick retries if it wasn't), then Rhys, then an email.
 */
export async function endMyCoaching(s: Who & { clientId: string; coachId: string; email: string; name: string }, reason: string): Promise<{ endsOn: string } | { error: string }> {
  const why = (END_REASONS as readonly string[]).includes(reason) ? reason : null;
  const r = await asUser(s, (c) => one<{ ends_on: Date | null }>(c, "select give_notice($1) ends_on", [why]));
  const endsOn = iso(r?.ends_on);
  if (!endsOn) return { error: "There's no running plan to end." };
  await syncNotice(s, "cancel");
  const coach = asCoach(s.coachId);
  await tellCoach(coach, "billing", `billing:notice:${s.clientId}:${endsOn}`, `${firstName(s.name)} has ended their coaching`, `It ends on ${fmtDate(endsOn)}.${why ? ` Reason: ${why}.` : ""}`, "/rhys/business").catch(() => null);
  if (s.email && emailConfigured()) await sendEmail(noticeEmail(fmtDate(endsOn), `${appUrl()}/app/plan`, `${s.clientId}:${endsOn}`, s.email)).catch(() => null);
  return { endsOn };
}

export async function keepMyCoaching(s: Who & { clientId: string; coachId: string; name: string }): Promise<boolean> {
  const r = await asUser(s, (c) => one<{ ok: boolean }>(c, "select withdraw_notice() ok"));
  if (!r?.ok) return false;
  await syncNotice(s, "resume");
  await tellCoach(asCoach(s.coachId), "billing", `billing:kept:${s.clientId}:${Date.now()}`, `${firstName(s.name)} is staying on`, "They took their notice back. Payments carry on as normal.", "/rhys/business").catch(() => null);
  return true;
}

async function syncNotice(s: Who & { clientId: string }, what: "cancel" | "resume") {
  if (!stripeConfigured()) return;
  const sub = await asUser(s, (c) => one<{ sid: string }>(c, "select stripe_subscription_id sid from subscription_mirror where client_id = $1 and stripe_sync = $2", [s.clientId, what]));
  if (!sub) return;
  try {
    await setCancelAtPeriodEnd(sub.sid, what === "cancel");
    await asUser(s, (c) => c.query("select stripe_sync_done($1, $2)", [s.clientId, what]));
  } catch (e) {
    console.error("stripe notice sync failed; the tick will retry", e instanceof StripeError ? e.status : e);
  }
}

export interface ReferData { on: boolean; friendPercentOff: number; referrerPercentOff: number; code: string | null; counts: { joined: number; paid: number; rewarded: number } }

/** Counts only, never who. */
export async function myReferral(s: Who & { clientId: string }): Promise<ReferData> {
  return asUser(s, async (c) => {
    const o = await one<{ enabled: boolean; friend_percent_off: number; referrer_percent_off: number; friend_coupon_percent: number | null }>(c,
      "select enabled, friend_percent_off, referrer_percent_off, friend_coupon_percent from referral_offer limit 1");
    const code = await one<{ code: string; friend_percent: number | null }>(c, "select code, friend_percent from referral_code where client_id = $1", [s.clientId]);
    const n = await one<{ joined: number; paid: number; rewarded: number }>(c, "select * from my_referral_counts()");
    const on = Boolean(o?.enabled && stripeConfigured());
    return {
      on, friendPercentOff: o?.friend_percent_off ?? 0, referrerPercentOff: o?.referrer_percent_off ?? 0,
      code: code && code.friend_percent === o?.friend_percent_off ? code.code : null,
      counts: { joined: n?.joined ?? 0, paid: n?.paid ?? 0, rewarded: n?.rewarded ?? 0 },
    };
  });
}

/** Makes (or remakes, after Rhys changes the friend's discount) the client's code in Stripe. */
export async function makeMyCode(s: Who & { clientId: string; name: string }): Promise<{ code: string } | { error: string }> {
  if (!stripeConfigured()) return { error: "Payments aren't connected yet." };
  const o = await asUser(s, (c) => one<{ enabled: boolean; pct: number; coupon: string | null; cpct: number | null }>(c,
    "select enabled, friend_percent_off pct, friend_coupon_id coupon, friend_coupon_percent cpct from referral_offer limit 1"));
  if (!o?.enabled) return { error: "Rhys isn't running this right now." };
  if (!o.coupon || o.cpct !== o.pct) return { error: "Rhys's offer is still being set up. Try again in a few minutes." };
  const have = await asUser(s, (c) => one<{ code: string; friend_percent: number | null }>(c, "select code, friend_percent from referral_code where client_id = $1", [s.clientId]));
  if (have && have.friend_percent === o.pct) return { code: have.code };
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = referralCode(firstName(s.name) || "FRIEND", attempt ? `${s.clientId}:${o.pct}:${attempt}` : have ? `${s.clientId}:${o.pct}` : s.clientId);
    if (!/^[A-Z]{1,8}[0-9]{3}$/.test(code)) continue;
    try {
      const promo = await makePromotionCode(o.coupon, code, s.clientId);
      const ok = await asUser(s, (c) => one<{ ok: boolean }>(c, "select referral_code_set($1, $2, $3, $4) ok", [s.clientId, code, promo, o.pct])).catch(() => null);
      if (ok?.ok) return { code };
    } catch (e) {
      if (!(e instanceof StripeError) || e.status !== 400) return { error: "Couldn't reach the payment system. Try again in a minute." };
    }
  }
  return { error: "Couldn't make a code. Try again in a minute." };
}

/* ------------------------------- Rhys's side ------------------------------- */

export interface BusinessData {
  stripe: "test" | "live" | null;
  webhook: boolean;
  webhookUrl: string;
  tiers: { id: string; name: string; link: string | null; amountPence: number | null; interval: string | null }[];
  clients: { id: string; name: string; tier: string | null; status: string; amountPence: number; methodKind: string | null; last4: string | null; nextPaymentOn: string; endsOn: string | null; noticeOn: string | null; reason: string | null; syncing: boolean }[];
  unpaid: { id: string; name: string }[];
  offer: { on: boolean; friendPercentOff: number; referrerPercentOff: number; ready: boolean };
  referrals: { id: string; referrer: string; friend: string; status: string; reason: string | null; joinedOn: string; paidOn: string | null; rewardedOn: string | null }[];
  whatsapp: string;
  whatsappOn: boolean;
}

export async function businessLive(coach: Who): Promise<BusinessData> {
  return asUser(coach, async (c) => {
    const tiers = await all<{ id: string; name: string; url: string | null; amount_pence: number | null; price_interval: string | null }>(c,
      "select t.id, t.name, pl.url, pl.amount_pence, pl.price_interval from coaching_tier t left join payment_link pl on pl.tier_id = t.id where t.archived_at is null order by t.sort, t.name");
    const subs = await all<{ id: string; name: string; tier: string | null; status: string; amount_pence: number; method_kind: string | null; method_last4: string | null; current_period_end: Date; ends_on: Date | null; notice_given_at: Date | null; end_reason: string | null; stripe_sync: string | null }>(c, `
      select cl.id, cl.preferred_name name, t.name tier, s.status, s.amount_pence, s.method_kind, s.method_last4, s.current_period_end, s.ends_on, s.notice_given_at, s.end_reason, s.stripe_sync
        from subscription_mirror s join client cl on cl.id = s.client_id left join coaching_tier t on t.id = coalesce(cl.tier_id, s.tier_id)
       order by case s.status when 'past_due' then 0 when 'ending' then 1 when 'active' then 2 when 'paused' then 3 else 4 end, cl.preferred_name`);
    const unpaid = await all<{ id: string; name: string }>(c, `
      select cl.id, cl.preferred_name name from client cl
       where cl.status in ('invited', 'onboarding', 'active') and cl.archived_at is null
         and not exists (select 1 from subscription_mirror s where s.client_id = cl.id and s.status <> 'ended')
       order by cl.preferred_name`);
    const o = await one<{ enabled: boolean; friend_percent_off: number; referrer_percent_off: number; friend_coupon_id: string | null; friend_coupon_percent: number | null }>(c,
      "select enabled, friend_percent_off, referrer_percent_off, friend_coupon_id, friend_coupon_percent from referral_offer where coach_id = $1", [coach.userId]);
    const refs = await all<{ id: string; referrer: string; friend: string; status: string; blocked_reason: string | null; joined_at: Date; paid_at: Date | null; rewarded_at: Date | null }>(c, `
      select r.id, a.preferred_name referrer, b.preferred_name friend, r.status, r.blocked_reason, r.joined_at, r.paid_at, r.rewarded_at
        from referral r join client a on a.id = r.referrer_client_id join client b on b.id = r.friend_client_id
       order by r.joined_at desc limit 100`);
    const wa = await one<{ whatsapp: string | null; whatsapp_on: boolean }>(c, "select whatsapp, whatsapp_on from coach_contact where coach_id = $1", [coach.userId]);
    return {
      stripe: stripeMode(),
      webhook: stripeWebhookConfigured(),
      webhookUrl: `${appUrl()}/api/stripe/webhook`,
      tiers: tiers.map((t) => ({ id: t.id, name: t.name, link: t.url, amountPence: t.amount_pence, interval: t.price_interval })),
      clients: subs.map((s) => ({ id: s.id, name: s.name, tier: s.tier, status: s.status, amountPence: s.amount_pence, methodKind: s.method_kind, last4: s.method_last4, nextPaymentOn: iso(s.current_period_end)!, endsOn: iso(s.ends_on), noticeOn: iso(s.notice_given_at), reason: s.end_reason, syncing: !!s.stripe_sync })),
      unpaid,
      offer: { on: o?.enabled ?? false, friendPercentOff: o?.friend_percent_off ?? 25, referrerPercentOff: o?.referrer_percent_off ?? 25, ready: Boolean(o?.friend_coupon_id && o.friend_coupon_percent === o.friend_percent_off) },
      referrals: refs.map((r) => ({ id: r.id, referrer: r.referrer, friend: r.friend, status: r.status, reason: r.blocked_reason, joinedOn: iso(r.joined_at)!, paidOn: iso(r.paid_at), rewardedOn: iso(r.rewarded_at) })),
      whatsapp: wa?.whatsapp ?? "",
      whatsappOn: wa?.whatsapp_on ?? false,
    };
  });
}

/** Rhys pastes a payment link for a tier. With Stripe connected, it has to be one of his, switched on. */
export async function savePaymentLink(coach: Who, tierId: string, raw: string): Promise<{ ok: true; amountPence: number | null } | { error: string }> {
  if (!isUuid(tierId)) return { error: "That tier's gone." };
  const url = raw.trim();
  if (!url) {
    await asUser(coach, (c) => c.query("delete from payment_link where coach_id = $1 and tier_id = $2", [coach.userId, tierId]));
    return { ok: true, amountPence: null };
  }
  const bad = paymentLinkProblem(url);
  if (bad) return { error: bad };
  let amount: number | null = null, interval: string | null = null;
  if (stripeConfigured()) {
    try {
      const found = await findPaymentLink(url);
      if (!found) return { error: "Stripe doesn't know that link. Check it's from the same Stripe account." };
      if (!found.active) return { error: "That link is switched off in Stripe." };
      if (!found.interval) return { error: "That link isn't for a subscription. Make one with a monthly price." };
      amount = found.amountPence; interval = found.interval;
    } catch {
      return { error: "Couldn't reach Stripe to check the link. Try again in a minute." };
    }
  }
  const ok = await asUser(coach, async (c) => {
    if (!(await one(c, "select 1 from coaching_tier where id = $1 and archived_at is null", [tierId]))) return false;
    await c.query(`insert into payment_link (coach_id, tier_id, url, amount_pence, price_interval) values ($1, $2, $3, $4, $5)
                   on conflict (coach_id, tier_id) do update set url = excluded.url, amount_pence = excluded.amount_pence, price_interval = excluded.price_interval`,
      [coach.userId, tierId, url, amount, interval]);
    return true;
  });
  return ok ? { ok: true, amountPence: amount } : { error: "That tier's gone." };
}

export async function saveReferralOffer(coach: Who, o: { on: boolean; friendPercentOff: number; referrerPercentOff: number }): Promise<{ ok: true } | { error: string }> {
  const offer = { on: !!o.on, friendPercentOff: Math.round(Number(o.friendPercentOff)), referrerPercentOff: Math.round(Number(o.referrerPercentOff)) };
  if (!Number.isFinite(offer.friendPercentOff) || !Number.isFinite(offer.referrerPercentOff)) return { error: "Use whole numbers." };
  const bad = offerProblems(offer);
  if (bad.length) return { error: bad[0]! };
  await asUser(coach, (c) => c.query(`insert into referral_offer (coach_id, enabled, friend_percent_off, referrer_percent_off) values ($1, $2, $3, $4)
    on conflict (coach_id) do update set enabled = excluded.enabled, friend_percent_off = excluded.friend_percent_off, referrer_percent_off = excluded.referrer_percent_off`,
    [coach.userId, offer.on, offer.friendPercentOff, offer.referrerPercentOff]));
  if (stripeConfigured()) await ensureFriendCoupon(coach).catch((e) => console.error("friend coupon failed; the tick will retry", e instanceof StripeError ? e.status : e));
  return { ok: true };
}

export async function saveWhatsApp(coach: Who, raw: string, on: boolean): Promise<{ ok: true } | { error: string }> {
  const n = raw.trim() ? ukMobile(raw) : null;
  if (raw.trim() && !n) return { error: "Use a UK mobile, like 07700 900123." };
  if (on && !n) return { error: "Add your number first." };
  await asUser(coach, (c) => c.query(`insert into coach_contact (coach_id, whatsapp, whatsapp_on) values ($1, $2, $3)
    on conflict (coach_id) do update set whatsapp = excluded.whatsapp, whatsapp_on = excluded.whatsapp_on`, [coach.userId, n, on && !!n]));
  return { ok: true };
}

