"use client";

import {
  addDays, automationProblems, DEFAULT_AUTOMATIONS, DEFAULT_PREFS, remindersForDay, weekdayOf,
  type Automation, type ClientFacts, type ClientPrefs, type CoachFacts, type Reminder,
} from "@/domain/coaching/automations";
import { onboardingStatus } from "@/domain/coaching/onboarding";
import { planForClient, type CoachSetup } from "@/domain/coaching/plans";
import * as F from "./fixtures";
import { createDemoStore } from "./demo-store";
import type { OnboardingState } from "./onboarding-store";

/**
 * PROTOTYPE ONLY. Rhys's automations and Jamie's reminder settings, in localStorage.
 * Phase 1: automation, notification_pref, push_subscription and notification tables (db/schema.sql),
 * a Vercel cron every 15 minutes that runs `dueNow` per client in their time zone, Web Push for
 * installed apps and Resend for email. Nothing here sends anything.
 */

const store = createDemoStore<Automation[]>("rdh:demo:automations:v1", DEFAULT_AUTOMATIONS);
export const useAutomations = store.useStore;
export const resetAutomations = store.reset;
export const AUTOMATIONS_KEY = store.key;

const prefsStore = createDemoStore<ClientPrefs>("rdh:demo:reminder-prefs:v1", DEFAULT_PREFS);
export const useReminderPrefs = prefsStore.useStore;
export const PREFS_KEY = prefsStore.key;

/** A row with a problem is held back until it's fixed, so a half-typed edit never goes out. */
export const effective = (autos: Automation[]) => autos.map((a) => (automationProblems(a).length ? { ...a, on: false } : a));

/** The demo's clock: Saturday morning. */
export const DEMO_NOW = { date: F.TODAY, time: "09:15" };

/** Monday of the demo week (F.week starts Monday 30 Nov). */
const WEEK_START = addDays(F.TODAY, -5);

function jamiePlan(): { plan: Record<string, string>; done: string[] } {
  const plan: Record<string, string> = {};
  const done: string[] = [];
  F.week.forEach((d, i) => {
    const date = addDays(WEEK_START, i);
    if (d.label !== "Rest") plan[date] = d.label;
    if (d.state === "done") done.push(date);
    // the same shape again next week
    if (d.label !== "Rest") plan[addDays(date, 7)] = d.label;
  });
  return { plan, done };
}

/** A simple synthetic week for everyone else: Mon, Tue, Thu, Fri, Sat. */
function genericPlan(): Record<string, string> {
  const plan: Record<string, string> = {};
  for (let i = 0; i < 14; i++) {
    const date = addDays(WEEK_START, i);
    if ([1, 2, 4, 5, 6].includes(weekdayOf(date))) plan[date] = "Today's session";
  }
  return plan;
}

const LAST_SESSION: Record<string, string> = { c2: "2026-11-29", c6: "2026-12-02", c12: "2026-11-14" };
const PHASES: Record<string, { name: string; end: string; next?: string }> = {
  c1: { name: "Growth block 2", end: "2027-02-14" },
  c11: { name: "Diet break", end: "2026-12-12" },
  c3: { name: "Photoshoot prep", end: "2027-01-23", next: "Reverse" },
};

export function clientFacts(id: string, setup: CoachSetup, onb: OnboardingState, prefs?: ClientPrefs): ClientFacts {
  const c = F.coachClients.find((x) => x.id === id)!;
  const tierPlan = planForClient(setup, id);
  const isJamie = id === "c1";
  const { plan, done } = isJamie ? jamiePlan() : { plan: genericPlan(), done: [] as string[] };
  const o = onb.clients[id];
  const st = onboardingStatus(onb.steps, o);
  // Jamie is the client the client screens show, so Jamie is set up for reminders.
  const joined = isJamie || !!o?.invite?.acceptedAt;
  const settingUp = !isJamie && joined && !st.finished;
  const lastStep = Object.values(o?.done ?? {}).sort().at(-1) ?? o?.invite?.acceptedAt ?? F.TODAY;
  return {
    id,
    first: c.name.split(" ")[0]!,
    status: c.status === "paused" ? "paused" : "active",
    joined,
    prefs: isJamie && prefs ? prefs : DEFAULT_PREFS,
    checkinDay: tierPlan?.checkin?.body.dueDay ?? 7,
    checkinMinutes: F.checkIn.minutes,
    checkinsIn: [],
    plan,
    sessionMinutes: isJamie ? F.plannedMinutes : 55,
    sessionsDone: isJamie ? done : Object.keys(plan).filter((d) => d < F.TODAY && (!LAST_SESSION[id] || d <= LAST_SESSION[id]!)),
    habitsLeft: { [F.TODAY]: 2 },
    onboarding: settingUp ? { finished: false, lastActivity: lastStep.slice(0, 10), nextStep: st.next?.title, left: st.total - st.done, nudgesSent: [] } : undefined,
  };
}

export function coachFacts(setup: CoachSetup, onb: OnboardingState): CoachFacts[] {
  return F.coachClients.map((c) => {
    const o = onb.clients[c.id];
    const st = onboardingStatus(onb.steps, o);
    const lastStep = Object.values(o?.done ?? {}).sort().at(-1) ?? o?.invite?.acceptedAt;
    return {
      id: c.id,
      name: c.name,
      status: c.status,
      checkinDay: planForClient(setup, c.id)?.checkin?.body.dueDay ?? 7,
      checkinsIn: ["2026-11-29"].filter(() => c.id !== "c2"),
      lastSession: c.status === "onboarding" ? undefined : LAST_SESSION[c.id] ?? addDays(F.TODAY, -1),
      // Jamie is set up as far as Rhys's list goes too, to match the client screens
      invite: c.id === "c1" ? { sentAt: "2025-09-01T09:00:00Z", acceptedAt: "2025-09-01T10:00:00Z" } : o?.invite,
      onboarding: c.id === "c1" || !lastStep ? undefined : { finished: st.finished, lastActivity: lastStep.slice(0, 10) },
      phase: PHASES[c.id],
    };
  });
}

/**
 * What's already gone to Jamie this week, newest first, for the client's list.
 * Scheduled reminders as they were sent at the time, plus the announcements Rhys sent.
 */
export function sentSoFar(autos: Automation[], facts: ClientFacts, events: { key: string; title: string; body: string; at: string }[]): (Reminder & { sentAt: string })[] {
  const days = [-2, -1, 0].map((n) => addDays(DEMO_NOW.date, n));
  const scheduled = days.flatMap((d) =>
    remindersForDay(autos, { ...facts, sessionsDone: facts.sessionsDone.filter((x) => x !== d) }, d)
      .filter((r) => d < DEMO_NOW.date || r.at <= DEMO_NOW.time)
      .map((r) => ({ ...r, sentAt: `${d}T${r.at}` })),
  );
  const fromRhys = events.map((e) => ({ id: "from_rhys" as const, clientId: facts.id, date: e.at.slice(0, 10), at: e.at.slice(11, 16), title: e.title, body: e.body, channel: "inbox" as const, key: e.key, sentAt: e.at.slice(0, 16) }));
  return [...scheduled, ...fromRhys].sort((a, b) => b.sentAt.localeCompare(a.sentAt));
}
