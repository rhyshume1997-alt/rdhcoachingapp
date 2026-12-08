"use server";

import { revalidatePath } from "next/cache";
import { requireClient } from "../auth";
import { isLive } from "../env";
import { logFood, setHabit } from "../live/client";
import { markRead } from "../live/from-rhys";
import { bookSession, cancelMyBooking } from "../live/booking";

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

/** Opening an announcement, or seeing a win, counts as reading it. Rhys sees counts, not names. */
export async function markReadAction(kind: "announcement" | "win", ids: string[]) {
  await markRead(await me(), kind, Array.isArray(ids) ? ids.map(String) : []);
}

export async function bookAction(typeId: string, date: string, start: string) {
  const r = await bookSession(await me(), String(typeId), String(date), String(start));
  revalidatePath("/app/book");
  revalidatePath("/app");
  return r;
}

export async function cancelMyBookingAction(id: string) {
  const r = await cancelMyBooking(await me(), String(id));
  revalidatePath("/app/book");
  revalidatePath("/app");
  return r;
}
