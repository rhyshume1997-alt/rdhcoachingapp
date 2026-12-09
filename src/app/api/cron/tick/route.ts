import { timingSafeEqual } from "node:crypto";
import { runTick } from "@/server/live/reminders";
import { runBillingTick } from "@/server/live/billing";
import { json } from "@/server/http/guard";

export const dynamic = "force-dynamic";

/**
 * Sends whatever reminders are due, and catches Stripe up (notices, the friend coupon, rewards). Called every few minutes by the homelab's cron container
 * with `Authorization: Bearer $CRON_SECRET`. Safe to call twice: each send is written once.
 */
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET ?? "";
  const got = req.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
  const ok = secret.length >= 24 && got.length === secret.length && timingSafeEqual(Buffer.from(got), Buffer.from(secret));
  if (!ok) return json({ error: "no" }, 401);
  // Each half runs whatever happens to the other.
  const [reminders, billing] = await Promise.allSettled([runTick(), runBillingTick()]);
  for (const [name, r] of [["reminder", reminders], ["billing", billing]] as const) {
    if (r.status === "rejected") console.error(`${name} tick failed`, r.reason instanceof Error ? r.reason.message : r.reason);
  }
  const body = { reminders: reminders.status === "fulfilled" ? reminders.value : null, billing: billing.status === "fulfilled" ? billing.value : null };
  return json(body, reminders.status === "fulfilled" && billing.status === "fulfilled" ? 200 : 500);
}
