"use client";

import { motion } from "motion/react";
import { useId, useState, type ComponentProps } from "react";
import { usePlays } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { moment } from "@/lib/motion/tokens";
import { estimateOneRepMax } from "@/domain/training/records";
import type { LiftPoint } from "@/domain/engagement/progress";
import type { LiftMap } from "@/domain/engagement/goals";

const t = (iso: string) => Date.parse(`${iso}T12:00:00Z`);
const atReps = (e1rm: number, reps: number) => (reps <= 1 ? e1rm : e1rm / (1 + reps / 30));
const fmtMonth = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" });

/**
 * A lift's real sets over time, each shown as the weight it's worth at the goal's reps, with the
 * target as a dashed line and the route from today as a dotted one. Only logged sets are drawn
 * solid; the projection is labelled as one. `draw`: the line draws itself in once (the tap that
 * opened the chart); otherwise, and with reduced motion, it's just there.
 */
export function GoalChart({ points, targetKg, reps, map, today, label, draw = false }: { points: LiftPoint[]; targetKg: number; reps: number; map: LiftMap; today: string; label: string; draw?: boolean }) {
  const on = usePlays(draw);
  const W = 320, H = 150, L = 34, R = 10, T = 14, B = 22;
  const pts = [...points].filter((p) => p.date <= today && p.reps <= 12).sort((a, b) => a.date.localeCompare(b.date));
  if (pts.length < 2) return null;
  const ys = pts.map((p) => atReps(estimateOneRepMax(p.loadKg, p.reps), reps));
  const end = map.hit ? today : map.realisticBy;
  const x0 = t(pts[0]!.date), x1 = Math.max(t(end), t(today));
  const lo = Math.floor(Math.min(...ys) / 10) * 10, hi = Math.ceil(Math.max(targetKg, ...ys) / 10) * 10 + 5;
  const X = (iso: string) => L + ((t(iso) - x0) / (x1 - x0 || 1)) * (W - L - R);
  const Y = (kg: number) => T + (1 - (kg - lo) / (hi - lo || 1)) * (H - T - B);
  const line = pts.map((p, i) => `${i ? "L" : "M"}${X(p.date).toFixed(1)},${Y(ys[i]!).toFixed(1)}`).join(" ");
  const last = pts.at(-1)!, lastY = ys.at(-1)!;
  const proj = map.hit ? "" : `M${X(last.date).toFixed(1)},${Y(lastY).toFixed(1)} ` + map.milestones.map((m) => `L${X(m.date).toFixed(1)},${Y(m.loadKg).toFixed(1)}`).join(" ");
  const step = hi - lo > 60 ? 20 : 10;
  const ticks = Array.from({ length: Math.floor((hi - lo) / step) + 1 }, (_, i) => lo + i * step);
  return (
    <svg className="gl-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label}: from ${Math.round(ys[0]!)}kg for ${reps} in ${fmtMonth(pts[0]!.date)} to ${Math.round(lastY)}kg now. Target ${targetKg}kg.${map.hit ? " Hit." : ` On this route, ${fmtMonth(map.realisticBy)}.`}`}>
      {ticks.map((k) => (
        <g key={k}>
          <line className="ax" x1={L} x2={W - R} y1={Y(k)} y2={Y(k)} />
          <text x={L - 6} y={Y(k) + 4} textAnchor="end">{k}</text>
        </g>
      ))}
      <line className="tg" x1={L} x2={W - R} y1={Y(targetKg)} y2={Y(targetKg)} />
      <text className="tl" x={W - R} y={Y(targetKg) - 5} textAnchor="end">{targetKg}kg × {reps}</text>
      <motion.path className="ln" d={line} data-moment={on ? "play" : "still"} initial={on ? { pathLength: 0 } : false} animate={{ pathLength: 1 }} transition={{ duration: moment.chart, ease: moment.ease }} />
      {proj && <path className="pj" d={proj} />}
      {pts.map((p, i) => i < pts.length - 1 && <circle key={p.date} className="pt" cx={X(p.date)} cy={Y(ys[i]!)} r={3} />)}
      <circle className="now" cx={X(last.date)} cy={Y(lastY)} r={5} />
      <text x={L} y={H - 4}>{fmtMonth(pts[0]!.date)}</text>
      <text x={X(last.date)} y={H - 4} textAnchor="middle">Now</text>
      {!map.hit && X(map.realisticBy) - X(last.date) > 46 && <text x={W - R} y={H - 4} textAnchor="end">{fmtMonth(map.realisticBy)}</text>}
    </svg>
  );
}

/**
 * A lift's chart behind a tap: "See the chart" opens it and the line draws in once, because of that
 * tap. Never on page load. Closing and opening again draws it again (that's another tap).
 */
export function GoalChartToggle(props: Omit<ComponentProps<typeof GoalChart>, "draw">) {
  const { emit } = useFeedback();
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="gl-chart-wrap">
      <button type="button" className="gl-chart-btn" aria-expanded={open} aria-controls={id} onClick={() => { emit("selection"); setOpen((o) => !o); }}>
        {open ? "Hide the chart" : "See the chart"}
      </button>
      <div id={id}>{open && <GoalChart {...props} draw />}</div>
    </div>
  );
}
