"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { requireClient } from "../auth";
import { isLive } from "../env";
import { logFood, setHabit } from "../live/client";
import { markRead } from "../live/from-rhys";
import { bookSession, cancelMyBooking, myBookingNote } from "../live/booking";
import { setMealSwap } from "../live/meals";
import { markAllRead, notifyCoach, saveMyPrefs } from "../live/reminders";
import { logCardio, myCoachAndName, proposeGoal, removeCardio, withdrawGoal, type CardioInput, type GoalInput } from "../live/goals";

/** Tell Rhys after the response has gone, so the client isn't kept waiting on push services. */
const tellRhys = (job: () => Promise<unknown>) =>
  after(async () => {
    try { await job(); } catch (e) { console.error("notify failed", e instanceof Error ? e.message : e); }
  });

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
  const who = await me();
  const r = await bookSession(who, String(typeId), String(date), String(start));
  if (r.ok) tellRhys(async () => {
    const n = await myBookingNote(who, r.id);
    if (n) await notifyCoach(n.coachId, n.clientId, { kind: "booked", name: n.name, session: n.session, when: n.when }, `${r.id}:booked`);
  });
  revalidatePath("/app/book");
  revalidatePath("/app");
  return r;
}

export async function cancelMyBookingAction(id: string) {
  const who = await me();
  const r = await cancelMyBooking(who, String(id));
  if (r.ok) tellRhys(async () => {
    const n = await myBookingNote(who, String(id));
    if (n) await notifyCoach(n.coachId, n.clientId, { kind: "cancelled", name: n.name, session: n.session, when: n.when }, `${id}:cancelled`);
  });
  revalidatePath("/app/book");
  revalidatePath("/app");
  return r;
}

export async function logCardioAction(entry: CardioInput) {
  const r = await logCardio(await me(), entry ?? {});
  revalidatePath("/app/cardio");
  return r;
}

export async function removeCardioAction(id: string) {
  const r = await removeCardio(await me(), String(id));
  revalidatePath("/app/cardio");
  return r;
}

export async function proposeGoalAction(goal: GoalInput) {
  const who = await me();
  const r = await proposeGoal(who, goal ?? {});
  if (r.ok) tellRhys(async () => {
    const m = await myCoachAndName(who);
    if (m) await notifyCoach(m.coachId, who.clientId, { kind: "goal_proposed", name: m.name }, r.id);
  });
  revalidatePath("/app/goals");
  return r;
}

export async function withdrawGoalAction(id: string) {
  const r = await withdrawGoal(await me(), String(id));
  revalidatePath("/app/goals");
  return r;
}

export async function setMealSwapAction(mealId: string, position: number, foodId: string | null) {
  const r = await setMealSwap(await me(), String(mealId), Number(position), foodId == null ? null : String(foodId));
  revalidatePath("/app/meals");
  return r;
}

export async function saveReminderPrefsAction(prefs: { off: string[]; quiet: { from: string; to: string }; trainingDays: number[] }) {
  const r = await saveMyPrefs(await me(), prefs);
  return r;
}

export async function markRemindersReadAction() {
  const who = await me();
  await markAllRead(who);
  revalidatePath("/app");
}
