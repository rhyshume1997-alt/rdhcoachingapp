"use client";

import { DEFAULT_STEPS, type ClientOnboarding, type OnboardingStep } from "@/domain/coaching/onboarding";
import { coachClients } from "./fixtures";
import { createDemoStore } from "./demo-store";

/**
 * PROTOTYPE ONLY. Rhys's onboarding steps, each client's welcome video, note and invite, and how
 * far they've got. Phase 1: onboarding_step, client_onboarding, client_onboarding_done and
 * client_invite tables with RLS (db/schema.sql). Invite codes here are demo values, not secrets.
 *
 * The client screens are Jamie's, so Jamie is the one mid-onboarding in the demo. Everyone else
 * is set up already, except Aileen (invited, not joined) and Lewis (part way).
 */
export interface OnboardingState {
  steps: OnboardingStep[];
  clients: Record<string, ClientOnboarding & { email?: string; profile?: { name: string; units: "kg" | "lb" } }>;
}

const long = { done: {}, finishedAt: "2026-01-01T09:00:00Z", invite: { code: "old", sentAt: "2025-12-20T09:00:00Z", expiresAt: "2025-12-27T09:00:00Z", acceptedAt: "2025-12-20T10:00:00Z" } };

export const DEMO_INVITE = "k7m2q9w4xh3p";
/**
 * The demo invite is always fresh: made a day ago, running out in six (never more than the 7-day
 * limit). Counted from the start of today (UTC), so the server and the phone agree on it.
 */
const DAY = 86_400_000;
const today0 = Math.floor(Date.now() / DAY) * DAY;
const DEMO_INVITE_SENT = new Date(today0 - DAY + 18 * 3_600_000).toISOString();
const DEMO_INVITE_ENDS = new Date(today0 + 6 * DAY + 18 * 3_600_000).toISOString();

export const INITIAL_ONBOARDING: OnboardingState = {
  steps: DEFAULT_STEPS,
  clients: {
    ...Object.fromEntries(coachClients.map((c) => [c.id, long])),
    c1: {
      email: "jamie@example.com",
      note: "Jamie, welcome in. Watch the video first, then have a look round. Nothing here can break, so tap about. Any questions, just message me.",
      invite: { code: DEMO_INVITE, sentAt: DEMO_INVITE_SENT, expiresAt: DEMO_INVITE_ENDS },
      done: {},
    },
    c8: { email: "aileen@example.com", invite: { code: "p3x8w2n6m4ka", sentAt: "2026-12-03T12:00:00Z", expiresAt: "2026-12-10T12:00:00Z" }, done: {} },
    c10: {
      email: "lewis@example.com",
      invite: { code: "used", sentAt: "2026-11-20T12:00:00Z", expiresAt: "2026-11-27T12:00:00Z", acceptedAt: "2026-11-20T19:00:00Z" },
      done: { s_welcome: "2026-11-20T19:02:00Z", s_profile: "2026-11-20T19:05:00Z", s_install: "2026-11-20T19:06:00Z", s_tour: "2026-11-21T07:30:00Z" },
    },
  },
};

const store = createDemoStore<OnboardingState>("rdh:demo:onboarding:v1", INITIAL_ONBOARDING);
export const useOnboarding = store.useStore;
export const resetOnboarding = store.reset;
export const readOnboarding = store.read;
