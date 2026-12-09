import { handleStripeEvent } from "@/server/live/billing";
import { json } from "@/server/http/guard";
import { verifyWebhook } from "@/server/stripe";

export const dynamic = "force-dynamic";

/**
 * Stripe's webhook. Only a body signed with STRIPE_WEBHOOK_SECRET in the last five minutes gets in.
 * The handler uses just the ids in it and fetches each object again from Stripe. A 500 makes Stripe
 * try again later; handling twice is harmless.
 */
export async function POST(req: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim() ?? "";
  if (!secret.startsWith("whsec_")) return json({ error: "not set up" }, 503);
  const raw = await req.text();
  if (raw.length > 512 * 1024) return json({ error: "too big" }, 413);
  const e = verifyWebhook(raw, req.headers.get("stripe-signature"), secret);
  if (!e) return json({ error: "bad signature" }, 400);
  try {
    return json({ received: true, result: await handleStripeEvent(e) });
  } catch (err) {
    console.error("stripe webhook failed", e.type, err instanceof Error ? err.message : err);
    return json({ error: "failed" }, 500);
  }
}
