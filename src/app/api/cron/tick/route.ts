import { timingSafeEqual } from "node:crypto";
import { runTick } from "@/server/live/reminders";
import { json } from "@/server/http/guard";

export const dynamic = "force-dynamic";

/**
 * Sends whatever reminders are due. Called every few minutes by the homelab's cron container
 * with `Authorization: Bearer $CRON_SECRET`. Safe to call twice: each send is written once.
 */
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET ?? "";
  const got = req.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
  const ok = secret.length >= 24 && got.length === secret.length && timingSafeEqual(Buffer.from(got), Buffer.from(secret));
  if (!ok) return json({ error: "no" }, 401);
  try {
    return json(await runTick());
  } catch (e) {
    console.error("reminder tick failed", e instanceof Error ? e.message : e);
    return json({ error: "tick failed" }, 500);
  }
}
