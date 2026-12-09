"use server";

import { getSession } from "../auth";
import { isLive } from "../env";
import { removePushSubscription, savePushSubscription } from "../live/reminders";

/** Rhys or a client turned on notifications on this phone. */
export async function savePushAction(sub: { endpoint: string; keys: { p256dh: string; auth: string } }): Promise<{ ok: boolean; error?: string }> {
  if (!isLive()) return { ok: false, error: "live mode only" };
  const s = await getSession();
  if (!s) return { ok: false, error: "Sign in first." };
  const r = await savePushSubscription({ userId: s.userId, role: s.role }, sub);
  return r.ok ? { ok: true } : { ok: false, error: r.error };
}

/** Turned off on this phone, or signing out of it. */
export async function removePushAction(endpoint: string): Promise<void> {
  if (!isLive()) return;
  const s = await getSession();
  if (!s || typeof endpoint !== "string") return;
  await removePushSubscription({ userId: s.userId, role: s.role }, endpoint.slice(0, 1000));
}
