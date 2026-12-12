"use server";

import { revalidatePath } from "next/cache";
import { requireCoach } from "../auth";
import { isLive } from "../env";
import { setTierPrice } from "../live/insights";
import { parsePrice } from "@/domain/business/insights";

/** Rhys's monthly price for a tier: the estimate on Numbers, and what clients on it see on Payments. Blank clears it. */
export async function setTierPriceAction(tierId: string, raw: string): Promise<{ ok: boolean; error?: string }> {
  if (!isLive()) throw new Error("live mode only");
  const s = await requireCoach();
  const text = String(raw ?? "").trim();
  const pence = text === "" ? null : parsePrice(text);
  if (text !== "" && pence == null) return { ok: false, error: "Put the monthly price in pounds, like 120 or 99.50." };
  const r = await setTierPrice({ userId: s.userId, role: "coach" }, String(tierId), pence);
  if (r.ok) { revalidatePath("/rhys/insights"); revalidatePath("/rhys/payments"); revalidatePath("/app/payments"); }
  return r;
}
