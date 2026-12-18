"use client";

import { useEffect, useRef, useState } from "react";
import { openOfflineDB } from "@/lib/offline/db";
import { backoffMs, flushOutbox, MAX_ATTEMPTS } from "@/lib/offline/sync";
import { liveTransport } from "@/lib/offline/live-transport";

/**
 * Sends whatever's waiting on the phone: on open, when the signal comes back, when the app comes
 * to the front, and every few seconds while anything's waiting (backing off on failures).
 * Shows a quiet line only when something hasn't gone yet.
 */
export function LiveSync({ ownerKey }: { ownerKey: string }) {
  const [state, setState] = useState<{ waiting: number; parked: number; offline: boolean }>({ waiting: 0, parked: 0, offline: false });
  const busy = useRef(false);
  const fails = useRef(0);
  const nextAt = useRef(0);

  useEffect(() => {
    const db = openOfflineDB(ownerKey);
    const transport = liveTransport(db);
    let alive = true;
    // Polling an unchanged queue shouldn't trigger a React update.
    const report = (waiting: number, parked: number) => {
      if (!alive) return;
      const offline = !navigator.onLine;
      setState(prev => prev.waiting === waiting && prev.parked === parked && prev.offline === offline
        ? prev : { waiting, parked, offline });
    };
    const tick = async (force = false) => {
      if (busy.current || !alive) return;
      if (!force && Date.now() < nextAt.current) return;
      busy.current = true;
      try {
        const all = await db.outbox.toArray();
        const parked = all.filter((o) => o.attempts >= MAX_ATTEMPTS && o.lastError?.startsWith("parked:")).length;
        const waiting = all.length - parked;
        if (waiting > 0 && navigator.onLine) {
          const r = await flushOutbox(db, transport);
          if (r.stoppedOnError) { fails.current++; nextAt.current = Date.now() + backoffMs(fails.current); }
          else { fails.current = 0; nextAt.current = 0; }
          const after = await db.outbox.toArray();
          const p2 = after.filter((o) => o.attempts >= MAX_ATTEMPTS && o.lastError?.startsWith("parked:")).length;
          if (r.stoppedOnError === "signed out") window.location.href = "/signin";
          report(after.length - p2, p2);
        } else report(waiting, parked);
      } catch {
        // a blocked or cleared local database: try again at the next tick, never an unhandled rejection
        fails.current++;
        nextAt.current = Date.now() + backoffMs(fails.current);
      } finally {
        busy.current = false;
      }
    };
    void tick(true);
    const iv = setInterval(() => void tick(), 3000);
    const now = () => void tick(true);
    const vis = () => { if (document.visibilityState === "visible") now(); };
    window.addEventListener("online", now);
    window.addEventListener("offline", now);
    document.addEventListener("visibilitychange", vis);
    return () => {
      alive = false;
      clearInterval(iv);
      window.removeEventListener("online", now);
      window.removeEventListener("offline", now);
      document.removeEventListener("visibilitychange", vis);
    };
  }, [ownerKey]);

  if (!state.waiting && !state.parked) return null;
  return (
    <div className="live-sync" role="status">
      {state.parked > 0
        ? `${state.parked} change${state.parked === 1 ? "" : "s"} couldn't be saved. Tell Rhys.`
        : state.offline
          ? `No signal. ${state.waiting} change${state.waiting === 1 ? "" : "s"} saved on this phone, sending when you're back online.`
          : `Saving ${state.waiting} change${state.waiting === 1 ? "" : "s"}…`}
    </div>
  );
}
