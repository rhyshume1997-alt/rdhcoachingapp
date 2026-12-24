/**
 * Plans, payments, ending coaching, referrals and WhatsApp links. Money moves in Stripe only:
 * the app never sees card or bank numbers. Clients change their card or bank details in Stripe's
 * own customer portal. The portal's cancel button is off; ending is a one-step notice in the app
 * that goes straight to Rhys (UK subscription rules expect online sign-ups to be able to end online,
 * easily, with a confirmation). Notice is one month. See docs/08 D-33.
 */

export type PayMethod = { kind: "card"; brand: string; last4: string } | { kind: "bacs"; last4: string };
export type SubStatus = "active" | "past_due" | "ending" | "paused" | "ended";

export interface Subscription {
  clientId: string;
  tierId: string;
  amountPence: number;
  /** next payment date, also the end of the current period */
  nextPaymentOn: string;
  startedOn: string;
  method: PayMethod;
  status: SubStatus;
  endsOn?: string;
  noticeGivenOn?: string;
  endReason?: string;
}

export interface Invoice { id: string; clientId: string; date: string; amountPence: number; status: "paid" | "failed" | "refunded" }

export const gbp = (p: number) => `£${(p / 100).toLocaleString("en-GB", { minimumFractionDigits: p % 100 === 0 ? 0 : 2, maximumFractionDigits: 2 })}`;

/** Stripe's standard UK pricing: cards 1.5% + 20p; Bacs Direct Debit 1%, at least 20p, at most £4. */
export function stripeFee(amountPence: number, method: PayMethod["kind"]): number {
  if (method === "card") return Math.round(amountPence * 0.015) + 20;
  return Math.min(400, Math.max(20, Math.round(amountPence * 0.01)));
}

export const END_REASONS = ["Money's tight", "Going it alone for a bit", "Not getting what I wanted", "Injury or health", "Life's too busy", "Rather not say"] as const;

/** A calendar date n months on, kept to the end of a short month (31 Jan + 1 = 28 Feb), like Stripe and Postgres. */
export function addMonths(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  const first = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(d, last))).toISOString().slice(0, 10);
}

/**
 * Notice is one month. With a known billing date (`periodEnd`, the end of the period paid for now,
 * monthly), coaching ends at the first period end that's at least a month after today, so giving
 * notice the day before a payment doesn't end it the next day. Period ends are counted from
 * `periodEnd` itself, so a plan paid on the 31st has its February period end on the 28th and its March one on the 31st.
 * Without a billing date it ends one calendar month after today. Must match give_notice() in 0034.
 */
export function noticeEndDate(today: string, periodEnd?: string | null): { endsOn: string; fromBillingDate: boolean } {
  const month = addMonths(today, 1);
  if (!periodEnd) return { endsOn: month, fromBillingDate: false };
  for (let k = 0; k < 1200; k++) {
    const end = addMonths(periodEnd, k);
    if (end >= month) return { endsOn: end, fromBillingDate: true };
  }
  return { endsOn: month, fromBillingDate: false };
}

/**
 * One step. Coaching ends a month or more from today, at the end of a paid period; no payments are
 * taken after it. The client gets a confirmation, Rhys gets told. No retention screens, no "are you
 * really sure" loops.
 */
export function giveNotice(s: Subscription, today: string, reason?: string): { sub: Subscription; confirmation: string } {
  if (s.status === "ending" || s.status === "ended") return { sub: s, confirmation: `Your coaching already ends on ${s.endsOn}.` };
  const { endsOn } = noticeEndDate(today, s.nextPaymentOn);
  return {
    sub: { ...s, status: "ending", endsOn, noticeGivenOn: today, endReason: reason },
    confirmation: `Done. Your coaching ends on ${endsOn}. Payments carry on as normal until then and stop after it. Rhys has been told.`,
  };
}

/** Changed their mind before the end date: back to normal, nothing else to do. */
export function withdrawNotice(s: Subscription): Subscription {
  if (s.status !== "ending") return s;
  const { endsOn: _e, noticeGivenOn: _n, endReason: _r, ...rest } = s;
  return { ...rest, status: "active" };
}

/** Within 14 days of starting: the statutory cancellation window for services sold at a distance. */
export function inCoolingOff(s: Subscription, today: string): boolean {
  return (Date.parse(today) - Date.parse(s.startedOn)) / 86_400_000 < 14;
}

// Referrals

export interface ReferralOffer { on: boolean; friendPercentOff: number; referrerPercentOff: number }
export interface Referral {
  id: string;
  referrerId: string;
  /** joined = signed up; paid = first payment cleared; rewarded = referrer's discount applied */
  status: "joined" | "paid" | "rewarded" | "blocked";
  joinedOn: string;
  paidOn?: string;
}

/** A short code from the first name and id. Phase 1: a Stripe promotion code made per client. */
export function referralCode(firstName: string, clientId: string): string {
  let h = 0;
  for (const ch of clientId) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `${firstName.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 8)}${(h % 900) + 100}`;
}

export const referralLink = (code: string) => `https://www.rdhcoaching.com/join?ref=${encodeURIComponent(code)}`;

/** What the referrer sees: counts only, never who. */
export function referralSummary(refs: Referral[], referrerId: string): { joined: number; paid: number; rewarded: number } {
  const mine = refs.filter((r) => r.referrerId === referrerId && r.status !== "blocked");
  return { joined: mine.length, paid: mine.filter((r) => r.status === "paid" || r.status === "rewarded").length, rewarded: mine.filter((r) => r.status === "rewarded").length };
}

/** Server-side checks before a referral counts. Same person, same card or already a client means no. */
export function referralProblem(x: { referrerEmail: string; friendEmail: string; referrerCardFingerprint?: string; friendCardFingerprint?: string; friendWasClient: boolean }): string | null {
  const norm = (e: string) => e.trim().toLowerCase().replace(/\+[^@]*@/, "@");
  if (norm(x.referrerEmail) === norm(x.friendEmail)) return "self";
  if (x.referrerCardFingerprint && x.referrerCardFingerprint === x.friendCardFingerprint) return "same_card";
  if (x.friendWasClient) return "returning_client";
  return null;
}

/** The referrer's reward waits until the friend's first payment has cleared and the 14-day window has passed. */
export function rewardDue(r: Referral, today: string): boolean {
  return r.status === "paid" && !!r.paidOn && (Date.parse(today) - Date.parse(r.paidOn)) / 86_400_000 >= 14;
}

export function offerProblems(o: ReferralOffer): string[] {
  const out: string[] = [];
  if (o.friendPercentOff < 0 || o.friendPercentOff > 50) out.push("Friend's discount between 0 and 50%.");
  if (o.referrerPercentOff < 0 || o.referrerPercentOff > 100) out.push("Your reward between 0 and 100% off a month.");
  return out;
}

// Payment links and WhatsApp

/** Stripe Payment Links live on buy.stripe.com. Anything else is refused. */
export function paymentLinkProblem(url: string): string | null {
  if (!url.trim()) return null;
  try {
    const u = new URL(url.trim());
    if (u.protocol !== "https:" || u.hostname !== "buy.stripe.com" || u.pathname.length < 2) return "Paste a Stripe payment link (https://buy.stripe.com/…).";
    return null;
  } catch {
    return "Paste a Stripe payment link (https://buy.stripe.com/…).";
  }
}

/** Stripe's customer portal lives on billing.stripe.com. Anything else is refused. */
export function portalLinkProblem(url: string): string | null {
  if (!url.trim()) return null;
  try {
    const u = new URL(url.trim());
    if (u.protocol !== "https:" || u.hostname !== "billing.stripe.com" || u.pathname.length < 2) return "Paste your Stripe customer portal link (https://billing.stripe.com/…).";
    return null;
  } catch {
    return "Paste your Stripe customer portal link (https://billing.stripe.com/…).";
  }
}

/** Adds the client's id so the payment lands on the right person in Stripe. */
export function paymentLinkFor(url: string, clientId: string): string {
  const u = new URL(url);
  u.searchParams.set("client_reference_id", clientId);
  return u.toString();
}

/** A UK mobile in any common format, as digits with the country code, or null. */
export function ukMobile(raw: string): string | null {
  const d = raw.replace(/[\s()-]/g, "").replace(/^\+/, "").replace(/^440/, "44");
  const n = d.startsWith("44") ? d : d.startsWith("07") ? `44${d.slice(1)}` : null;
  return n && /^447\d{9}$/.test(n) ? n : null;
}

/** The saved digits the way Rhys would type them: 07700 900123. */
export function ukMobileShown(n: string): string {
  return /^447\d{9}$/.test(n) ? `0${n.slice(2, 6)} ${n.slice(6)}` : n;
}

/** Click-to-chat. Free, opens WhatsApp with a short hello. Never put health details in the text. */
export function whatsAppLink(number: string, firstName: string): string | null {
  const n = ukMobile(number);
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(`Hi Rhys, it's ${firstName}.`)}` : null;
}
