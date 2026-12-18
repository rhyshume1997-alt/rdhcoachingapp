"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { CLIENT_WALK } from "@/domain/coaching/walkthrough";
import { createPortal } from "react-dom";
import { motion } from "motion/react";
import { Pressable } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { spring } from "@/lib/motion/tokens";
import "./onboarding.css";

export interface TourStep { target: string; title: string; body: string }

type Rect = { top: number; left: number; width: number; height: number };

/** The element for a step that's actually on screen: the same name can be on a hidden copy (Rhys's rail on a phone, say). */
export function tourTarget(name: string): HTMLElement | null {
  for (const el of document.querySelectorAll<HTMLElement>(`[data-tour="${name}"]`)) {
    if (!el.getClientRects().length || getComputedStyle(el).visibility === "hidden") continue;
    // Keep the spotlight small enough to leave room for instructions on a phone.
    const inner: Record<string, string> = {
      journey: ".jy-head", today: ".hero-title", habits: ".habit", daily: ".dq-head", "check-in": "a",
    };
    const selector = inner[name];
    return (selector && el.querySelector<HTMLElement>(selector)) || el;
  }
  return null;
}

/**
 * A guided look round: one thing at a time, a ring round it, a line or two on what it does.
 * Steps whose element isn't on screen are left out, so it fits a phone (bottom tabs) and a laptop
 * (side nav) alike. The page underneath can't be tapped while it's open, so nothing happens by
 * accident; once it's closed it's gone. It only moves when the person taps or presses a key:
 * Next and Back (or the arrow keys), Skip (or Esc), and Done on the last step.
 */
export function Tour({ steps, onDone, onSkip, label = "Tour of the app" }: { steps: TourStep[]; onDone: () => void; onSkip: () => void; label?: string }) {
  const { emit, reduced } = useFeedback();
  // the steps whose element is on screen, worked out once the page has laid out (and again on resize)
  const [shown, setShown] = useState<TourStep[] | null>(null);
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const [view, setView] = useState({ w: 0, h: 0, cardHeight: 240 });
  const card = useRef<HTMLDivElement>(null);

  const now = useRef<{ shown: TourStep[] | null; i: number }>({ shown: null, i: 0 });
  now.current = { shown, i };
  const pick = useCallback(() => {
    const next = steps.filter((s) => tourTarget(s.target));
    const { shown: prev, i: at0 } = now.current;
    const same = prev && prev.length === next.length && prev.every((s, k) => s.target === next[k]!.target);
    if (same) return;
    // keep the person on the same step when the list changes under them (a phone turned sideways)
    if (prev) {
      const at = next.findIndex((s) => s.target === prev[at0]?.target);
      setI(at >= 0 ? at : Math.min(at0, Math.max(0, next.length - 1)));
    }
    setShown(next);
  }, [steps]);

  useLayoutEffect(() => { pick(); }, [pick]);

  const step = shown?.[i];

  const measure = useCallback(() => {
    setView({ w: window.innerWidth, h: window.innerHeight, cardHeight: card.current?.offsetHeight ?? 240 });
    const el = step ? tourTarget(step.target) : null;
    if (!el) { setRect(null); return; }
    const r = el.getBoundingClientRect();
    const pad = 6;
    setRect({ top: r.top - pad, left: Math.max(4, r.left - pad), width: Math.min(window.innerWidth - 8, r.width + pad * 2), height: r.height + pad * 2 });
  }, [step]);

  useLayoutEffect(() => {
    if (!step) return;
    const el = tourTarget(step.target);
    if (!el) { pick(); return; }
    const position = () => {
      const r = el.getBoundingClientRect();
      const tab = !!el.closest("nav");
      const h = window.innerHeight;
      const space = (card.current?.offsetHeight ?? 240) + 36;
      const inset = h <= 480 ? 20 : 56;
      if (!tab && (r.top < inset || r.bottom > h - 94 || Math.max(r.top, h - r.bottom) < space)) {
        // Move the page and cutout together. A spring chasing a scrolling target
        // leaves a moving hole over unrelated buttons, especially on slow phones.
        window.scrollBy({ top: r.top - Math.max(inset, (h - space - r.height) / 2), behavior: "instant" });
      }
      measure();
    };
    position();
    const resize = () => { pick(); if (el.isConnected) position(); };
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    if (card.current) observer.observe(card.current);
    const app = el.closest(".app");
    if (app) observer.observe(app);
    window.addEventListener("resize", resize);
    window.addEventListener("scroll", measure, true);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", resize);
      window.removeEventListener("scroll", measure, true);
    };
  }, [step, measure, pick]);

  useLayoutEffect(() => {
    const y = window.scrollY;
    const focus = document.activeElement;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
      window.scrollTo({ top: y, behavior: "instant" });
      if (focus instanceof HTMLElement && focus.isConnected) focus.focus({ preventScroll: true });
    };
  }, []);

  // nothing to show on this screen: close quietly, as if skipped
  useEffect(() => { if (shown && shown.length === 0) onSkip(); }, [shown, onSkip]);

  // focus goes to the card on every step, so a screen reader reads it and the keys work straight away
  useEffect(() => { card.current?.focus({ preventScroll: true }); }, [i, shown]);

  const total = shown?.length ?? 0;
  const last = i === total - 1;
  const next = () => { if (last) { emit("confirm"); onDone(); } else { emit("selection"); setI(i + 1); } };
  const back = () => { if (i > 0) { emit("selection"); setI(i - 1); } };

  // Esc skips; the arrow keys go forward and back (never past the end: Done is a deliberate tap)
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); onSkip(); }
      else if (e.key === "ArrowRight" && i < total - 1) { e.preventDefault(); setI(i + 1); }
      else if (e.key === "ArrowLeft" && i > 0) { e.preventDefault(); setI(i - 1); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onSkip, i, total]);

  // Tab stays inside the card while it's open
  const trap = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Tab") return;
    const els = [...(card.current?.querySelectorAll<HTMLElement>("[tabindex='0'],button:not([disabled])") ?? [])];
    if (!els.length) return;
    const first = els[0]!, end = els[els.length - 1]!;
    const at = document.activeElement;
    if (e.shiftKey && (at === first || at === card.current)) { e.preventDefault(); end.focus(); }
    else if (!e.shiftKey && at === end) { e.preventDefault(); first.focus(); }
  };

  if (typeof document === "undefined" || !shown || !step) return null;

  // where the card goes: beside a side-nav item on a laptop, otherwise above or below the ring
  const vw = view.w || window.innerWidth, vh = view.h || window.innerHeight;
  const side = !!rect && vw >= 768 && rect.left + rect.width < vw * 0.35 && rect.height < vh * 0.5;
  const cardHeight = view.cardHeight;
  const below = !rect || rect.top + rect.height / 2 < vh / 2;
  // Reserve the spotlight first. On short screens the text can scroll inside the
  // remaining space without moving the actions over the highlighted control.
  const edge = rect ? Math.max(12, (below ? rect.top + rect.height : vh - rect.top) + 12) : 12;
  const place: React.CSSProperties = side
    ? { left: rect!.left + rect!.width + 16, right: "auto", margin: 0, top: Math.max(12, Math.min(rect!.top, vh - cardHeight - 12)) }
    : {
        ...(below ? { top: edge } : { bottom: edge }),
        maxHeight: `calc(100dvh - ${edge + 12}px - var(${below ? "--safe-b" : "--safe-t"}, 0px))`,
        // on a bigger screen, under or over the thing itself rather than the middle of the page
        ...(rect && vw >= 768 ? { left: Math.max(12, Math.min(rect.left + rect.width / 2 - 200, vw - 412)), right: "auto", margin: 0 } : {}),
      };

  return createPortal(
    <div className="tour" role="dialog" aria-modal="true" aria-label={label} aria-describedby="tour-say">
      <div className="tour-block" />
      {rect && (
        <div className="tour-ring" data-highlight={step.target} aria-hidden style={rect} onClick={next} />
      )}
      <motion.div
        ref={card} tabIndex={-1} key={`${i}-${step.target}`} onKeyDown={trap}
        className={`tour-card ${side ? "side" : below ? "below" : "above"}`}
        style={place}
        initial={reduced ? false : { opacity: 0, y: below ? -6 : 6 }} animate={{ opacity: 1, y: 0 }} transition={spring.snap}
      >
        <div id="tour-say" tabIndex={0} aria-live="polite" aria-atomic="true">
          <div className="tour-step">
            <div className="tour-n num">{i + 1} of {total}</div>
            <div className="tour-track" aria-hidden="true"><span style={{ transform: `scaleX(${(i + 1) / total})` }} /></div>
          </div>
          <div className="tour-t">{step.title}</div>
          <p className="tour-b">{step.body}</p>
        </div>
        <div className="tour-go">
          {!last ? <button type="button" className="tour-skip" onClick={onSkip}>Skip</button> : <span className="tour-sp" />}
          {i > 0 && <button type="button" className="btn btn-ghost tour-btn" onClick={back}>Back</button>}
          <Pressable className="btn btn-accent tour-btn" feedback={null} onClick={next}>
            {last ? "Done" : "Next"}
          </Pressable>
        </div>
      </motion.div>
    </div>,
    document.body,
  );
}

/** What the demo's tour says. Plain words, one thing each. */
export const TODAY_TOUR: TourStep[] = CLIENT_WALK.map(step => {
  if (step.target === "today") return { ...step, title: "This is today" };
  if (step.target === "habits") return { ...step, body: "Come back to Today and tap a habit to tick it off. Tap again to undo." };
  if (step.target === "tab-more") return { ...step, body: "Find news and files from Rhys, bookings and your account. You can replay this tour here too." };
  return step;
});
