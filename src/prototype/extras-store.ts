"use client";

import { createDemoStore } from "./demo-store";
import type { CardioEntry } from "@/domain/engagement/cardio";
import type { ClientGoal } from "@/domain/engagement/goals";

/**
 * PROTOTYPE ONLY. Extra cardio and client goals, kept in localStorage.
 * Phase 1: `cardio_entry`, `cardio_target` and `client_goal` tables (db/schema.sql), behind RLS.
 */
export interface ExtrasState {
  cardio: CardioEntry[];
  /** minutes a week Rhys plans per client; 0 or missing means none planned */
  cardioTarget: Record<string, number>;
  goals: ClientGoal[];
}

export const INITIAL_EXTRAS: ExtrasState = {
  cardio: [
    { id: "cd1", clientId: "c1", date: "2026-11-30", kind: "walk", minutes: 40, distanceKm: 3.4, effort: "easy" },
    { id: "cd2", clientId: "c1", date: "2026-12-03", kind: "bike", minutes: 25, effort: "steady" },
    { id: "cd3", clientId: "c2", date: "2026-12-01", kind: "run", minutes: 30, distanceKm: 5, effort: "steady" },
    { id: "cd4", clientId: "c5", date: "2026-11-30", kind: "class", minutes: 60, effort: "hard", note: "Spin" },
    { id: "cd5", clientId: "c5", date: "2026-12-02", kind: "class", minutes: 60, effort: "hard", note: "Spin" },
    { id: "cd6", clientId: "c5", date: "2026-12-04", kind: "run", minutes: 75, distanceKm: 12, effort: "hard" },
  ],
  cardioTarget: { c1: 120, c2: 150, c5: 120, c9: 150 },
  goals: [
    { id: "cg1", clientId: "c1", kind: "event", title: "Feel good on holiday", why: "Two weeks away with my mates", by: "2027-06-12", status: "agreed", rhysNote: "Good one. The roadmap gets you there.", createdAt: "2026-10-20" },
    { id: "cg2", clientId: "c5", kind: "consistency", title: "Every planned session in January", perWeek: 4, status: "proposed", createdAt: "2026-12-04" },
  ],
};

const store = createDemoStore<ExtrasState>("rdh:demo:extras:v1", INITIAL_EXTRAS);
export const useExtras = store.useStore;
export const resetExtras = store.reset;
