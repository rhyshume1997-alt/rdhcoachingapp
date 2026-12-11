"use client";

import { motion } from "motion/react";
import { forwardRef, useCallback, useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { submit as tok, tween } from "@/lib/motion/tokens";
import { useFeedback } from "./FeedbackProvider";
import { useToast } from "./Toast";
import { unstable_rethrow } from "next/navigation";
import type { FeedbackKind } from "@/lib/feedback/feedback";

/**
 * The one submit button. Every "send", "save", "book", "log" and "publish" in the app uses it, so
 * they all behave alike:
 * - press: scales to 0.97 (CSS, from the tokens) and buzzes inside the tap
 * - busy: says so ("Saving…") and can't be pressed again until the request is back
 * - worked: the whole button turns --ok green with a tick and a past-tense word ("Saved") for about
 *   a second, then settles back
 * - failed: one sideways shake; the caller shows what went wrong and keeps everything typed
 * Reduced motion and "Less movement" keep the colour and the tick, and drop the shake.
 */
export type SubmitPhase = "idle" | "busy" | "done" | "fail";

/** Anything with `ok: false` or an `error` counts as a failure; everything else worked. */
export const workedOut = (r: unknown) => {
  if (r == null || typeof r !== "object") return true;
  const x = r as { ok?: unknown; error?: unknown };
  return x.ok !== false && !x.error;
};

/**
 * Busy, done and failed for a request you start yourself. `run(fn)` ignores presses while one is
 * in flight, so a double tap never sends twice, and always settles: if `fn` throws, it shakes,
 * shows a "That didn't go" toast and returns undefined, so nothing stays stuck on "Saving…".
 */
export function useSubmitState(opts: { doneMs?: number; isOk?: (r: unknown) => boolean } = {}) {
  const [phase, setPhase] = useState<SubmitPhase>("idle");
  const toast = useToast();
  const busy = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; if (timer.current) clearTimeout(timer.current); }; }, []);
  const isOk = opts.isOk ?? workedOut;
  const doneMs = opts.doneMs ?? tok.doneMs;
  const settleTo = useCallback((p: SubmitPhase, ms: number) => {
    if (timer.current) clearTimeout(timer.current);
    setPhase(p);
    timer.current = setTimeout(() => { if (alive.current) setPhase("idle"); }, ms);
  }, []);
  const run = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    if (busy.current) return undefined;
    busy.current = true;
    if (timer.current) clearTimeout(timer.current);
    setPhase("busy");
    try {
      const r = await fn();
      if (alive.current) settleTo(isOk(r) ? "done" : "fail", isOk(r) ? doneMs : tok.shakeS * 1000 + 200);
      return r;
    } catch (e) {
      // a thrown request (no signal, a 500) settles like any failure: shake once, say so, keep
      // what was typed. Next's own redirects still go through.
      unstable_rethrow(e);
      if (alive.current) settleTo("fail", tok.shakeS * 1000 + 200);
      toast({ title: "That didn't go", body: "Nothing's changed. Check your signal and try again.", tone: "problem" });
      return undefined;
    } finally {
      busy.current = false;
    }
  }, [doneMs, isOk, settleTo, toast]);
  /** for results that arrive some other way (a form action): show done or failed now */
  const show = useCallback((ok: boolean) => settleTo(ok ? "done" : "fail", ok ? doneMs : tok.shakeS * 1000 + 200), [doneMs, settleTo]);
  return { phase, run, show, busy: phase === "busy" };
}

/**
 * The same phases for a useActionState form: pass its `pending` flag and the state it returns.
 * When pending goes back to false, the state decides: an `error` fails, anything else worked.
 */
export function useActionPhase(pending: boolean, state: unknown, isOk: (s: unknown) => boolean = workedOut): SubmitPhase {
  const s = useSubmitState();
  const was = useRef(pending);
  const { show } = s;
  useEffect(() => {
    if (was.current && !pending) show(isOk(state));
    was.current = pending;
  }, [pending, state, isOk, show]);
  return pending ? "busy" : s.phase;
}

const GUARD_MS = 700;

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onAnimationStart" | "onDrag" | "onDragStart" | "onDragEnd" | "children"> & {
  phase: SubmitPhase;
  /** the button's words: what it does, while busy, and once it's worked */
  children: ReactNode;
  busyLabel?: ReactNode;
  doneLabel?: ReactNode;
  /** buzz inside the tap; null for none */
  haptic?: FeedbackKind | null;
};

export const SubmitButton = forwardRef<HTMLButtonElement, Props>(function SubmitButton(
  { phase, children, busyLabel, doneLabel, haptic = "confirm", className = "btn btn-accent", onClick, type = "submit", disabled, ...rest },
  ref,
) {
  const { emit, reduced } = useFeedback();
  const busy = phase === "busy";
  // a form's pending flag only arrives on the next render, so a quick double tap could get two
  // presses in before it: anything within GUARD_MS of the last accepted press is ignored
  const last = useRef(-Infinity); // performance.now() starts at 0 on each page load
  return (
    <motion.button
      ref={ref}
      type={type}
      className={className}
      data-state={phase}
      data-submit=""
      aria-busy={busy || undefined}
      aria-disabled={busy || undefined}
      disabled={disabled}
      animate={phase === "fail" && !reduced ? { x: [...tok.shake] } : { x: 0 }}
      transition={{ x: { duration: tok.shakeS, ease: "easeOut" } }}
      onClick={(e) => {
        // a second tap while it's going: do nothing (and don't submit the form again)
        const now = performance.now();
        // (form submits only: a button that runs its own request is guarded by run(), and some
        // buttons, like Finish, want a quick second tap to confirm)
        if (busy || (type === "submit" && now - last.current < GUARD_MS)) { e.preventDefault(); return; }
        last.current = now;
        if (haptic) emit(haptic);
        onClick?.(e);
      }}
      {...rest}
    >
      {phase === "done" ? (
        <motion.span className="sb-done" initial={reduced ? false : { opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} transition={tween.micro.in}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden><path d="M4.5 12.5l5 5L19.5 7" stroke="currentColor" strokeWidth="2.8" strokeLinecap="square" /></svg>
          {doneLabel ?? "Done"}
        </motion.span>
      ) : busy ? (busyLabel ?? children) : children}
    </motion.button>
  );
});

/**
 * The lighter version for small controls (a habit tick, a set row): returns a flag that's true for
 * a moment after `flash()`, for a brief --ok tint. Put it on the element as data-done.
 */
export function useDoneFlash(ms: number = tok.doneMs) {
  const [on, setOn] = useState(false);
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (t.current) clearTimeout(t.current); }, []);
  const flash = useCallback(() => {
    if (t.current) clearTimeout(t.current);
    setOn(true);
    t.current = setTimeout(() => setOn(false), ms);
  }, [ms]);
  return { done: on, flash };
}
