"use server";

import { revalidatePath } from "next/cache";
import { getSession, requireCoach } from "../auth";
import { isLive } from "../env";
import { endWalk, markShown, setClientTour } from "../live/walkthrough";

/** The first-login walkthrough. Either role, their own row only (RLS). Nothing is sent by the phone but what happened. */

export async function walkShownAction(): Promise<void> {
  if (!isLive()) return;
  const s = await getSession();
  if (!s) return;
  await markShown({ userId: s.userId, role: s.role }, s.tokenHash);
}

export async function walkEndAction(how: unknown): Promise<void> {
  if (!isLive()) return;
  const s = await getSession();
  if (!s || (how !== "done" && how !== "skipped")) return;
  await endWalk({ userId: s.userId, role: s.role }, how);
}

/** Rhys: whether new clients get shown round on their first couple of logins. */
export async function setClientTourAction(on: unknown) {
  if (!isLive()) return { ok: false as const, error: "live mode only" };
  const s = await requireCoach();
  const r = await setClientTour({ userId: s.userId, role: "coach" }, on === true);
  revalidatePath("/rhys/set-up");
  return r;
}
