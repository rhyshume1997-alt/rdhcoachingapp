"use server";

import { revalidatePath } from "next/cache";
import { requireClient, requireCoach } from "../auth";
import { isLive } from "../env";
import { endMyCoaching, keepMyCoaching, makeMyCode, myPortalUrl, savePaymentLink, saveReferralOffer, saveWhatsApp } from "../live/billing";

const me = async () => {
  if (!isLive()) throw new Error("live mode only");
  const s = await requireClient();
  return { userId: s.userId, role: "client" as const, clientId: s.clientId, coachId: s.coachId, email: s.email, name: s.name };
};
const rhys = async () => {
  if (!isLive()) throw new Error("live mode only");
  const s = await requireCoach();
  return { userId: s.userId, role: "coach" as const };
};

/** Stripe's own page for card or bank details. The app never sees them. */
export async function portalAction(): Promise<{ url?: string; error?: string }> {
  try {
    const url = await myPortalUrl(await me());
    return url ? { url } : { error: "There's nothing to change yet." };
  } catch {
    return { error: "Couldn't reach the payment page. Try again in a minute." };
  }
}

/** One step. Ends when the paid period does; Rhys is told. */
export async function endCoachingAction(reason: string): Promise<{ endsOn?: string; error?: string }> {
  const r = await endMyCoaching(await me(), String(reason ?? ""));
  revalidatePath("/app/plan");
  return r;
}

export async function keepCoachingAction(): Promise<{ ok: boolean }> {
  const ok = await keepMyCoaching(await me());
  revalidatePath("/app/plan");
  return { ok };
}

export async function referralCodeAction(): Promise<{ code?: string; error?: string }> {
  const r = await makeMyCode(await me());
  revalidatePath("/app/refer");
  return r;
}

export async function savePaymentLinkAction(tierId: string, url: string): Promise<{ ok?: boolean; amountPence?: number | null; error?: string }> {
  const r = await savePaymentLink(await rhys(), String(tierId), String(url ?? ""));
  revalidatePath("/rhys/business");
  return r;
}

export async function saveReferralOfferAction(o: { on: boolean; friendPercentOff: number; referrerPercentOff: number }): Promise<{ ok?: boolean; error?: string }> {
  const r = await saveReferralOffer(await rhys(), { on: !!o?.on, friendPercentOff: Number(o?.friendPercentOff), referrerPercentOff: Number(o?.referrerPercentOff) });
  revalidatePath("/rhys/business");
  return r;
}

export async function saveWhatsAppAction(number: string, on: boolean): Promise<{ ok?: boolean; error?: string }> {
  const r = await saveWhatsApp(await rhys(), String(number ?? ""), !!on);
  revalidatePath("/rhys/business");
  return r;
}
