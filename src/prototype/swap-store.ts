"use client";

import type { SwapRule } from "@/domain/training/swaps";
import { DEFAULT_SWAP_RULES } from "./library";
import { createDemoStore } from "./demo-store";

/** PROTOTYPE ONLY. Rhys's swap picks per exercise. Phase 1: the exercise_swap table. */
const store = createDemoStore<Record<string, SwapRule>>("rdh:demo:swap-rules:v1", DEFAULT_SWAP_RULES);

export const SWAP_RULES_KEY = store.key;
export const resetSwapRules = store.reset;
export const useSwapRules = store.useStore;
