"use client";

import { motion, useMotionValue, useSpring, useTransform, animate, type HTMLMotionProps } from "motion/react";
import { forwardRef, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { moment, pressScale, spring, tween } from "@/lib/motion/tokens";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import type { FeedbackKind } from "@/lib/feedback/feedback";

type PressableProps = Omit<HTMLMotionProps<"button">, "children"> & {
  size?: keyof typeof pressScale;
  /** feedback emitted on press; null for none (the parent emits a richer kind instead) */
  feedback?: FeedbackKind | null;
  children?: ReactNode;
};

/**
 * Every tappable control. Compresses on pointer down within a frame, springs back on release,
 * emits level 1 feedback synchronously inside the gesture (required for iOS haptic tick).
 */
export const Pressable = forwardRef<HTMLButtonElement, PressableProps>(function Pressable(
  { size = "medium", feedback = "selection", onPointerDown, children, ...rest },
  ref,
) {
  const { emit } = useFeedback();
  return (
    <motion.button
      ref={ref}
      data-press="motion"
      whileTap={{ scale: pressScale[size] }}
      transition={tween.micro.in}
      onPointerDown={(e) => {
        if (feedback) emit(feedback);
        onPointerDown?.(e);
      }}
      {...rest}
    >
      {children}
    </motion.button>
  );
});

/** Counts to a value with a settling spring. Tabular figures so width never jitters. */
export function AnimatedNumber({
  value,
  format = (n: number) => Math.round(n).toLocaleString("en-GB"),
  from,
  className,
  delay = 0,
  durationS = 1.1,
}: {
  value: number;
  format?: (n: number) => string;
  from?: number;
  className?: string;
  delay?: number;
  durationS?: number;
}) {
  const { reduced } = useFeedback();
  const mv = useMotionValue(from ?? value);
  const [text, setText] = useState(format(from ?? value));
  useEffect(() => mv.on("change", (v) => setText(format(v))), [mv, format]);
  useEffect(() => {
    if (reduced) {
      mv.set(value);
      return;
    }
    const c = animate(mv, value, { duration: durationS, delay, ease: [0.16, 1, 0.3, 1] });
    return () => c.stop();
  }, [value, reduced, mv, delay, durationS]);
  return (
    <span className={className} data-num>
      {text}
    </span>
  );
}

/** Horizontal progress that springs to its value. `pulseKey` changes trigger a small glow. */
export function ProgressBar({ value, max = 1, tone = "accent", height = 4, label }: { value: number; max?: number; tone?: "accent" | "ink" | "attention"; height?: number; label?: string }) {
  const pct = Math.max(0, Math.min(1, max > 0 ? value / max : 0));
  const sv = useSpring(pct, spring.settle);
  useEffect(() => sv.set(pct), [pct, sv]);
  const scaleX = useTransform(sv, (v) => v);
  const color = tone === "accent" ? "var(--accent)" : tone === "attention" ? "var(--attention)" : "var(--ink)";
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct * 100)}
      style={{ height, background: "var(--line-2)", borderRadius: 1, overflow: "hidden" }}
    >
      <motion.div style={{ height: "100%", background: color, transformOrigin: "0 50%", scaleX }} />
    </div>
  );
}

/** Check mark that draws itself. */
export function DrawnCheck({ done, size = 20, stroke = 2.6, color = "currentColor" }: { done: boolean; size?: number; stroke?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
      <motion.path
        d="M4.5 12.5l5 5L19.5 7"
        stroke={color}
        strokeWidth={stroke}
        strokeLinecap="square"
        initial={false}
        animate={{ pathLength: done ? 1 : 0, opacity: done ? 1 : 0 }}
        transition={{ pathLength: { duration: 0.22, ease: [0.22, 1, 0.36, 1] }, opacity: { duration: 0.05 } }}
      />
    </svg>
  );
}

/** Ring progress (Apple Fitness inspired, flat soft blue, no glow). */
export function Ring({ value, size = 56, stroke = 5, children }: { value: number; size?: number; stroke?: number; children?: ReactNode }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const sv = useSpring(Math.max(0, Math.min(1, value)), spring.settle);
  useEffect(() => sv.set(Math.max(0, Math.min(1, value))), [value, sv]);
  const offset = useTransform(sv, (v) => c * (1 - v));
  return (
    <div style={{ position: "relative", width: size, height: size, flex: "none" }}>
      <svg width={size} height={size} style={{ transform: "rotate(-90deg)" }} aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} stroke="var(--line)" strokeWidth={stroke} fill="none" />
        <motion.circle cx={size / 2} cy={size / 2} r={r} stroke="var(--accent)" strokeWidth={stroke} fill="none" strokeDasharray={c} style={{ strokeDashoffset: offset }} />
      </svg>
      <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center" }}>{children}</div>
    </div>
  );
}

/** Measure once mounted (used to avoid SSR mismatch for time based values). */
export function useMounted() {
  const [m, setM] = useState(false);
  useEffect(() => setM(true), []);
  return m;
}

export function useInterval(fn: () => void, ms: number | null) {
  const saved = useRef(fn);
  saved.current = fn;
  useEffect(() => {
    if (ms == null) return;
    const id = setInterval(() => saved.current(), ms);
    return () => clearInterval(id);
  }, [ms]);
}

/* ---------------- drawn moments (tokens: `moment`) ----------------
 * Each takes `play`: true only when the person's own tap caused it. With play false, or reduced
 * motion / "Less movement", they render their still end state straight away. They sit in the page
 * (never over it), so they can't block a tap, and they play once: nothing here loops or replays.
 */

/** True when a moment should move: the person caused it and motion is on. */
export function usePlays(play: boolean) {
  const { reduced } = useFeedback();
  return play && !reduced;
}

type Side = "left" | "right" | "top";
const CLIP: Record<Side, [string, string]> = {
  left: ["inset(0% 100% 0% 0%)", "inset(0% 0% 0% 0%)"],
  right: ["inset(0% 0% 0% 100%)", "inset(0% 0% 0% 0%)"],
  top: ["inset(0% 0% 100% 0%)", "inset(0% 0% 0% 0%)"],
};

/** Wipes its content in from one side, like ink going down. Still: just shown. */
export function Reveal({ play, from = "left", duration = moment.wipe, delay = 0, className, style, children }: {
  play: boolean; from?: Side; duration?: number; delay?: number; className?: string; style?: CSSProperties; children: ReactNode;
}) {
  const on = usePlays(play);
  const [hide, show] = CLIP[from];
  return (
    <motion.div className={className} style={style} data-moment={on ? "play" : "still"} initial={on ? { clipPath: hide } : false} animate={{ clipPath: show }} transition={{ duration, delay, ease: moment.ease }}>
      {children}
    </motion.div>
  );
}

/** Presses down onto the page: from a touch bigger to its size, once. Still: just shown. */
export function Stamp({ play, delay = 0, duration = moment.stamp.s, className, style, children, label }: { play: boolean; delay?: number; duration?: number; className?: string; style?: CSSProperties; children: ReactNode; label?: string }) {
  const on = usePlays(play);
  return (
    <motion.span className={className} style={style} aria-label={label} role={label ? "img" : undefined} data-moment={on ? "play" : "still"}
      initial={on ? { scale: moment.stamp.from, opacity: 0 } : false} animate={{ scale: 1, opacity: 1 }}
      transition={{ scale: { duration, delay, ease: moment.ease }, opacity: { duration: duration / 2, delay, ease: moment.ease } }}>
      {children}
    </motion.span>
  );
}

/** A hairline that draws itself from one end (or the middle). Size and colour come from the class. */
export function DrawLine({ play, origin = "left", duration = moment.underline, delay = 0, className = "draw-line", style }: {
  play: boolean; origin?: "left" | "right" | "center"; duration?: number; delay?: number; className?: string; style?: CSSProperties;
}) {
  const on = usePlays(play);
  return (
    <motion.span aria-hidden className={className} data-moment={on ? "play" : "still"} style={{ display: "block", transformOrigin: origin === "center" ? "50% 50%" : `${origin} 50%`, ...style }}
      initial={on ? { scaleX: 0 } : false} animate={{ scaleX: 1 }} transition={{ duration, delay, ease: moment.ease }} />
  );
}

/** Two hairlines drawing in from both ends until they meet in the middle. */
export function MeetLine({ play, className }: { play: boolean; className?: string }) {
  return (
    <span className={className ? `meet-line ${className}` : "meet-line"} aria-hidden>
      <DrawLine play={play} origin="left" duration={moment.meet} className="draw-line" />
      <DrawLine play={play} origin="right" duration={moment.meet} className="draw-line" />
    </span>
  );
}

/**
 * A puff of chalk: a few specks drift off the middle of whatever holds it and fade. Only while
 * `play` is true (the tap that logged a PR); it leaves nothing behind, and nothing at all with
 * reduced motion. The holder needs `position: relative`.
 */
export function ChalkPuff({ play, onDone }: { play: boolean; onDone?: () => void }) {
  const on = usePlays(play);
  const done = useRef(onDone);
  useEffect(() => { done.current = onDone; });
  useEffect(() => {
    if (!on) return;
    const t = setTimeout(() => done.current?.(), moment.chalk.s * 1000);
    return () => clearTimeout(t);
  }, [on]);
  if (!on) return null;
  const n = moment.chalk.specks;
  return (
    <span className="chalk" aria-hidden data-moment="play">
      {Array.from({ length: n }, (_, i) => {
        // spread evenly round the tag (no randomness), a little further for every other speck
        const a = (i / n) * Math.PI * 2 + 0.4;
        const r = moment.chalk.drift * (i % 2 ? 1 : 0.7);
        return (
          <motion.i key={i} initial={{ x: 0, y: 0, opacity: 0.9, scale: 1 }} animate={{ x: Math.cos(a) * r, y: Math.sin(a) * r, opacity: 0, scale: 0.6 }}
            transition={{ duration: moment.chalk.s, ease: moment.ease }} />
        );
      })}
    </span>
  );
}
