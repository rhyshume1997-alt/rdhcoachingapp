"use client";

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { LEVELS, confetti as C, mascot as M, spring, tween, ui } from "@/lib/motion/tokens";
import { celebrationFor, type CelebrationMoment, type CelebrationPlan, type MascotClip } from "@/domain/engagement/celebrations";
import "./celebration.css";

export interface CelebrationSpec {
  level: 4 | 5;
  /** what was hit: decides the confetti size and the mascot clip (`domain/engagement/celebrations.ts`) */
  moment?: CelebrationMoment;
  eyebrow: string; // "PERSONAL RECORD"
  title: string; // "INCLINE PRESS"
  detail?: string; // "80kg × 8 · best was 80kg × 7"
  /** no banner: the screen already presents the achievement itself */
  quiet?: boolean;
  /** false when it isn't inside a tap (e.g. on arriving at a screen): haptics only ever run inside the gesture */
  haptic?: boolean;
  key?: number;
}

/** How long the whole layer lives, in ms: the longest of the confetti, the mascot and the banner. */
function lifeMs(plan: CelebrationPlan, banner: boolean, level: 4 | 5): number {
  const parts = [banner ? LEVELS[level].overlayMs : 0];
  if (plan.pieces > 0) parts.push(C.lifeMs[plan.size]);
  if (plan.flash) parts.push(C.flash.ms);
  if (plan.mascot) parts.push(plan.still ? M.stillMs : (M.frames / M.fps) * 1000 + M.holdMs);
  return Math.max(...parts);
}

/**
 * The celebration layer: confetti cannons from the bottom corners, the RDH mascot, and for some
 * moments a banner. Everything has pointer-events: none, so the client keeps tapping straight
 * through it, and any tap clears it. It plays once and never loops. Reduced motion (the phone's
 * setting or "Less movement") gets one soft flash and a still of the mascot instead.
 */
export function Celebration({ spec, reduced, onDone }: { spec: CelebrationSpec | null; reduced: boolean; onDone: () => void }) {
  const moment = spec?.moment ?? "milestone";
  const plan = useMemo(() => (spec ? celebrationFor(moment, { reduced }) : null), [spec, moment, reduced]);

  useEffect(() => {
    if (!spec || !plan) return;
    const t = setTimeout(onDone, lifeMs(plan, !spec.quiet, spec.level));
    // a tap anywhere clears it; the tap itself still goes through to whatever was under it
    const clear = () => onDone();
    window.addEventListener("pointerdown", clear, { capture: true, passive: true });
    return () => { clearTimeout(t); window.removeEventListener("pointerdown", clear, { capture: true }); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spec, onDone, reduced]);

  return (
    <AnimatePresence>
      {spec && plan && (
        <motion.div
          key={spec.key}
          role="status"
          aria-live="polite"
          data-celebration={plan.moment}
          data-size={plan.size}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1, transition: tween.micro.in }}
          exit={{ opacity: 0, transition: tween.popover.out }}
          style={{ position: "fixed", inset: 0, zIndex: 90, pointerEvents: "none", display: "grid", placeItems: "start center", paddingTop: "18vh" }}
        >
          {plan.flash && (
            <motion.div aria-hidden initial={{ opacity: 0 }} animate={{ opacity: [0, C.flash.peak, 0] }} transition={{ duration: C.flash.ms / 1000, ease: "easeOut" }}
              style={{ position: "fixed", inset: 0, background: "var(--accent)" }} />
          )}
          {plan.pieces > 0 && <Cannons plan={plan} />}
          {plan.mascot && <Mascot clip={plan.mascot} still={plan.still} />}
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

/** Two confetti cannons in the bottom corners (one, bottom right, for small moments): a short arc with gravity, then gone. */
function Cannons({ plan }: { plan: CelebrationPlan }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = window.innerWidth;
    const h = window.innerHeight;
    cv.width = w * dpr;
    cv.height = h * dpr;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    // brand colours only, read from the theme so dark mode gets its own
    const css = getComputedStyle(document.documentElement);
    const colors = ["--accent", "--accent-ink", "--warm", "--sand"].map((v) => css.getPropertyValue(v).trim() || "#6A93D5");
    const sides: (1 | -1)[] = plan.cannons === "both" ? [1, -1] : [-1];
    const per = Math.round(plan.pieces / sides.length);
    const life = C.lifeMs[plan.size] / 1000;
    const reach = C.reach[plan.size];
    const ps = sides.flatMap((side) =>
      Array.from({ length: per }, (_, i) => {
        // side 1 fires from bottom left leaning right; -1 from bottom right leaning left
        const lean = C.lean + (Math.random() - 0.5) * C.spread;
        const vy = -Math.sqrt(2 * C.gravity * h * reach * (0.7 + Math.random() * 0.45));
        return {
          x: side === 1 ? -6 : w + 6,
          y: h + 6,
          vx: side * Math.abs(vy) * Math.tan(lean) * (0.75 + Math.random() * 0.5),
          vy,
          w: 3 + Math.random() * 3,
          h: 8 + Math.random() * 8,
          r: Math.random() * Math.PI,
          vr: (Math.random() - 0.5) * 9,
          c: colors[i % colors.length]!,
          delay: Math.random() * 0.12,
        };
      }),
    );
    let raf = 0;
    const start = performance.now();
    let last = start;
    const tick = (t: number) => {
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      const el = (t - start) / 1000;
      ctx.clearRect(0, 0, w, h);
      const fade = Math.min(1, Math.max(0, (life - el) / (C.fadeMs / 1000)));
      const drag = Math.pow(C.drag, dt);
      for (const p of ps) {
        if (el < p.delay) continue;
        p.vy += C.gravity * dt;
        p.vx *= drag;
        if (p.vy > 0) p.vy *= drag;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.r += p.vr * dt;
        ctx.save();
        ctx.globalAlpha = fade;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.r);
        ctx.fillStyle = p.c;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.r * 1.7)) + 1);
        ctx.restore();
      }
      if (el < life) raf = requestAnimationFrame(tick);
      else ctx.clearRect(0, 0, w, h);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [plan]);
  return <canvas ref={ref} aria-hidden data-cannons={plan.cannons} style={{ position: "fixed", inset: 0, width: "100%", height: "100%" }} />;
}

/**
 * The RDH mascot: a one-row sprite sheet (rendered with Remotion, see remotion/) stepped through with a
 * transform, so it costs one image and no video player. It only starts once the image has loaded.
 */
function Mascot({ clip, still }: { clip: MascotClip; still: boolean }) {
  const img = useRef<HTMLImageElement>(null);
  const [ready, setReady] = useState(false);
  const shift = (frame: number) => `translateX(-${(frame / M.frames) * 100}%)`;
  const onLoad = () => {
    setReady(true);
    const el = img.current;
    if (!el || still || typeof el.animate !== "function") return;
    el.animate([{ transform: shift(0) }, { transform: shift(M.frames - 1) }], {
      duration: (M.frames / M.fps) * 1000,
      easing: `steps(${M.frames}, jump-none)`,
      fill: "forwards",
    });
  };
  return (
    <div aria-hidden className="cele-mascot" data-clip={clip} style={{ opacity: ready ? 1 : 0 }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img ref={img} src={`/celebrate/${clip}.webp`} alt="" width={M.size * M.frames} height={M.size} onLoad={onLoad} decoding="async"
        style={{ transform: still ? shift(M.stillFrame) : shift(0) }} />
    </div>
  );
}
