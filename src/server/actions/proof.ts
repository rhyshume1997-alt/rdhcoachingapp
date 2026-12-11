"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { requireClient, requireCoach } from "../auth";
import { isLive } from "../env";
import { answerAsk, askFor, askToUseWin, changeUse, dismissSuggestion, undismissSuggestion, saveReviewLink, type Answer } from "../live/proof";
import { notifyCoach, notifyEvent } from "../live/reminders";

/**
 * Proof: Rhys asks, the client answers. Every ask is a tap from Rhys; nothing goes to a client on
 * its own. Notifications carry fixed words only, never the win, the words or the answer.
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
/** Send after the response has gone, so nobody waits on push services. */
const later = (job: () => Promise<unknown>) =>
  after(async () => {
    try { await job(); } catch (e) { console.error("notify failed", e instanceof Error ? e.message : e); }
  });

export async function askAction(clientId: string, kind: "testimonial" | "review" | "win", source: string) {
  const who = await rhys();
  const r = kind === "win" ? await askToUseWin(who, String(clientId), String(source)) : kind === "review" || kind === "testimonial" ? await askFor(who, String(clientId), kind, String(source)) : null;
  if (!r) return { ok: false as const, error: "Pick what to ask." };
  if (r.ok) later(() => notifyEvent(who, [String(clientId)], "rhys_asks", r.id));
  revalidatePath("/rhys/proof");
  revalidatePath("/rhys");
  return r;
}

export async function dismissAction(key: string) {
  const r = await dismissSuggestion(await rhys(), String(key));
  revalidatePath("/rhys/proof");
  revalidatePath("/rhys");
  return r;
}

export async function undismissAction(key: string) {
  const r = await undismissSuggestion(await rhys(), String(key));
  revalidatePath("/rhys/proof");
  revalidatePath("/rhys");
  return r;
}

export async function reviewLinkAction(url: string) {
  const r = await saveReviewLink(await rhys(), String(url ?? ""));
  revalidatePath("/rhys/proof");
  return r;
}

export async function answerAskAction(id: string, answer: Answer) {
  const who = await me();
  const r = await answerAsk(who, String(id), answer ?? {});
  if (r.ok) later(() => notifyCoach(r.coachId, who.clientId, { kind: "proof_answered", name: r.name }, `${id}:answered`));
  revalidatePath("/app/proof");
  revalidatePath("/app");
  return r.ok ? { ok: true as const } : r;
}

export async function changeUseAction(id: string, use: string) {
  const who = await me();
  const r = await changeUse(who, String(id), use);
  if (r.ok && r.changed) later(() => notifyCoach(r.coachId, who.clientId, { kind: "proof_changed", name: r.name }, `${id}:changed:${Date.now()}`));
  revalidatePath("/app/proof");
  return r.ok ? { ok: true as const } : r;
}
