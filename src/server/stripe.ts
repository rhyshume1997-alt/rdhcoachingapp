import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { addMonths } from "@/domain/business/billing";
import { londonDate } from "./env";

/**
 * Stripe, without the SDK: a signature check for the webhook and three small API calls. Both are
 * off unless their keys are set:
 *   STRIPE_WEBHOOK_SECRET  (whsec_…)  /api/stripe/webhook accepts events signed with it
 *   STRIPE_SECRET_KEY      (sk_… or a restricted rk_…)  the app sets or clears cancel_at when a
 *                          client gives or withdraws notice, and looks up a customer's email
 * Keys are read from the environment each time and never logged. Card and bank details never come
 * here: the events carry ids, statuses, dates and amounts, and that's all that's read from them.
 */

export const stripeWebhookSecret = () => {
  const s = process.env.STRIPE_WEBHOOK_SECRET ?? "";
  return s.startsWith("whsec_") ? s : null;
};
const secretKey = () => {
  const k = process.env.STRIPE_SECRET_KEY ?? "";
  return /^(sk|rk)_(live|test)_[A-Za-z0-9]+$/.test(k) ? k : null;
};
export const stripeApiOn = () => secretKey() != null;

/**
 * Stripe's webhook signature: `Stripe-Signature: t=<unix>,v1=<hex>[,v1=…]`, where v1 is the
 * HMAC-SHA256 of `${t}.${raw body}` with the endpoint's secret. Old timestamps are refused (replays).
 */
export function verifyStripeSignature(payload: string, header: string | null, secret: string, nowSec = Math.floor(Date.now() / 1000), toleranceSec = 300): boolean {
  if (!header || !secret) return false;
  let t: number | null = null;
  const sigs: string[] = [];
  for (const part of header.split(",")) {
    const i = part.indexOf("=");
    if (i < 1) continue;
    const k = part.slice(0, i).trim(), v = part.slice(i + 1).trim();
    if (k === "t" && /^\d{1,12}$/.test(v)) t = Number(v);
    else if (k === "v1" && /^[0-9a-f]{64}$/i.test(v)) sigs.push(v.toLowerCase());
  }
  if (t == null || !sigs.length || Math.abs(nowSec - t) > toleranceSec) return false;
  const want = Buffer.from(createHmac("sha256", secret).update(`${t}.${payload}`, "utf8").digest("hex"));
  return sigs.some((s) => { const got = Buffer.from(s); return got.length === want.length && timingSafeEqual(got, want); });
}

type Fetcher = (url: string, init: RequestInit) => Promise<Response>;
type StripeResult = { ok: true; body: Record<string, unknown> } | { ok: false; status: number };

async function stripe(method: "GET" | "POST", path: string, form?: Record<string, string>, fetcher: Fetcher = fetch, idem?: string): Promise<StripeResult> {
  const key = secretKey();
  if (!key) return { ok: false, status: 0 };
  const headers: Record<string, string> = { Authorization: `Bearer ${key}` };
  if (form) headers["Content-Type"] = "application/x-www-form-urlencoded";
  if (idem) headers["Idempotency-Key"] = idem;
  try {
    const res = await fetcher(`https://api.stripe.com/v1/${path}`, { method, headers, body: form ? new URLSearchParams(form).toString() : undefined, signal: AbortSignal.timeout(15_000) });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const err = body.error as { type?: string; code?: string } | undefined;
      // the status and Stripe's error type only: never the key, never the request
      console.error(`stripe ${method} ${path.split("/")[0]} failed: ${res.status} ${err?.type ?? ""} ${err?.code ?? ""}`.trim());
      return { ok: false, status: res.status };
    }
    return { ok: true, body };
  } catch (e) {
    console.error(`stripe ${method} ${path.split("/")[0]} failed: ${e instanceof Error ? e.name : "error"}`);
    return { ok: false, status: 0 };
  }
}

const londonDay = (unix: number) => londonDate(new Date(unix * 1000));

/** The period end Stripe gives, wherever this API version puts it (the subscription, or its first item). */
export function periodEndOf(sub: Record<string, unknown>): number | null {
  const top = sub.current_period_end;
  if (typeof top === "number") return top;
  const items = (sub.items as { data?: { current_period_end?: unknown }[] } | undefined)?.data ?? [];
  const first = items.find((i) => typeof i.current_period_end === "number");
  return first ? (first.current_period_end as number) : null;
}

/**
 * The exact moment a period ends on `endsOn` (a London date), stepping whole months from the
 * billing anchor so no part-period is charged. If no period ends that day, the last one before it.
 */
export function cancelMomentFor(sub: Record<string, unknown>, endsOn: string): number | null {
  const base = typeof sub.billing_cycle_anchor === "number" ? sub.billing_cycle_anchor : periodEndOf(sub);
  if (base == null) return null;
  const b = new Date(base * 1000);
  const anchorDay = b.toISOString().slice(0, 10);
  const time = base - Math.floor(Date.parse(`${anchorDay}T00:00:00Z`) / 1000);
  const now = Math.floor(Date.now() / 1000);
  let best: number | null = null;
  for (let k = 0; k < 1200; k++) {
    const t = Math.floor(Date.parse(`${addMonths(anchorDay, k)}T00:00:00Z`) / 1000) + time;
    const day = londonDay(t);
    if (day > endsOn) break;
    if (t > now) best = t;
    if (day === endsOn) return t;
  }
  return best;
}

/** Stripe stops taking payments when the client's notice ends. Returns whether Stripe took it. */
export async function setCancelAt(subscriptionId: string, endsOn: string, fetcher: Fetcher = fetch): Promise<boolean> {
  if (!/^sub_[A-Za-z0-9]+$/.test(subscriptionId)) return false;
  const got = await stripe("GET", `subscriptions/${subscriptionId}`, undefined, fetcher);
  if (!got.ok) return false;
  const at = cancelMomentFor(got.body, endsOn);
  if (at == null) return false;
  const r = await stripe("POST", `subscriptions/${subscriptionId}`, { cancel_at: String(at), proration_behavior: "none" }, fetcher, `notice:${subscriptionId}:${endsOn}`);
  return r.ok;
}

/** They withdrew their notice: payments carry on as before. */
export async function clearCancelAt(subscriptionId: string, fetcher: Fetcher = fetch): Promise<boolean> {
  if (!/^sub_[A-Za-z0-9]+$/.test(subscriptionId)) return false;
  return (await stripe("POST", `subscriptions/${subscriptionId}`, { cancel_at: "", proration_behavior: "none" }, fetcher)).ok;
}

/** A customer's email, to match them to a client when the event only has their id. */
export async function customerEmail(customerId: string, fetcher: Fetcher = fetch): Promise<string | null> {
  if (!/^cus_[A-Za-z0-9]+$/.test(customerId)) return null;
  const r = await stripe("GET", `customers/${customerId}`, undefined, fetcher);
  return r.ok && typeof r.body.email === "string" ? r.body.email : null;
}

export async function subscription(subscriptionId: string, fetcher: Fetcher = fetch): Promise<Record<string, unknown> | null> {
  if (!/^sub_[A-Za-z0-9]+$/.test(subscriptionId)) return null;
  const r = await stripe("GET", `subscriptions/${subscriptionId}`, undefined, fetcher);
  return r.ok ? r.body : null;
}

/* ------------------------------ reading events ------------------------------ */

export type MirrorStatus = "active" | "past_due" | "paused" | "ended";

/** Stripe's subscription status in the app's words; null for one that never started (incomplete). */
export function mirrorStatus(status: unknown, deleted = false): MirrorStatus | null {
  if (deleted) return "ended";
  switch (status) {
    case "active": case "trialing": return "active";
    case "past_due": case "unpaid": return "past_due";
    case "paused": return "paused";
    case "canceled": case "incomplete_expired": return "ended";
    default: return null;
  }
}

export interface SubscriptionFacts { customer: string; id: string; status: MirrorStatus; pence: number; periodEnd: string; cancelAt: string | null }

/** What the mirror keeps from a subscription object: ids, status, the monthly amount and two dates. */
export function subscriptionFacts(sub: Record<string, unknown>, deleted = false): SubscriptionFacts | null {
  const customer = typeof sub.customer === "string" ? sub.customer : (sub.customer as { id?: string } | null)?.id;
  const id = sub.id;
  const status = mirrorStatus(sub.status, deleted);
  const end = periodEndOf(sub);
  if (typeof customer !== "string" || typeof id !== "string" || !status || end == null) return null;
  const items = (sub.items as { data?: { price?: { unit_amount?: number | null }; quantity?: number | null }[] } | undefined)?.data ?? [];
  const pence = items.reduce((n, i) => n + (i.price?.unit_amount ?? 0) * (i.quantity ?? 1), 0);
  return { customer, id, status, pence, periodEnd: londonDay(end), cancelAt: typeof sub.cancel_at === "number" ? londonDay(sub.cancel_at) : null };
}
