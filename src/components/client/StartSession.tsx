"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { liveQuery } from "dexie";
import { openOfflineDB } from "@/lib/offline/db";
import { findActiveSession } from "@/lib/offline/workout-store";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import "./start-session.css";

/** A normal link for taps, keyboard and assistive tech. Only dragging the grip
 * starts the optional swipe gesture. The workout route owns all session state. */
export function StartSession({ href, label: idleLabel, ownerKey, workoutId, activeId }: {
  href: string; label: string; ownerKey?: string; workoutId: string; activeId?: string;
}) {
  // The phone may have saved sets before the server has received them.
  const [saved, setSaved] = useState<number | null>(null);
  useEffect(() => {
    setSaved(null);
    if (!ownerKey) return;
    const db = openOfflineDB(ownerKey);
    const subscription = liveQuery(async () => {
      const session = await findActiveSession(db);
      if (!session || session.workoutId !== workoutId || (activeId && session.id !== activeId)) return null;
      return session.sets.filter(set => set.completedAt).length;
    }).subscribe({ next: setSaved, error: () => setSaved(null) });
    return () => subscription.unsubscribe();
  }, [ownerKey, workoutId, activeId]);
  const label = saved === null ? idleLabel : saved === 0 ? "Resume session"
    : `Resume · ${saved} ${saved === 1 ? "set" : "sets"} saved`;
  const { emit } = useFeedback();
  const router = useRouter();
  const drag = useRef<{ id: number; x: number; end: number } | null>(null);
  const cancelled = useRef(false);

  function down(e: PointerEvent<HTMLAnchorElement>) {
    if (!e.isPrimary || e.button !== 0) return;
    cancelled.current = false;
    if (!(e.target instanceof Element && e.target.closest(".session-grip"))) return;
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, x: e.clientX, end: Math.max(1, el.clientWidth - 60) };
    el.dataset.dragging = "";
  }

  function move(e: PointerEvent<HTMLAnchorElement>) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = Math.min(d.end, Math.max(0, e.clientX - d.x));
    e.currentTarget.style.setProperty("--drag", dx + "px");
    e.currentTarget.style.setProperty("--fade", String(Math.max(0, 1 - 3 * dx / d.end)));
  }

  function finish(e: PointerEvent<HTMLAnchorElement>) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x;
    cancelled.current = e.type !== "pointerup" || (Math.abs(dx) > 6 && dx < .82 * d.end);
    drag.current = null;
    const el = e.currentTarget;
    delete el.dataset.dragging;
    el.style.removeProperty("--drag");
    el.style.removeProperty("--fade");
    // Touch browsers can suppress click after a drag. Commit on release and
    // consume any compatibility click so navigation and feedback happen once.
    if (e.type === "pointerup" && dx >= .82 * d.end) {
      cancelled.current = true;
      emit("confirm");
      router.push(href);
    }
  }

  return (
    <Link data-tour="start" className="session-start" href={href} draggable={false} aria-label={label}
      onPointerDown={down} onPointerMove={move} onPointerUp={finish}
      onPointerCancel={finish} onLostPointerCapture={finish}
      onClick={e => {
        if (cancelled.current && e.detail) e.preventDefault();
        else emit("confirm");
      }}>
      <span className="session-grip" aria-hidden="true" />
      <span className="session-label">{label}</span>
    </Link>
  );
}
