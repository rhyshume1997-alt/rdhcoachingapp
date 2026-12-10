"use client";

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef } from "react";
import { LEVELS, spring, ui } from "@/lib/motion/tokens";

export interface CelebrationSpec {
  level: 4 | 5;
  eyebrow: string; // "PERSONAL RECORD"
  title: string; // "INCLINE PRESS"
  detail?: string; // "80kg × 8 · best was 80kg × 7"
  /** confetti only: the screen already presents the achievement itself */
  quiet?: boolean;
  /** false when it isn't inside a tap (e.g. on arriving at a screen): haptics only ever run inside the gesture */
  haptic?: boolean;
  key?: number;
}

/**
 * Level 4 and 5 celebration layer. Sits above the UI with pointer-events: none on everything
 * except a tap-to-dismiss scrim, so the client can keep logging straight through it.
 * Confetti is soft blue, apricot and sand rectangles (the hairline motif), falling once, never looping.
 */
export function Celebration({ spec, reduced, onDone }: { spec: CelebrationSpec | null; reduced: boolean; onDone: () => void }) {
  useEffect(() => {
    if (!spec) return;
    const t = setTimeout(onDone, LEVELS[spec.level].overlayMs + (reduced ? 0 : 400));
    return () => clearTimeout(t);
  }, [spec, onDone, reduced]);

  return (
    <AnimatePresence>
      {spec && (
        <motion.div
          key={spec.key}
          role="status"
          aria-live="polite"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.2 } }}
          style={{ position: "fixed", inset: 0, zIndex: 90, pointerEvents: "none", display: "grid", placeItems: "start center", paddingTop: "18vh" }}
        >
          {!reduced && <Confetti count={LEVELS[spec.level].confetti} />}
          {!spec.quiet && <motion.div
            initial={reduced ? { opacity: 0 } : { y: -24, scale: ui.enterScale, opacity: 0 }}
            animate={{ y: 0, scale: 1, opacity: 1 }}
            exit={{ y: -12, opacity: 0 }}
            transition={spring.reward}
            style={{
              background: "var(--accent)",
              color: "var(--on-accent)",
              padding: "14px 20px 16px",
              borderRadius: "var(--r-sm)",
              minWidth: 260,
              maxWidth: 340,
              boxShadow: "var(--shadow)",
              textAlign: "left",
            }}
          >
            <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: ".18em" }}>{spec.eyebrow}</div>
            <div className="d-l" style={{ marginTop: 4 }}>{spec.title}</div>
            {spec.detail && <div style={{ fontSize: 14, fontWeight: 600, marginTop: 6 }}>{spec.detail}</div>}
          </motion.div>}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function Confetti({ count }: { count: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv || count === 0) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = window.innerWidth;
    const h = window.innerHeight;
    cv.width = w * dpr;
    cv.height = h * dpr;
    const ctx = cv.getContext("2d")!;
    ctx.scale(dpr, dpr);
    const css = getComputedStyle(document.documentElement);
    const colors = ["--accent", "--accent-ink", "--warm", "--sand"].map((v) => css.getPropertyValue(v).trim() || "#8FB1E6");
    const origin = { x: w / 2, y: h * 0.24 };
    const ps = Array.from({ length: count }, (_, i) => {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.3;
      const v = 7 + Math.random() * 8;
      return {
        x: origin.x,
        y: origin.y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        w: 3 + Math.random() * 3,
        h: 9 + Math.random() * 9,
        r: Math.random() * Math.PI,
        vr: (Math.random() - 0.5) * 0.35,
        c: colors[i % colors.length]!,
      };
    });
    let raf = 0;
    const start = performance.now();
    const tick = (t: number) => {
      const el = t - start;
      ctx.clearRect(0, 0, w, h);
      const fade = Math.max(0, 1 - Math.max(0, el - 900) / 700);
      for (const p of ps) {
        p.vy += 0.32;
        p.vx *= 0.985;
        p.x += p.vx;
        p.y += p.vy;
        p.r += p.vr;
        ctx.save();
        ctx.globalAlpha = fade;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.r);
        ctx.fillStyle = p.c;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.r * 1.7)) + 1);
        ctx.restore();
      }
      if (el < 1600) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [count]);
  return <canvas ref={ref} aria-hidden style={{ position: "fixed", inset: 0, width: "100%", height: "100%" }} />;
}
