import { isLive } from "@/server/env";
import { json } from "@/server/http/guard";
import { applyStripeEvent } from "@/server/live/payments";
import { stripeWebhookSecret, verifyStripeSignature } from "@/server/stripe";

export const dynamic = "force-dynamic";

/**
 * Stripe's webhook. Off (404) unless STRIPE_WEBHOOK_SECRET is set. Every event's signature is
 * checked against the raw body before anything's read from it; then the mirrors are updated
 * (customers, subscriptions, invoices), matching clients by email. Answers 200 for anything it
 * doesn't use, so Stripe doesn't keep resending it. Point Stripe at https://<APP_URL>/api/stripe/webhook.
 */
export async function POST(req: Request) {
  const secret = stripeWebhookSecret();
  if (!isLive() || !secret) return json({ error: "not found" }, 404);
  const body = await req.text();
  if (body.length > 512_000) return json({ error: "too big" }, 413);
  if (!verifyStripeSignature(body, req.headers.get("stripe-signature"), secret)) return json({ error: "bad signature" }, 400);
  let event: { id?: unknown; type?: unknown; livemode?: unknown; data?: { object?: Record<string, unknown> } };
  try {
    event = JSON.parse(body);
  } catch {
    return json({ error: "bad body" }, 400);
  }
  try {
    const r = await applyStripeEvent(event);
    if (r === "no match") console.error(`stripe ${String(event.type)}: no client with that email`);
    return json({ received: true, result: r });
  } catch (e) {
    // a 500 makes Stripe try again later
    console.error("stripe webhook failed", e instanceof Error ? e.message : e);
    return json({ error: "failed" }, 500);
  }
}
