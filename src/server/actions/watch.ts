"use server";

import { revalidatePath } from "next/cache";
import { requireCoach } from "../auth";
import { isLive } from "../env";
import { dismissPattern, snoozeRisk } from "../live/radar";
import { hidePast, markContacted } from "../live/winback";

/** Rhys's buttons on At risk, Patterns and Past clients. Nothing here sends anything to a client. */

const rhys = async () => {
  if (!isLive()) throw new Error("live mode only");
  const s = await requireCoach();
  return { userId: s.userId, role: "coach" as const };
};
const fresh = () => { revalidatePath("/rhys", "layout"); };

export async function snoozeRiskAction(clientId: string) {
  const r = await snoozeRisk(await rhys(), String(clientId));
  fresh();
  return r;
}

export async function dismissPatternAction(clientId: string, key: string) {
  const r = await dismissPattern(await rhys(), String(clientId), String(key).slice(0, 60));
  fresh();
  return r;
}

export async function markContactedAction(clientId: string, note: string) {
  const r = await markContacted(await rhys(), String(clientId), String(note ?? "").slice(0, 400));
  fresh();
  return r;
}

export async function hidePastAction(clientId: string) {
  const r = await hidePast(await rhys(), String(clientId));
  fresh();
  return r;
}
