"use client";

import { useEffect } from "react";

type Group = "daily" | "coach" | "panels";
let hints: Promise<Record<Group, string[]>> | undefined;
const done = new Set<Group>();

// Only warm immutable code and styles. The server still authenticates and reads
// fresh data for every page. Hints are optional if the build format changes.
export function useIdleAssets(group: Group | null) {
  useEffect(() => {
    if (!group || done.has(group) || process.env.NODE_ENV !== "production") return;
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    let cancelled = false;
    const skip = () => cancelled || document.hidden || !navigator.onLine ||
      connection?.saveData || /2g|3g/.test(connection?.effectiveType ?? "");
    if (skip()) return;
    const warm = async () => {
      if (skip()) return;
      try {
        hints ??= fetch("/_next/static/rdh-navigation.json", { cache: "no-store", priority: "low" })
          .then(r => r.json());
        const files = (await hints)[group];
        const loaded = new Set(Array.from(document.querySelectorAll("script[src],link[rel=stylesheet]"),
          node => node.getAttribute("src") ?? node.getAttribute("href")));
        const queue = files.filter(path => /^\/_next\/static\/chunks\/[\w.-]+\.(js|css)$/.test(path) && !loaded.has(path));
        // Limit background work on phones. Never evaluate a module before the route asks for it.
        const worker = async () => {
          while (queue.length && !skip()) {
            const response = await fetch(queue.shift()!, { priority: "low", cache: "force-cache", redirect: "error" });
            if (!response.ok) throw Error();
            await response.arrayBuffer();
          }
        };
        await Promise.all([worker(), worker(), worker()]);
        if (!skip()) done.add(group);
      } catch { hints = undefined; }
    };
    if (window.requestIdleCallback) {
      const task = window.requestIdleCallback(warm);
      return () => { cancelled = true; window.cancelIdleCallback(task); };
    }
    const timer = window.setTimeout(warm, 200);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [group]);
}
