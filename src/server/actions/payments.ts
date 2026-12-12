"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { parsePrice } from "@/domain/business/insights";
import { END_REASONS } from "@/domain/business/billing";
import { fmtDate } from "@/lib/dates";
import { requireClient, requireCoach } from "../auth";
import { isLive } from "../env";
import { giveMyNotice, saveClientPrice, savePortal, withdrawMyNotice } from "../live/payments";
import { notifyCoach } from "../live/reminders";
import { clearCancelAt, setCancelAt, stripeApiOn } from "../stripe";

/**
 * Payments. Rhys sets each client's price and Stripe link; a client gives or withdraws notice in one tap. Rhys
 * hears straight away (name and end date only, never the reason). With STRIPE_SECRET_KEY set,
 * Stripe's subscription is told to stop on the end date, or to carry on if they change their mind.
 */

const rhys = async () => {
  if (!isLive()) throw new Error("live mode only");
  const s = await requireCoach();
  return { userId: s.userId, role: "coach" as const };
};
const me = async () => {
  if (!isLive()) throw new Error("live mode only");
  const s = await requireClient();
  return { userId: s.userId, role: "client" as const, clientId: s.clientId };
};
/** After the response has gone, so nobody waits on Stripe or push services. */
const later = (what: string, job: () => Promise<unknown>) =>
  after(async () => {
    try { await job(); } catch (e) { console.error(`${what} failed`, e instanceof Error ? e.message : e); }
  });

const touched = () => {
  revalidatePath("/rhys/payments");
  revalidatePath("/rhys/insights");
  revalidatePath("/app/payments");
};

export async function saveClientPriceAction(clientId: string, price: string, url: string, other: boolean): Promise<{ ok: true } | { ok: false; error: string }> {
  const who = await rhys();
  const text = String(price ?? "").trim();
  const pence = text === "" ? null : parsePrice(text);
  if (text !== "" && pence == null) return { ok: false, error: "Put the monthly price in pounds, like 120 or 99.50." };
  const id = String(clientId);
  const r = await saveClientPrice(who, id, pence, String(url ?? ""), other === true);
  if (r.ok) { touched(); revalidatePath(`/rhys/clients/${id}`); }
  return r;
}

export async function savePortalAction(url: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const r = await savePortal(await rhys(), String(url ?? ""));
  if (r.ok) touched();
  return r;
}

export async function giveNoticeAction(reason: string): Promise<{ ok: true; endsOn: string; rule: "period" | "month" } | { ok: false; error: string }> {
  const who = await me();
  // the reason is optional and only ever one of the fixed answers
  const why = (END_REASONS as readonly string[]).includes(String(reason)) ? String(reason) : null;
  const r = await giveMyNotice(who, why);
  if (!r.ok) return r;
  later("notice note", () => notifyCoach(r.coachId, who.clientId, { kind: "notice_given", name: r.name, ends: fmtDate(r.endsOn, "long") }, `${r.noticeId}:given`));
  if (r.subscriptionId && stripeApiOn()) {
    const sub = r.subscriptionId;
    later("stripe cancel_at", async () => { if (!(await setCancelAt(sub, r.endsOn))) console.error("stripe cancel_at not set; Rhys stops it by hand"); });
  }
  revalidatePath("/app/payments");
  revalidatePath("/rhys");
  revalidatePath("/rhys/payments");
  return { ok: true, endsOn: r.endsOn, rule: r.rule };
}

export async function withdrawNoticeAction(): Promise<{ ok: true } | { ok: false; error: string }> {
  const who = await me();
  const r = await withdrawMyNotice(who);
  if (!r.ok) return r;
  later("notice note", () => notifyCoach(r.coachId, who.clientId, { kind: "notice_withdrawn", name: r.name }, `withdrawn:${Date.now()}`));
  if (r.subscriptionId && stripeApiOn()) {
    const sub = r.subscriptionId;
    later("stripe cancel_at", async () => { if (!(await clearCancelAt(sub))) console.error("stripe cancel_at not cleared; Rhys clears it by hand"); });
  }
  revalidatePath("/app/payments");
  revalidatePath("/rhys");
  revalidatePath("/rhys/payments");
  return { ok: true };
}
