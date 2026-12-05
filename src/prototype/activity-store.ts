"use client";

import { createDemoStore } from "./demo-store";
import { TODAY } from "./fixtures";

/**
 * PROTOTYPE ONLY. Confirmations of things Jamie did (booked, logged cardio, set a goal), so they
 * show in the bell list as well as the toast. Phase 1: rows in `notification` with kind 'confirmation'.
 */
export interface Activity { id: string; at: string; title: string; body: string }
const store = createDemoStore<Activity[]>("rdh:demo:activity:v1", []);
export const useActivity = store.useStore;
export const ACTIVITY_KEY = store.key;
export function logActivity(title: string, body: string) {
  const now = new Date();
  // the demo lives on Saturday 5 December, at the real time of day
  const at = `${TODAY}T${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  store.save([{ id: `act_${now.getTime()}`, at, title, body }, ...store.read()].slice(0, 30));
}
