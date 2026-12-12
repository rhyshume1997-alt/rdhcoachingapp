"use server";

import { revalidatePath } from "next/cache";
import { requireCoach } from "../auth";
import { isLive } from "../env";
import { setTierPrice } from "../live/insights";
import { parsePrice } from "@/domain/business/insights";

/** Rhys's monthly price for a tier, used only for the estimate on Numbers. Blank clears it. */
export async function setTierPriceAction(tierId: string, raw: string): Promise<{ ok: boolean; error?: string }> {
  if (!isLive()) throw new Error("live mode only");
  const s = await requireCoach();
  const text = String(raw ?? "").trim();
  const pence = text === "" ? null : parsePrice(text);
  if (text !== "" && pence == null) return { ok: false, error: "Put the monthly price in pounds, like 120 or 99.50." };
  const r = await setTierPrice({ userId: s.userId, role: "coach" }, String(tierId), pence);
  if (r.ok) revalidatePath("/rhys/insights");
  return r;
}
