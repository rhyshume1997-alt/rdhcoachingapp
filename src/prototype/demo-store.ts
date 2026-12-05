"use client";

import { useCallback, useSyncExternalStore } from "react";

/**
 * PROTOTYPE ONLY. A tiny localStorage-backed store that stands in for the server, so the
 * coach screens and the client screens can talk to each other in one browser (or two tabs).
 * In Phase 1 each of these is an API backed by Postgres with RLS.
 */
export function createDemoStore<T>(key: string, initial: T) {
  const listeners = new Set<() => void>();
  let cache: { raw: string | null; value: T } | null = null;

  const read = (): T => {
    if (typeof window === "undefined") return initial;
    const raw = localStorage.getItem(key);
    if (cache && cache.raw === raw) return cache.value;
    let value = initial;
    if (raw) {
      try { value = JSON.parse(raw) as T; } catch { value = initial; }
    }
    cache = { raw, value };
    return value;
  };

  const subscribe = (fn: () => void) => {
    listeners.add(fn);
    const onStorage = (e: StorageEvent) => { if (e.key === key) fn(); };
    window.addEventListener("storage", onStorage);
    return () => { listeners.delete(fn); window.removeEventListener("storage", onStorage); };
  };

  const save = (next: T) => {
    localStorage.setItem(key, JSON.stringify(next));
    listeners.forEach((l) => l());
  };

  const reset = () => {
    localStorage.removeItem(key);
    listeners.forEach((l) => l());
  };

  function useStore(): [T, (next: T | ((s: T) => T)) => void, boolean] {
    const value = useSyncExternalStore(subscribe, read, () => initial);
    const hydrated = useSyncExternalStore(subscribe, () => true, () => false);
    const update = useCallback((next: T | ((s: T) => T)) => {
      save(typeof next === "function" ? (next as (s: T) => T)(read()) : next);
    }, []);
    return [value, update, hydrated];
  }

  return { key, read, save, reset, useStore };
}
