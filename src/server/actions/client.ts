"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { requireClient } from "../auth";
import { isLive, londonDate } from "../env";
import { setFoodDayComplete } from "../live/food-day";
import { addFoodEntry, logFood, removeFoodEntry, saveHabitDay } from "../live/client";
import type { FoodEntry } from "@/domain/nutrition/food-left";
import { markRead } from "../live/from-rhys";
import { addScannedFood, lookupBarcode, type Lookup } from "../live/food-scan";
import { addSavedMeal, addSourcedFood, copyYesterday, deleteSavedMeal, removeFoodEntries, saveMeal, searchOff, type OffSearch } from "../live/food-search";
import type { SavedMeal } from "@/domain/nutrition/saved-meals";
import { saveDaily } from "../live/daily";
import { bookSession, cancelMyBooking, myBookingNote } from "../live/booking";
import { setMealSwap } from "../live/meals";
import { afterHabits } from "../live/auto-messages";
import { habitAlert } from "@/domain/coaching/coach-alerts";
import { noteActivity, markAllRead, notifyCoach, saveMyPrefs } from "../live/reminders";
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

/**
 * Save (or Save and "Complete for the day") the habits for one day: today or the last two days. The
 * server works out what counts, and checks the day again.
 */
export async function saveHabitDayAction(day: string, entries: { habitKey: string; done: boolean; value: number | null }[], complete: boolean) {
  const clean = Array.isArray(entries) ? entries.map((e) => ({ habitKey: String(e?.habitKey), done: !!e?.done, value: e?.value == null ? null : Number(e.value) })) : [];
  const who=await me();
  const r = await saveHabitDay(who, String(day), clean, !!complete);
  revalidatePath("/app");
  if (!r.ok) return r;
  // Rhys hears what's saved, not which button was tapped
  const kind = habitAlert(r.change);
  if (kind) tellRhys(async () => {
    await noteActivity(who, { kind, habits: r.change }, r.change.day);
    if (kind === "habits_done") await afterHabits(who, r.change.day);
  });
  return { ok: true as const, day: r.day };
}

/** Today's (or yesterday's) answers to Rhys's daily questions, as they stand. No points. */
export async function saveDailyAction(day: string, answers: Record<string, string | number | null>) {
  const who=await me();
  const r=await saveDaily(who,String(day),answers??{});
  if(r.ok && r.saved>0)tellRhys(()=>noteActivity(who,{kind:"daily",day:String(day)},String(day)));
  return r;
}

export async function logFoodAction(_: { error?: string; ok?: boolean }, f: FormData): Promise<{ error?: string; ok?: boolean }> {
  const n = (k: string) => { const v = String(f.get(k) ?? "").trim(); return v === "" ? null : Number(v); };
  const who=await me();
  const r = await logFood(who, { proteinG: n("protein"), carbsG: n("carbs"), fatG: n("fat") });
  revalidatePath("/app/food");
  revalidatePath("/app");
  // clearing the day isn't logging food
  if (r.ok && ["protein","carbs","fat"].some(k=>n(k)!=null)) {const ref=londonDate();tellRhys(()=>noteActivity(who,{kind:"food"},ref));}
  return r.ok ? { ok: true } : { error: r.error };
}

/** Add what they've just eaten: macros in grams, or calories only. `id` (made on the phone) makes a retry safe: the same id never adds twice. */
export async function addFoodAction(v: { id?: string | null; kind: "macros" | "kcal"; proteinG?: number | null; carbsG?: number | null; fatG?: number | null; kcal?: number | null }): Promise<{ ok: true; entry: FoodEntry } | { ok: false; error: string }> {
  const num = (x: unknown) => (x == null || x === "" ? null : Number(x));
  const who=await me();
  const r = await addFoodEntry(who, { id: v?.id == null ? null : String(v.id), kind: v?.kind === "kcal" ? "kcal" : "macros", proteinG: num(v?.proteinG), carbsG: num(v?.carbsG), fatG: num(v?.fatG), kcal: num(v?.kcal) });
  revalidatePath("/app");
  revalidatePath("/app/food");
  if (r.ok) {const ref=r.entry.id;tellRhys(()=>noteActivity(who,{kind:"food"},ref));}
  return r;
}

/** Look a scanned (or typed) barcode up on Open Food Facts. Clients only; only the barcode leaves the app. */
export async function lookupBarcodeAction(code: string): Promise<Lookup> {
  await me();
  return lookupBarcode(String(code ?? ""));
}

/** Add a scanned packet: the server works out the grams from Open Food Facts' numbers and the amount. */
export async function addScannedFoodAction(v: { id?: string | null; code: string; amount: number | null }): Promise<{ ok: true; entry: FoodEntry } | { ok: false; error: string }> {
  const amount = v?.amount == null || (v.amount as unknown) === "" ? null : Number(v.amount);
  const who=await me();
  const r = await addScannedFood(who, { id: v?.id == null ? null : String(v.id), code: String(v?.code ?? ""), amount });
  revalidatePath("/app");
  revalidatePath("/app/food");
  if (r.ok) {const ref=r.entry.id;tellRhys(()=>noteActivity(who,{kind:"food"},ref));}
  return r;
}

/** Undo an entry from today. */
export async function removeFoodAction(id: string): Promise<{ ok: boolean; error?: string }> {
  const r = await removeFoodEntry(await me(), String(id));
  revalidatePath("/app");
  revalidatePath("/app/food");
  return r;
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
  const who=await me();
  const r = await logCardio(who, entry ?? {});
  revalidatePath("/app/cardio");
  if (r.ok && (!!r.id)) {const ref=r.id!;tellRhys(()=>noteActivity(who,{kind:"cardio",day:String(entry.date)},ref));}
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
  const who=await me();
  const r = await setMealSwap(who, String(mealId), Number(position), foodId == null ? null : String(foodId));
  revalidatePath("/app/meals");
  if (r.ok) {const ref=londonDate()+":"+mealId+":"+position;tellRhys(()=>noteActivity(who,{kind:"swap"},ref));}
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

/* ------------------------------ food search, Copy yesterday, saved meals ------------------------------ */

const foodChanged = () => { revalidatePath("/app"); revalidatePath("/app/food"); };
type Many = { ok: true; entries: FoodEntry[]; skipped: number } | { ok: false; error: string };

/** Search Open Food Facts by name, on a tap. Only the words typed leave the app. */
export async function searchOffAction(term: string): Promise<OffSearch> {
  await me();
  return searchOff(String(term ?? "").slice(0, 100));
}

/** Add a food picked from search: which food and how much. The server works the numbers out from the source. */
export async function addSourcedFoodAction(v: { id?: string | null; source: string; ref: string; amount: number | null }): Promise<{ ok: true; entry: FoodEntry } | { ok: false; error: string }> {
  const amount = v?.amount == null || (v.amount as unknown) === "" ? null : Number(v.amount);
  const who=await me();
  const r = await addSourcedFood(who, { id: v?.id == null ? null : String(v.id), source: String(v?.source ?? ""), ref: String(v?.ref ?? ""), amount });
  foodChanged();
  if (r.ok) {const ref=r.entry.id;tellRhys(()=>noteActivity(who,{kind:"food"},ref));}
  return r;
}

/** Yesterday's food, added to today in one go. `batchId` (made on the phone) makes a retry safe. */
export async function copyYesterdayAction(batchId: string): Promise<Many> {
  const who=await me();
  const r = await copyYesterday(who, String(batchId ?? ""));
  foodChanged();
  if (r.ok && (r.entries.length>0)) {const ref=String(batchId);tellRhys(()=>noteActivity(who,{kind:"food"},ref));}
  return r;
}

/** Undo several at once (after Copy yesterday or a saved meal). */
export async function removeFoodEntriesAction(ids: string[]): Promise<{ ok: boolean; removed: number }> {
  const r = await removeFoodEntries(await me(), Array.isArray(ids) ? ids.map(String) : []);
  foodChanged();
  return r;
}

/** Save today's entries (the ones picked, or all) as a meal with a name. */
export async function saveMealAction(v: { id: string; name: string; entryIds?: string[] | null }): Promise<{ ok: true; meal: SavedMeal } | { ok: false; error: string }> {
  const r = await saveMeal(await me(), { id: String(v?.id ?? ""), name: String(v?.name ?? ""), entryIds: Array.isArray(v?.entryIds) ? v.entryIds.map(String) : null });
  revalidatePath("/app/food");
  return r;
}

/** Add every item of a saved meal to today. */
export async function addSavedMealAction(mealId: string, batchId: string): Promise<Many> {
  const who=await me();
  const r = await addSavedMeal(who, String(mealId ?? ""), String(batchId ?? ""));
  foodChanged();
  if (r.ok && (r.entries.length>0)) {const ref=String(batchId);tellRhys(()=>noteActivity(who,{kind:"food"},ref));}
  return r;
}

export async function deleteSavedMealAction(id: string): Promise<{ ok: boolean; error?: string }> {
  const r = await deleteSavedMeal(await me(), String(id ?? ""));
  revalidatePath("/app/food");
  return r;
}

/** "Complete the day" for today's food, or reopen it. Only today, and only with something logged. */
export async function completeFoodDayAction(done: boolean): Promise<{ ok: true } | { ok: false; error: string }> {
  const who=await me();
  const r = await setFoodDayComplete(who, !!done);
  revalidatePath("/app/food");
  revalidatePath("/app");
  if (r.ok && (done)) {const ref=londonDate();tellRhys(()=>noteActivity(who,{kind:"food_done",day:ref},ref));}
  return r;
}
