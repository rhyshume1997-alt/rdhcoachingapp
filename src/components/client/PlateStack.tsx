"use client";

import { motion } from "motion/react";
import { useState } from "react";
import { usePlays } from "@/components/motion/primitives";
import { moment } from "@/lib/motion/tokens";
import type { PlateStack as Stack } from "@/domain/engagement/hooks";

const kg = (n: number) => `${Number(n.toFixed(2))}`;
/** plate heights by weight, px: a 20 is the full height, a 1.25 a small disc */
const H: Record<string, number> = { "20": 56, "15": 50, "10": 42, "5": 32, "2.5": 26, "1.25": 20 };

/**
 * Plate maths: what goes on one side of the bar, heaviest next to the collar. When the calculator
 * opens (a tap), the plates slide onto the sleeve one after another, about 200ms for the lot. If the
 * numbers change after that, the new plates are just there. Still with reduced motion.
 */
export function PlateStackView({ stack, loadKg, reps, play }: { stack: Stack; loadKg: number; reps: number; play: boolean }) {
  const key = stack.plates.join("+");
  // only the stack the calculator opened with slides on; later changes don't replay it
  const [opened] = useState(key);
  const on = usePlays(play && key === opened);
  const n = stack.plates.length;
  const each = moment.plates / 2;
  const gap = n > 1 ? moment.plates / 2 / (n - 1) : 0;
  return (
    <section className="pm" aria-label={`Plate maths for ${kg(loadKg)}kg`}>
      <div className="pm-h">
        <span className="label">Plates each side</span>
        <span className="pm-sum num">{stack.plates.map(kg).join(" + ")}kg{stack.barKg ? ` on a ${stack.barKg}kg bar` : ""}</span>
      </div>
      <div className="pm-bar" aria-hidden="true">
        <span className="pm-collar" />
        <span className="pm-sleeve" />
        <span className="pm-plates">
          {stack.plates.map((p, i) => (
            <motion.span key={`${i}-${p}`} className="pm-plate" data-kg={kg(p)} style={{ height: H[kg(p)] ?? 20 }}
              initial={on ? { x: moment.plateFrom, opacity: 0 } : false} animate={{ x: 0, opacity: 1 }}
              transition={{ duration: each, delay: i * gap, ease: moment.ease }} />
          ))}
        </span>
      </div>
      <p className="t-xs dim" style={{ margin: "8px 0 0" }}>For {kg(loadKg)}kg × {reps}. Heaviest plate on first, nearest the collar.</p>
    </section>
  );
}
