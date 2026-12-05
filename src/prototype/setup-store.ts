"use client";

import { useCallback, useSyncExternalStore } from "react";
import type { CoachSetup } from "@/domain/coaching/plans";
import { DEFAULT_SETUP } from "./coach-setup";

/**
 * PROTOTYPE ONLY. Stands in for the server so the coach builder and the client screens can
 * talk to each other in one browser. In Phase 1 this is the checkin_template / habit_plan
 * tables behind the API, with RLS, and the client only ever receives published versions.
 */

export const SETUP_KEY = "rdh:demo:coach-setup:v1";
export const DEMO_CLIENT_ID = "c1"; // Jamie Reid, the client in the client screens

const listeners = new Set<() => void>();
let cache: { raw: string | null; value: CoachSetup } | null = null;

function read(): CoachSetup {
  if (typeof window === "undefined") return DEFAULT_SETUP;
  const raw = localStorage.getItem(SETUP_KEY);
  if (cache && cache.raw === raw) return cache.value;
  let value = DEFAULT_SETUP;
  if (raw) {
    try { value = JSON.parse(raw) as CoachSetup; } catch { value = DEFAULT_SETUP; }
  }
  cache = { raw, value };
  return value;
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  const onStorage = (e: StorageEvent) => { if (e.key === SETUP_KEY) fn(); };
  window.addEventListener("storage", onStorage); // another tab (e.g. coach in one, client in another)
  return () => { listeners.delete(fn); window.removeEventListener("storage", onStorage); };
}

export function saveSetup(next: CoachSetup) {
  localStorage.setItem(SETUP_KEY, JSON.stringify(next));
  listeners.forEach((l) => l());
}

export function resetSetup() {
  localStorage.removeItem(SETUP_KEY);
  listeners.forEach((l) => l());
}

export function useCoachSetup(): [CoachSetup, (next: CoachSetup | ((s: CoachSetup) => CoachSetup)) => void, boolean] {
  const setup = useSyncExternalStore(subscribe, read, () => DEFAULT_SETUP);
  const hydrated = useSyncExternalStore(subscribe, () => true, () => false);
  const update = useCallback((next: CoachSetup | ((s: CoachSetup) => CoachSetup)) => {
    saveSetup(typeof next === "function" ? next(read()) : next);
  }, []);
  return [setup, update, hydrated];
}
