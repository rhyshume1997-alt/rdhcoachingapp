"use server";

import { revalidatePath } from "next/cache";
import { getSession } from "../auth";
import { isLive } from "../env";
import { logResult, saveLifts, setMyPrefs, type ClientWho } from "../live/group-strength";

/** A member's own Shred 8 actions. Each acts as the signed-in client only, and RLS repeats it. */
async function me(): Promise<ClientWho | null> {
  if (!isLive()) return null;
  const s = await getSession();
  return s && s.role === "client" && s.clientId ? { userId: s.userId, role: "client", clientId: s.clientId } : null;
}
const out = { ok: false as const, error: "You've been signed out. Sign in and try again." };

export async function saveLiftsAction(groupId: string, names: string[]) {
  const who = await me(); if (!who) return out;
  const r = await saveLifts(who, groupId, names);
  revalidatePath(`/app/group/${groupId}/test`);
  return r;
}

export async function logResultAction(groupId: string, liftId: string, weightKg: number, reps: number) {
  const who = await me(); if (!who) return out;
  const r = await logResult(who, groupId, liftId, Number(weightKg), Number(reps));
  revalidatePath(`/app/group/${groupId}/test`);
  return r;
}

export async function setMyPrefsAction(groupId: string, prefs: { tracker?: "app" | "mfp"; named?: boolean }) {
  const who = await me(); if (!who) return out;
  const r = await setMyPrefs(who, groupId, prefs);
  revalidatePath("/app/group");
  revalidatePath(`/app/group/${groupId}/test`);
  return r;
}
