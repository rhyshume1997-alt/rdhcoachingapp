"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { requireClient, requireCoach } from "../auth";
import { isLive } from "../env";
import { myCoachAndName } from "../live/goals";
import {
  applyToClients, askIntake, discardIntakeDraft, publishIntake, saveHabitTweak, saveIntakeDraft, saveMyIntake, saveTweak, setAskOnJoin, staleTweakCount, type Which,
} from "../live/questions";
import type { PlanKind } from "@/domain/coaching/copy-plans";
import { notifyCoach } from "../live/reminders";

/** Questions just for one client, and the Initial Q&A. Rhys's actions, then the client's. */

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

export async function saveTweakAction(clientId: string, which: Which, tweak: unknown) {
  const r = await saveTweak(await rhys(), String(clientId), which, tweak);
  revalidatePath(`/rhys/clients/${clientId}`);
  return r;
}

export async function saveHabitTweakAction(clientId: string, tweak: unknown) {
  const r = await saveHabitTweak(await rhys(), String(clientId), tweak);
  revalidatePath(`/rhys/clients/${clientId}`);
  return r;
}

/** How many clients on these tiers have their own changes that wouldn't be on this version. */
export async function staleTweakCountAction(kind: PlanKind, tierIds: string[], body: unknown) {
  return staleTweakCount(await rhys(), kind, tierIds, body);
}

/** Copies one client's check-in and habit changes to others. `commit` false only previews. */
export async function applyToClientsAction(fromId: string, toIds: string[], commit: boolean) {
  const r = await applyToClients(await rhys(), String(fromId), toIds, commit === true);
  if (commit && r.ok) revalidatePath("/rhys/clients/[id]", "page");
  return r;
}

export async function askIntakeAction(clientId: string) {
  const r = await askIntake(await rhys(), String(clientId));
  revalidatePath(`/rhys/clients/${clientId}`);
  return r;
}

export async function saveIntakeDraftAction(body: unknown) {
  return saveIntakeDraft(await rhys(), body);
}

export async function publishIntakeAction() {
  const r = await publishIntake(await rhys());
  revalidatePath("/rhys/setup/intake");
  return r;
}

export async function discardIntakeDraftAction() {
  await discardIntakeDraft(await rhys());
  revalidatePath("/rhys/setup/intake");
  return { ok: true as const };
}

export async function setAskOnJoinAction(on: boolean) {
  const r = await setAskOnJoin(await rhys(), !!on);
  revalidatePath("/rhys/setup/intake");
  return r;
}

/** The client saves part-way, or sends. Rhys hears that it's in, never what it says. */
export async function saveMyIntakeAction(answers: unknown, send: boolean) {
  const who = await me();
  const r = await saveMyIntake(who, answers, !!send);
  if (r.ok && r.sent) {
    after(async () => {
      try {
        const m = await myCoachAndName(who);
        if (m) await notifyCoach(m.coachId, who.clientId, { kind: "intake_answered", name: m.name }, new Date().toISOString());
      } catch (e) { console.error("notify failed", e instanceof Error ? e.message : e); }
    });
    revalidatePath("/app");
  }
  return r;
}
