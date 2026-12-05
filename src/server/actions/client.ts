"use server";

import { revalidatePath } from "next/cache";
import { requireClient } from "../auth";
import { isLive } from "../env";
import { logFood, setHabit } from "../live/client";

const me = async () => {
  if (!isLive()) throw new Error("live mode only");
  const s = await requireClient();
  return { userId: s.userId, role: "client" as const, clientId: s.clientId };
};

export async function setHabitAction(habitKey: string, done: boolean, value: number | null) {
  const r = await setHabit(await me(), String(habitKey), !!done, value == null ? null : Number(value));
  revalidatePath("/app");
  return r;
}

export async function logFoodAction(_: { error?: string; ok?: boolean }, f: FormData): Promise<{ error?: string; ok?: boolean }> {
  const n = (k: string) => { const v = String(f.get(k) ?? "").trim(); return v === "" ? null : Number(v); };
  const r = await logFood(await me(), { proteinG: n("protein"), carbsG: n("carbs"), fatG: n("fat") });
  revalidatePath("/app/food");
  revalidatePath("/app");
  return r.ok ? { ok: true } : { error: r.error };
}
