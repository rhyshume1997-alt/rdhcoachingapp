import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Stripe, over plain HTTPS. Stripe holds the money and every card and bank detail; we only keep ids
 * and statuses. Off unless STRIPE_SECRET_KEY is set. A live key (sk_live_/rk_live_) is refused
 * unless STRIPE_LIVE=1 is set too, so a test setup can't take real money by accident.
 *
 * Every call pins one API version, so the shapes below don't move when Stripe's default does.
 * Webhook bodies follow the endpoint's own version, so the handler only trusts their ids and
 * fetches the object again from here.
 */

export const STRIPE_VERSION = "2024-06-20";
const TIMEOUT_MS = 15_000;

const key = () => process.env.STRIPE_SECRET_KEY?.trim() ?? "";
const base = () => (process.env.STRIPE_API_BASE?.trim() || "https://api.stripe.com").replace(/\/$/, "");

export function stripeMode(): "test" | "live" | null {
  const k = key();
  if (/^(sk|rk)_test_\w{8,}$/.test(k)) return "test";
  if (/^(sk|rk)_live_\w{8,}$/.test(k)) return process.env.STRIPE_LIVE === "1" ? "live" : null;
  return null;
}
export const stripeConfigured = () => stripeMode() !== null && (base() === "https://api.stripe.com" || stripeMode() === "test");
export const stripeWebhookConfigured = () => (process.env.STRIPE_WEBHOOK_SECRET?.trim() ?? "").startsWith("whsec_");

export class StripeError extends Error {
  constructor(public status: number, public code: string | undefined, message: string) { super(message); }
}

type Params = Record<string, string | number | boolean | undefined | null | string[]>;

/** Stripe's form encoding: a[b]=c, list[]=x. Undefined and null are left out. */
export function formEncode(p: Params): string {
  const out = new URLSearchParams();
  for (const [k, v] of Object.entries(p)) {
    if (v === undefined || v === null) continue;
    if (Array.isArray(v)) for (const x of v) out.append(`${k}[]`, x);
    else out.append(k, String(v));
  }
  return out.toString();
}

export type Fetcher = typeof fetch;

export async function stripe<T = Record<string, unknown>>(method: "GET" | "POST", path: string, params: Params = {}, opts: { idempotencyKey?: string; fetcher?: Fetcher } = {}): Promise<T> {
  if (!stripeConfigured()) throw new StripeError(0, "not_configured", "Stripe isn't connected");
  const body = formEncode(params);
  const url = `${base()}${path}${method === "GET" && body ? `?${body}` : ""}`;
  const headers: Record<string, string> = { authorization: `Bearer ${key()}`, "stripe-version": STRIPE_VERSION };
  if (method === "POST") headers["content-type"] = "application/x-www-form-urlencoded";
  if (opts.idempotencyKey) headers["idempotency-key"] = opts.idempotencyKey;
  let res: Response;
  try {
    res = await (opts.fetcher ?? fetch)(url, { method, headers, body: method === "POST" ? body : undefined, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new StripeError(0, "unreachable", "Couldn't reach Stripe");
  }
  const data = (await res.json().catch(() => ({}))) as { error?: { code?: string; message?: string } };
  if (!res.ok) throw new StripeError(res.status, data.error?.code, data.error?.message ?? `Stripe said ${res.status}`);
  return data as T;
}

/* --------------------------------- webhooks --------------------------------- */

export interface StripeEvent { id: string; type: string; created: number; data: { object: Record<string, unknown> } }

/**
 * Checks the Stripe-Signature header: HMAC-SHA256 of "timestamp.body" with the endpoint's secret,
 * within five minutes. Returns the event, or null if anything's off.
 */
export function verifyWebhook(rawBody: string, header: string | null, secret: string, nowSec = Math.floor(Date.now() / 1000)): StripeEvent | null {
  if (!header || !secret) return null;
  const parts = header.split(",").map((p) => p.trim().split("="));
  const t = Number(parts.find(([k]) => k === "t")?.[1]);
  const sigs = parts.filter(([k]) => k === "v1").map(([, v]) => v ?? "");
  if (!Number.isFinite(t) || !sigs.length || Math.abs(nowSec - t) > 300) return null;
  const want = Buffer.from(createHmac("sha256", secret).update(`${t}.${rawBody}`).digest("hex"));
  if (!sigs.some((s) => s.length === want.length && timingSafeEqual(Buffer.from(s), want))) return null;
  try {
    const e = JSON.parse(rawBody) as StripeEvent;
    return typeof e?.id === "string" && e.id.startsWith("evt_") && typeof e.type === "string" && e.data?.object ? e : null;
  } catch {
    return null;
  }
}

/** For tests and the local e2e: a header Stripe would send for this body. */
export function signWebhook(rawBody: string, secret: string, t = Math.floor(Date.now() / 1000)): string {
  return `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${rawBody}`).digest("hex")}`;
}

/* ------------------------------ the shapes we use ------------------------------ */

interface PaymentMethodObj { id: string; type: string; card?: { last4?: string; fingerprint?: string }; bacs_debit?: { last4?: string; fingerprint?: string } }
export interface StripeSub {
  id: string; customer: string | { id: string; email?: string | null; invoice_settings?: { default_payment_method?: PaymentMethodObj | string | null } };
  status: string; cancel_at_period_end: boolean; current_period_end: number;
  items: { data: { price: { unit_amount: number | null; recurring?: { interval: string } | null }; quantity?: number }[] };
  default_payment_method: PaymentMethodObj | string | null; latest_invoice?: string | { id: string } | null;
}
export interface StripeInvoice { id: string; customer: string; subscription: string | null; status: string; amount_paid: number; amount_due: number; created: number; billing_reason?: string | null }

const idOf = (x: unknown) => (typeof x === "string" ? x : x && typeof x === "object" && "id" in x ? String((x as { id: unknown }).id) : null);

export function getSubscription(id: string, fetcher?: Fetcher) {
  return stripe<StripeSub>("GET", `/v1/subscriptions/${encodeURIComponent(id)}`, { expand: ["default_payment_method", "customer", "customer.invoice_settings.default_payment_method"] }, { fetcher });
}
export function getInvoice(id: string, fetcher?: Fetcher) {
  return stripe<StripeInvoice>("GET", `/v1/invoices/${encodeURIComponent(id)}`, {}, { fetcher });
}
export function getCheckoutSession(id: string, fetcher?: Fetcher) {
  return stripe<{ id: string; mode: string; client_reference_id: string | null; customer: string | null; subscription: string | null; customer_details?: { email?: string | null } | null; total_details?: { breakdown?: { discounts?: { discount: { promotion_code?: string | null } }[] } } }>(
    "GET", `/v1/checkout/sessions/${encodeURIComponent(id)}`, { expand: ["total_details.breakdown"] }, { fetcher });
}

/** Map Stripe's status to ours. "incomplete" means the first payment hasn't gone through: not a client's plan yet. */
export function ourStatus(s: string): "active" | "past_due" | "paused" | "ended" | null {
  if (s === "active" || s === "trialing") return "active";
  if (s === "past_due" || s === "unpaid") return "past_due";
  if (s === "paused") return "paused";
  if (s === "canceled" || s === "incomplete_expired") return "ended";
  return null;
}

/** What we keep from a subscription: amount, dates and the last four digits, never more. */
export function subSummary(s: StripeSub) {
  const cust = typeof s.customer === "object" ? s.customer : null;
  const pmRaw = s.default_payment_method ?? cust?.invoice_settings?.default_payment_method ?? null;
  const pm = pmRaw && typeof pmRaw === "object" ? pmRaw : null;
  const item = s.items?.data?.[0];
  const amount = Math.max(0, (item?.price?.unit_amount ?? 0) * (item?.quantity ?? 1));
  const kind = pm?.type === "card" ? "card" : pm?.type === "bacs_debit" ? "bacs" : null;
  const last4 = (pm?.card?.last4 ?? pm?.bacs_debit?.last4 ?? null);
  const fingerprint = pm?.card?.fingerprint ?? pm?.bacs_debit?.fingerprint ?? null;
  return {
    id: s.id,
    customer: idOf(s.customer),
    customerEmail: cust?.email ?? null,
    status: ourStatus(s.status),
    cancelAtEnd: !!s.cancel_at_period_end,
    periodEnd: new Date((s.current_period_end ?? 0) * 1000).toISOString().slice(0, 10),
    amountPence: amount,
    kind,
    last4: last4 && /^\d{4}$/.test(last4) ? last4 : null,
    fingerprint: fingerprint && fingerprint.length >= 8 && fingerprint.length <= 64 ? fingerprint : null,
    latestInvoice: idOf(s.latest_invoice),
  };
}

/* --------------------------------- actions --------------------------------- */

/** Stripe's own page for changing card or bank details and getting receipts. Rhys sets what it allows. */
export async function portalUrl(customer: string, returnUrl: string, fetcher?: Fetcher): Promise<string> {
  const r = await stripe<{ url: string }>("POST", "/v1/billing_portal/sessions", { customer, return_url: returnUrl }, { fetcher });
  return r.url;
}

/** A notice given in the app (true), or taken back (false). */
export function setCancelAtPeriodEnd(subId: string, cancel: boolean, fetcher?: Fetcher) {
  return stripe("POST", `/v1/subscriptions/${encodeURIComponent(subId)}`, { cancel_at_period_end: cancel }, { fetcher });
}

/** Finds one of Rhys's payment links by its address, with its price. */
export async function findPaymentLink(url: string, fetcher?: Fetcher): Promise<{ id: string; active: boolean; amountPence: number | null; interval: string | null } | null> {
  let after: string | undefined;
  for (let page = 0; page < 10; page++) {
    const r = await stripe<{ data: { id: string; url: string; active: boolean }[]; has_more: boolean }>("GET", "/v1/payment_links", { limit: 100, starting_after: after }, { fetcher });
    const hit = r.data.find((l) => l.url === url);
    if (hit) {
      const items = await stripe<{ data: { price?: { unit_amount: number | null; recurring?: { interval: string } | null }; quantity?: number }[] }>("GET", `/v1/payment_links/${encodeURIComponent(hit.id)}/line_items`, { limit: 5 }, { fetcher });
      const it = items.data[0];
      return { id: hit.id, active: hit.active, amountPence: it?.price?.unit_amount != null ? it.price.unit_amount * (it.quantity ?? 1) : null, interval: it?.price?.recurring?.interval ?? null };
    }
    if (!r.has_more || !r.data.length) return null;
    after = r.data[r.data.length - 1]!.id;
  }
  return null;
}

/** The friend's discount: a percentage off their first payment. */
export async function makeFriendCoupon(percent: number, coachId: string, fetcher?: Fetcher): Promise<string> {
  const r = await stripe<{ id: string }>("POST", "/v1/coupons", { percent_off: percent, duration: "once", name: `Bring a friend: ${percent}% off`, "metadata[rdh]": "friend" },
    { idempotencyKey: `rdh-friend-coupon-${coachId}-${percent}-${new Date().toISOString().slice(0, 10)}`, fetcher });
  return r.id;
}

/** A client's code, as a Stripe promotion code. First payment only, so it can't be reused on an old customer. */
export async function makePromotionCode(coupon: string, code: string, clientId: string, fetcher?: Fetcher): Promise<string> {
  const r = await stripe<{ id: string }>("POST", "/v1/promotion_codes", { coupon, code, "restrictions[first_time_transaction]": true, "metadata[rdh_referrer]": clientId },
    { idempotencyKey: `rdh-promo-${clientId}-${code}-${coupon}`, fetcher });
  return r.id;
}

/** The referrer's reward: a percentage off their next payment. The same referral never gets two. */
export async function applyReward(subId: string, percent: number, referralId: string, fetcher?: Fetcher): Promise<void> {
  const c = await stripe<{ id: string }>("POST", "/v1/coupons", { percent_off: percent, duration: "once", name: `Thanks for bringing a friend: ${percent}% off`, "metadata[rdh_referral]": referralId },
    { idempotencyKey: `rdh-reward-coupon-${referralId}`, fetcher });
  await stripe("POST", `/v1/subscriptions/${encodeURIComponent(subId)}`, { coupon: c.id }, { idempotencyKey: `rdh-reward-apply-${referralId}`, fetcher });
}
