"use client";

import { motion } from "motion/react";
import { spring } from "@/lib/motion/tokens";
import type { Highlight, HighlightKind } from "@/domain/engagement/highlights";

export const KIND_LABEL: Record<HighlightKind, string> = {
  goal_hit: "Target hit", goal_step: "Goal step", milestone: "Milestone", beat_last: "Beat last time", projection: "On course",
  since_start: "Since you started", held: "Held it", near_best: "Close to your best", all_sets: "All in", short_day: "Short on time",
  week: "This week", turned_up: "Showed up",
};

/** "What today showed": the true lines from `sessionHighlights`, shared by the demo and live finish screens. */
export function HighlightList({ items, at = () => 0 }: { items: Highlight[]; at?: (s: number) => number }) {
  return (
    <section className="cp-hl" aria-label="What today showed">
      <motion.div className="label" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: at(0) }}>What today showed</motion.div>
      <ul>
        {items.map((h, i) => (
          <motion.li key={`${h.kind}-${h.exerciseId ?? i}`} data-kind={h.kind} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ ...spring.snap, delay: at(0.1 + i * 0.12) }}>
            <span className="k">{KIND_LABEL[h.kind]}</span>
            <div className="t">{h.title}</div>
            <div className="s">{h.detail}</div>
          </motion.li>
        ))}
      </ul>
    </section>
  );
}
