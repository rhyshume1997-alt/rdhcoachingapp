"use client";

import { summariseSets } from "@/domain/training/set-summary";
import { BackLink } from "@/components/ui/BackLink";
import { AnimatePresence, motion } from "motion/react";
import { useMemo, useState } from "react";
import { I } from "./icons";
import { Pressable } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { spring } from "@/lib/motion/tokens";
import { estimateSeconds, FIT_ORDER, fitToTime, type FitChange, type FitExercise, type FitMethod, type FitResult } from "@/domain/training/time-fit";

export const METHOD_COPY: Record<FitMethod, { title: string; body: string; short: string }> = {
  superset: { title: "Supersets", short: "Superset", body: "Pair exercises that don't compete and rest after both." },
  shorter_rest: { title: "Shorter rest", short: "Less rest", body: "About a third less rest. Heavy sets still get 2 minutes." },
  rest_pause: { title: "Rest-pause sets", short: "Rest-pause", body: "Turn the last sets into one. Go to 1 rep shy, breathe for 15s, go again." },
  cluster: { title: "Cluster sets", short: "Cluster", body: "Same weight, split into mini-sets with 20s breaks." },
  fewer_sets: { title: "Fewer sets", short: "Fewer sets", body: "Drop the last set where there are 3 or more. Never below 2." },
};

export interface TimeChoice {
  minutes: number | null;
  methods: FitMethod[];
  result: FitResult | null;
}

/**
 * "How long have you got?" Opened from "Short on time?" on the workout, until the first set is logged.
 * Everything is computed on the device from the prescription; nothing changes until Start.
 */
export function TimeFitPanel({
  base, allowed, minMinutes, title, subtitle, initial, onStart, onCancel, startLabel = "Start workout", back,
}: {
  base: FitExercise[];
  allowed: FitMethod[];
  minMinutes: number;
  title: string;
  subtitle: string;
  initial?: { minutes: number | null; methods: FitMethod[] };
  onStart: (c: TimeChoice) => void;
  onCancel?: () => void;
  /** the way back before starting: "‹ Today" at the top */
  back?: { href: string; label: string };
  startLabel?: string;
}) {
  const { emit } = useFeedback();
  const planned = Math.round(estimateSeconds(base) / 60);
  const options = useMemo(() => {
    const out: number[] = [];
    for (let m = Math.floor((planned - 5) / 5) * 5; m >= minMinutes; m -= 5) out.push(m);
    return out;
  }, [planned, minMinutes]);
  const allowedOrdered = FIT_ORDER.filter((m) => allowed.includes(m));
  const [minutes, setMinutes] = useState<number | null>(initial?.minutes ?? null);
  const [methods, setMethods] = useState<FitMethod[]>(initial?.methods?.length ? initial.methods : allowedOrdered);
  const result = useMemo(() => (minutes == null ? null : fitToTime(base, minutes, methods)), [base, minutes, methods]);
  const working = base.reduce((n, e) => n + e.sets.filter((s) => s.type !== "warmup").length, 0);

  const toggle = (m: FitMethod) => {
    emit("selection");
    setMethods((prev) => (prev.includes(m) ? prev.filter((x) => x !== m) : FIT_ORDER.filter((x) => x === m || prev.includes(x))));
  };

  return (
    <div className="tf">
      {back && <BackLink href={back.href} label={back.label} />}
      <div className="tf-head">
        <div className="label accent">Before you start</div>
        <h1 className="d-l" style={{ margin: "6px 0 6px" }}>{subtitle ? `${title} · ${subtitle}` : title}</h1>
        <div className="muted t-s">Planned <b className="num" style={{ color: "var(--ink)" }}>~{planned} min</b> · {base.length} exercises · {working} working sets</div>
      </div>

      <section className="tf-sec" aria-label="In this workout">
        <h2 className="tf-h">In this workout</h2>
        <ol className="tf-list">
          {base.map((e, i) => {
            const sum = summariseSets(e.sets);
            return (
              <li key={e.id}>
                <span className="tf-n" aria-hidden>{i + 1}</span>
                <span className="tf-ex">
                  <span className="tf-exn">{e.name}{e.supersetGroup && <span className="tf-ss">Superset {e.supersetGroup}</span>}</span>
                  <span className="tf-sets">{sum.kinds.map((k) => <span key={k.type} className="set-chip" data-set={k.type}>{k.text}</span>)}</span>
                  {(sum.reps || sum.rest) && <span className="tf-meta">{[sum.reps, sum.rest].filter(Boolean).join(" · ")}</span>}
                </span>
              </li>
            );
          })}
        </ol>
      </section>

      <section className="tf-sec">
        <h2 className="tf-h">How long have you got?</h2>
        <div className="tf-chips" role="radiogroup" aria-label="Time available">
          <button role="radio" aria-checked={minutes == null} className="tf-chip" onClick={() => { emit("selection"); setMinutes(null); }}>
            Full session <span className="num">~{planned} min</span>
          </button>
          {options.map((m) => (
            <button key={m} role="radio" aria-checked={minutes === m} className="tf-chip" onClick={() => { emit("selection"); setMinutes(m); }}>
              <span className="num">{m}</span> min
            </button>
          ))}
        </div>
      </section>

      <AnimatePresence initial={false}>
        {minutes != null && (
          <motion.section className="tf-sec" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={spring.snap} style={{ overflow: "hidden" }}>
            <h2 className="tf-h">What can change?</h2>
            <p className="t-xs muted" style={{ margin: "-4px 0 10px" }}>It makes the smallest change that gets you done in time.</p>
            <div className="tf-methods">
              {FIT_ORDER.map((m) => {
                const ok = allowed.includes(m);
                const on = ok && methods.includes(m);
                const used = result?.changes.some((c) => c.method === m);
                return (
                  <button key={m} className={`tf-m ${on ? "on" : ""}`} role="checkbox" aria-checked={on} disabled={!ok} onClick={() => toggle(m)}>
                    <span className="tf-box" aria-hidden>{on && <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="square"><path d="M4.5 12.5l5 5 10-11" /></svg>}</span>
                    <span>
                      <span className="tf-mt">{METHOD_COPY[m].title}{used && <span className="chip accent" style={{ marginLeft: 8, height: 20 }}>Used</span>}</span>
                      <span className="tf-mb">{ok ? METHOD_COPY[m].body : "Rhys hasn't turned this on for your programme."}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      <section className="tf-sec">
        <div className={`tf-result ${result && !result.fits ? "over" : ""}`} aria-live="polite">
          <div className="tf-est">
            <span className="d-xl num">~{Math.round((result?.estimateSec ?? estimateSeconds(base)) / 60)}</span>
            <span className="tf-unit">min</span>
            {result && result.changes.length > 0 && <span className="t-xs muted" style={{ marginLeft: "auto" }}>was ~{planned} min</span>}
          </div>
          {minutes == null && <p className="t-s muted" style={{ margin: "6px 0 0" }}>Exactly as Rhys wrote it.</p>}
          {result && result.changes.length === 0 && result.fits && <p className="t-s muted" style={{ margin: "6px 0 0" }}>It fits. Nothing changes.</p>}
          {result && !result.fits && (
            <p className="t-s" style={{ margin: "6px 0 0", color: "var(--attention)" }}>
              Still about {Math.max(1, Math.round((result.estimateSec - result.targetSec) / 60))} min over. Turn on another option, or train for the time you have and finish early.
            </p>
          )}
          {result && result.changes.length > 0 && <ChangeList changes={result.changes} />}
        </div>
        <p className="t-xs dim" style={{ margin: "10px 2px 0" }}>Warm-ups and your top set always stay. Rhys sees which version you trained.</p>
      </section>

      <div className="tf-go">
        {onCancel && <button className="btn btn-line btn-lg" onClick={onCancel}>Cancel</button>}
        <Pressable className="btn btn-accent btn-lg" style={{ flex: 1 }} feedback="confirm" onClick={() => onStart({ minutes, methods, result })}>
          {startLabel} <I.arrow />
        </Pressable>
      </div>
    </div>
  );
}

export function ChangeList({ changes }: { changes: FitChange[] }) {
  return (
    <ul className="tf-changes">
      {changes.map((c, i) => (
        <motion.li key={`${c.method}-${i}`} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ ...spring.snap, delay: i * 0.03 }}>
          <span className="st">{METHOD_COPY[c.method].short}</span>
          <span className="tf-ct">{c.text}</span>
          <span className="tf-cs num">−{Math.max(1, Math.round(c.savedSec / 60))}m</span>
        </motion.li>
      ))}
    </ul>
  );
}
