import type { CoachSetup } from "@/domain/coaching/plans";
import { STARTER_PLANS, STARTER_TIERS } from "@/data/starter-setup";

/** PROTOTYPE ONLY: the starter tiers and plans, plus which demo client is on which tier. */
export const DEFAULT_SETUP: CoachSetup = {
  tiers: STARTER_TIERS,
  plans: STARTER_PLANS,
  clientTier: {
    c1: "tier_2", c2: "tier_1", c3: "tier_5", c4: "tier_6", c5: "tier_2", c6: "tier_1",
    c7: "tier_3", c8: "tier_1", c9: "tier_2", c10: "tier_4", c11: "tier_2", c12: "tier_1",
  },
};

/** What the app already knows about the demo client this week (used for prefilled answers). */
export const DEMO_WEEK = { weight_avg: 82.1, steps_avg: 8740 } as const;
