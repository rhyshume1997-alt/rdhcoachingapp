"use client";

import type { CoachSetup } from "@/domain/coaching/plans";
import { DEFAULT_SETUP } from "./coach-setup";
import { createDemoStore } from "./demo-store";

/**
 * PROTOTYPE ONLY. Rhys's tiers, check-ins and habits. In Phase 1 this is the
 * checkin_template_version / habit_plan_version tables behind the API, with RLS, and the
 * client only ever receives published versions.
 */
const store = createDemoStore<CoachSetup>("rdh:demo:coach-setup:v1", DEFAULT_SETUP);

export const SETUP_KEY = store.key;
export const DEMO_CLIENT_ID = "c1"; // Jamie Reid, the client in the client screens
export const saveSetup = store.save;
export const resetSetup = store.reset;
export const useCoachSetup = store.useStore;
