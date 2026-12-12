import type { CoachSetup, DailyQuestions } from "@/domain/coaching/plans";
import { STARTER_PLANS, STARTER_TIERS } from "@/data/starter-setup";

/**
 * PROTOTYPE ONLY: placeholder daily questions for the demo's Standard tier (Jamie's), so the demo
 * Today shows the card. Rhys writes the real ones in Setup; the live app starts with none.
 */
const DEMO_DAILY: DailyQuestions = {
  questions: [
    { id: "dq_sleep", kind: "scale", label: "How did you sleep?", required: false, low: "Awful", high: "Brilliant" },
    { id: "dq_energy", kind: "scale", label: "Energy today", required: false, low: "Flat", high: "Flying" },
    { id: "dq_mood", kind: "choice", label: "Mood", required: false, options: ["Happy", "Decent", "Low"] },
    { id: "dq_way", kind: "choice", label: "Did anything get in the way?", required: false, options: ["All good", "Eating", "Training", "Sleep", "Stress or mood", "Time & life"] },
    { id: "dq_well", kind: "text", label: "One thing you did well today", required: false, placeholder: "Small counts" },
  ],
};

/** PROTOTYPE ONLY: the starter tiers and plans, plus which demo client is on which tier. */
export const DEFAULT_SETUP: CoachSetup = {
  tiers: STARTER_TIERS,
  plans: {
    ...STARTER_PLANS,
    tier_2: { ...STARTER_PLANS.tier_2!, daily: { published: { version: 1, publishedAt: "2026-11-02T09:00:00Z", body: DEMO_DAILY }, draft: null } },
  },
  clientTier: {
    c1: "tier_2", c2: "tier_1", c3: "tier_5", c4: "tier_6", c5: "tier_2", c6: "tier_1",
    c7: "tier_3", c8: "tier_1", c9: "tier_2", c10: "tier_4", c11: "tier_2", c12: "tier_1",
  },
};

/** What the app already knows about the demo client this week (used for prefilled answers). */
export const DEMO_WEEK = { weight_avg: 82.1, steps_avg: 8740 } as const;
