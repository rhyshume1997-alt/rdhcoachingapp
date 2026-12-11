"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { motion } from "motion/react";
import { Pressable } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { spring } from "@/lib/motion/tokens";
import "./onboarding.css";

export interface TourStep { target: string; title: string; body: string }

/**
 * A guided look round: one thing at a time, a ring round it, a line or two on what it does.
 * The page underneath can't be tapped until the tour's done or skipped, so nothing happens by
 * accident. Esc or "Skip" ends it. It only moves when the client taps Next.
 */
export function Tour({ steps, onDone, onSkip }: { steps: TourStep[]; onDone: () => void; onSkip: () => void }) {
  const { emit, reduced } = useFeedback();
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<{ top: number; left: number; width: number; height: number } | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const step = steps[i]!;

  const measure = useCallback(() => {
    const el = document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`);
    if (!el) { setRect(null); return; }
    const r = el.getBoundingClientRect();
    const pad = 6;
    setRect({ top: r.top - pad, left: Math.max(4, r.left - pad), width: Math.min(window.innerWidth - 8, r.width + pad * 2), height: r.height + pad * 2 });
  }, [step.target]);

  useLayoutEffect(() => {
    const el = document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`);
    el?.scrollIntoView({ block: "center", behavior: reduced ? "auto" : "smooth" });
    measure();
    const t = setTimeout(measure, reduced ? 0 : 380);
    return () => clearTimeout(t);
  }, [step.target, measure, reduced]);

  useEffect(() => {
    const on = () => measure();
    window.addEventListener("resize", on);
    window.addEventListener("scroll", on, true);
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onSkip(); };
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("resize", on); window.removeEventListener("scroll", on, true); window.removeEventListener("keydown", key); };
  }, [measure, onSkip]);

  useEffect(() => { card.current?.focus(); }, [i]);

  if (typeof document === "undefined") return null;
  const below = !rect || rect.top + rect.height / 2 < window.innerHeight / 2;
  const last = i === steps.length - 1;

  return createPortal(
    <div className="tour" role="dialog" aria-modal="true" aria-label="Tour of the app">
      <div className="tour-block" />
      {rect && (
        <motion.div className="tour-ring" aria-hidden initial={false} animate={rect} transition={reduced ? { duration: 0 } : spring.snap} />
      )}
      <motion.div
        ref={card} tabIndex={-1} key={i}
        className={`tour-card ${below ? "below" : "above"}`}
        style={below ? { top: rect ? Math.min(rect.top + rect.height + 12, window.innerHeight - 220) : 120 } : { bottom: rect ? Math.min(window.innerHeight - rect.top + 12, window.innerHeight - 220) : 120 }}
        initial={{ opacity: 0, y: below ? -6 : 6 }} animate={{ opacity: 1, y: 0 }} transition={spring.snap}
      >
        <div className="tour-n num" aria-live="polite">{i + 1} of {steps.length}</div>
        <div className="tour-t">{step.title}</div>
        <p className="tour-b">{step.body}</p>
        <div className="tour-go">
          <button className="tour-skip" onClick={onSkip}>{last ? "" : "Skip tour"}</button>
          {i > 0 && <button className="btn btn-ghost" onClick={() => setI(i - 1)}>Back</button>}
          <Pressable className="btn btn-accent" feedback={null} onClick={() => { if (last) { emit("success"); onDone(); } else { emit("selection"); setI(i + 1); } }}>
            {last ? "Got it" : "Next"}
          </Pressable>
        </div>
      </motion.div>
    </div>,
    document.body,
  );
}

/** What the tour says. Plain words, one thing each. */
export const TODAY_TOUR: TourStep[] = [
  { target: "today", title: "This is today", body: "It only shows what to do today. Open the app and start here." },
  { target: "phase", title: "Your plan", body: "Where you are in Rhys's plan. Tap it any time to see if you're on track." },
  { target: "targets", title: "Your numbers", body: "What to eat today. Hit these and you're doing it right." },
  { target: "habits", title: "Little daily jobs", body: "Rhys picked these for you. Tick them off as you go." },
  { target: "tab-train", title: "Train", body: "Your workout's in here. Do a set, tap Log set. That's it." },
  { target: "tab-food", title: "Food", body: "Rhys's meal plan. Don't fancy something? Tap Swap." },
  { target: "tab-progress", title: "Progress", body: "Your lifts, then and now. This is the good bit." },
  { target: "tab-more", title: "More", body: "The rest: news and files from Rhys, booking, your goals and your account." },
];
