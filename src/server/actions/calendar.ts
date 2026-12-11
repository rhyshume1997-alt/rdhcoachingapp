"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { kindFor, offPlanProblems, type OffPlanInput } from "@/domain/engagement/off-plan";
import { shortWhen } from "@/domain/coaching/calendar";
import { appUrl, isLive, londonDate } from "../env";
import { calendarFeedMadeAt, newCalendarFeed, requireClient, requireCoach, stopCalendarFeed } from "../auth";
import { addTimeOff, coachMoveBooking, moveMyBooking, removeTimeOff, type TimeOffInput } from "../live/calendar";
import { logCardio } from "../live/goals";
import { notifyCoach, notifyEvent } from "../live/reminders";

/** Tell the other side after the response has gone, so nobody waits on push services. */
const later = (job: () => Promise<unknown>) =>
  after(async () => {
    try { await job(); } catch (e) { console.error("notify failed", e instanceof Error ? e.message : e); }
  });

const me = async () => {
  if (!isLive()) throw new Error("live mode only");
  const s = await requireClient();
  return { userId: s.userId, role: "client" as const, clientId: s.clientId };
};
const rhys = async () => {
  if (!isLive()) throw new Error("live mode only");
  const s = await requireCoach();
  return { userId: s.userId, role: "coach" as const };
};

/* ------------------------------ the client ------------------------------ */

/** Moves their booking in one step. Rhys hears "Sam moved their session to Thu 10:00", nothing more. */
export async function moveBookingAction(id: string, date: string, start: string) {
  const who = await me();
  const r = await moveMyBooking(who, String(id), String(date), String(start));
  if (r.ok && r.note) {
    const n = r.note;
    later(() => notifyCoach(n.coachId, n.clientId, { kind: "moved", name: n.name, session: n.session, when: n.when, to: n.to }, `${id}:moved:${date}T${start}`));
  }
  revalidatePath("/app/book");
  revalidatePath("/app");
  return r.ok ? { ok: true as const } : r;
}

/** An off-plan session: a class, cardio, sport or another gym session. It earns nothing. */
export async function logOffPlanAction(input: OffPlanInput) {
  const who = await me();
  const e = { ...input, minutes: Math.round(Number(input?.minutes)), rpe: input?.rpe == null ? undefined : Number(input.rpe), date: String(input?.date ?? "") };
  const probs = offPlanProblems(e, londonDate());
  if (probs.length) return { ok: false as const, error: probs[0]! };
  const r = await logCardio(who, { date: e.date, kind: kindFor(e.type, e.cardio), minutes: e.minutes, rpe: e.rpe ?? null, label: e.label ?? null, note: e.note ?? null, effort: null });
  revalidatePath("/app/train");
  revalidatePath("/app/cardio");
  return r;
}

/* ------------------------------ Rhys ------------------------------ */

export async function coachMoveBookingAction(id: string, date: string, start: string) {
  const who = await rhys();
  const r = await coachMoveBooking(who, String(id), String(date), String(start));
  if (r.ok) {
    const to = shortWhen(String(date), String(start));
    later(() => notifyEvent(who, [r.clientId], "booking_cancelled", `${id}:moved:${date}T${start}`, { session: r.session, when: r.when }, new Date(),
      { title: `Rhys has moved your session to ${to}`.slice(0, 60), body: `${r.session}, ${r.when}. It's in Book in the app.` }));
  }
  revalidatePath("/rhys/bookings");
  return r.ok ? { ok: true as const } : r;
}

export async function addTimeOffAction(t: TimeOffInput) {
  const r = await addTimeOff(await rhys(), {
    from: String(t?.from ?? ""), until: t?.until ? String(t.until) : null,
    fromTime: t?.fromTime ? String(t.fromTime) : null, toTime: t?.toTime ? String(t.toTime) : null, note: t?.note ? String(t.note).slice(0, 80) : null,
  });
  revalidatePath("/rhys/bookings");
  return r;
}

export async function removeTimeOffAction(id: string) {
  const r = await removeTimeOff(await rhys(), String(id));
  revalidatePath("/rhys/bookings");
  return r;
}

/** A new private calendar link. The old one stops working. The link is only shown this once. */
export async function newCalendarFeedAction(): Promise<{ ok: true; url: string; madeAt: string | null } | { ok: false }> {
  const who = await rhys();
  const r = await newCalendarFeed(who);
  if (!r.ok) return { ok: false };
  return { ok: true, url: `${appUrl()}/api/calendar/${r.token}.ics`, madeAt: await calendarFeedMadeAt(who) };
}

export async function stopCalendarFeedAction() {
  await stopCalendarFeed(await rhys());
  revalidatePath("/rhys/bookings");
  return { ok: true as const };
}
