"use client";

import { useEffect, useRef } from "react";
import { seeMyMoveAction } from "@/server/actions/ladder";

/**
 * The client's one line on Today after moving up a tier: "You've moved up to The Standard." Shown
 * once, then marked seen. No confetti, no points: their new check-in and habits are already theirs.
 */
export function MovedUpNote({ id, text }: { id: string; text: string }) {
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    seeMyMoveAction(id).catch(() => {});
  }, [id]);
  return <p className="lv-moved-up" role="status" style={{ margin: 0, fontSize: 15, fontWeight: 700, color: "var(--ink)" }}>{text}</p>;
}
