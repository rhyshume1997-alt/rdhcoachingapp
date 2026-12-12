"use server";

import { revalidatePath } from "next/cache";
import { requireClient, requireCoach } from "../auth";
import { isLive } from "../env";
import { moveTier, saveLadderSettings, seeMyMove, seenMovesUp, setUnderstands } from "../live/ladder";

/** Moving up: Rhys's settings, his tick and buttons on a client's page, "Got it" on Today, and the client's seen line. */

const rhys = async () => {
  if (!isLive()) throw new Error("live mode only");
  const s = await requireCoach();
  return { userId: s.userId, role: "coach" as const };
};

export async function saveLadderAction(input: unknown) {
  const r = await saveLadderSettings(await rhys(), input);
  if (r.ok) revalidatePath("/rhys", "layout");
  return r;
}

export async function setUnderstandsAction(clientId: string, on: boolean) {
  const r = await setUnderstands(await rhys(), String(clientId), on === true);
  revalidatePath(`/rhys/clients/${clientId}`);
  return r;
}

export async function moveTierAction(clientId: string, dir: number) {
  const r = await moveTier(await rhys(), String(clientId), dir === -1 ? -1 : 1);
  revalidatePath("/rhys", "layout");
  return r;
}

export async function seenMovesUpAction(ids: string[]) {
  const r = await seenMovesUp(await rhys(), Array.isArray(ids) ? ids.map(String) : []);
  revalidatePath("/rhys", "layout");
  return r;
}

export async function seeMyMoveAction(id: string) {
  if (!isLive()) throw new Error("live mode only");
  const s = await requireClient();
  return seeMyMove({ userId: s.userId, role: "client", clientId: s.clientId }, String(id));
}
