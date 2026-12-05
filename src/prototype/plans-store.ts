"use client";

import type { Roadmap } from "@/domain/coaching/roadmap";
import type { Food, MealItem, MealPlanBody } from "@/domain/nutrition/meal-plans";
import { createDemoStore } from "./demo-store";
import { MEAL_PLANS, ROADMAPS } from "./plans";

/**
 * PROTOTYPE ONLY. Roadmaps (live as soon as Rhys edits them), meal plans (draft, then publish),
 * foods Rhys added from labels, and the swaps a client has made. Phase 1: roadmap_phase /
 * roadmap_aim, meal_plan_version / meal / meal_item, food and meal_swap tables with RLS.
 */
const roadmaps = createDemoStore<Record<string, Roadmap>>("rdh:demo:roadmaps:v1", ROADMAPS);
export const useRoadmaps = roadmaps.useStore;
export const resetRoadmaps = roadmaps.reset;

export interface PlanSlot { published: { version: number; publishedAt: string; body: MealPlanBody } | null; draft: MealPlanBody | null }
export interface MealState {
  plans: Record<string, PlanSlot>;
  labelFoods: Food[];
  /** per client, keyed by swapKey(dayType, mealId, index) */
  swaps: Record<string, Record<string, MealItem>>;
}

const INITIAL: MealState = {
  plans: Object.fromEntries(Object.entries(MEAL_PLANS).map(([id, body]) => [id, { published: { version: 3, publishedAt: "2026-11-16T09:00:00Z", body }, draft: null }])),
  labelFoods: [],
  swaps: {},
};
const meals = createDemoStore<MealState>("rdh:demo:meal-plans:v1", INITIAL);
export const useMeals = meals.useStore;
export const resetMeals = meals.reset;
