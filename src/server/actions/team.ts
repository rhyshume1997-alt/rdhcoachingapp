"use server";

import { revalidatePath } from "next/cache";
import { requireClient, requireCoach } from "../auth";
import { isLive } from "../env";
import { addMyWin, changeMyTeamWin, hideTeamWin, postTeamWin, saveLiftingLabLink } from "../live/team";

/**
 * Team wins: a client adds their own win, or takes it off; Rhys posts a win the client said yes to,
 * or hides one. Nothing here notifies anyone and nothing is posted on its own.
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
const fresh = () => { revalidatePath("/app/team"); revalidatePath("/app/proof"); revalidatePath("/rhys/proof"); };

export async function addTeamWinAction(winKey: string, showNumbers: boolean) {
  const r = await addMyWin(await me(), String(winKey), showNumbers === true);
  fresh();
  return r.ok ? { ok: true as const } : r;
}

export async function changeTeamWinAction(id: string, change: { on?: boolean; numbers?: boolean }) {
  const c = { ...(typeof change?.on === "boolean" ? { on: change.on } : {}), ...(typeof change?.numbers === "boolean" ? { numbers: change.numbers } : {}) };
  const r = await changeMyTeamWin(await me(), String(id), c);
  fresh();
  return r;
}

export async function postTeamWinAction(askId: string) {
  const r = await postTeamWin(await rhys(), String(askId));
  fresh();
  return r.ok ? { ok: true as const } : r;
}

export async function hideTeamWinAction(id: string, hidden: boolean) {
  const r = await hideTeamWin(await rhys(), String(id), hidden === true);
  fresh();
  return r;
}

export async function liftingLabLinkAction(url: string) {
  const r = await saveLiftingLabLink(await rhys(), String(url ?? ""));
  revalidatePath("/rhys/proof");
  return r;
}
