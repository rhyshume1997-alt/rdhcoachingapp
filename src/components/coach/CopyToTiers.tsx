"use client";

import { CloseX, useDismiss } from "@/components/ui/Dismiss";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import "./copy.css";
import { Pressable } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { duration, ease, spring } from "@/lib/motion/tokens";
import { bodyOf, copyPreview, copyProblems, copyToTiers, publishTiers, type PlanKind } from "@/domain/coaching/copy-plans";
import { diffIsEmpty, type CoachSetup, type Diff } from "@/domain/coaching/plans";

const WHAT: Record<PlanKind, { what: string; label: string; button: string; done: string; noun: string; these: string; it: string }> = {
  checkin: { what: "check-in", label: "weekly check-in", button: "Copy this check-in to other tiers", done: "Check-in", noun: "question", these: "this check-in", it: "it" },
  habits: { what: "habits", label: "daily habits", button: "Copy these habits to other tiers", done: "Habits", noun: "habit", these: "these habits", it: "them" },
  daily: { what: "daily questions", label: "daily questions", button: "Copy these daily questions to other tiers", done: "Daily questions", noun: "question", these: "these daily questions", it: "them" },
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function summary(d: Diff, kind: PlanKind): string {
  const noun = WHAT[kind].noun;
  if (diffIsEmpty(d)) return `Same ${noun}s, other bits change`;
  return [
    d.added.length && `${plural(d.added.length, noun)} added`,
    d.changed.length && `${d.changed.length} changed`,
    d.removed.length && `${plural(d.removed.length, noun)} taken off`,
  ].filter(Boolean).join(", ");
}

/**
 * Copies the tier's check-in, habits or daily questions into other tiers' drafts. Nothing goes to a client until
 * Rhys publishes, one tier at a time or all at once from here.
 */
export function CopyToTiers({ kind, setup, fromTier, update, flash, staleCount }: {
  kind: PlanKind;
  setup: CoachSetup;
  fromTier: string;
  update: (fn: (s: CoachSetup) => CoachSetup) => void;
  flash: (msg: string) => void;
  staleCount?: (kind: PlanKind, tierIds: string[], body: unknown) => Promise<number>;
}) {
  const { emit } = useFeedback();
  const [open, setOpen] = useState(false);
  useDismiss(open, () => close());
  const [picked, setPicked] = useState<string[]>([]);
  const [copied, setCopied] = useState<string[] | null>(null);
  const [stale, setStale] = useState<number | null>(null);
  const others = setup.tiers.filter((t) => t.id !== fromTier);
  const from = setup.tiers.find((t) => t.id === fromTier);
  const what = WHAT[kind].what;
  const rows = useMemo(() => copyPreview(setup, kind, fromTier, others.map((t) => t.id)), [setup, kind, fromTier, others]);
  const problems = copyProblems(setup, kind, fromTier);
  const body = useMemo(() => (setup.plans[fromTier] ? bodyOf(setup, kind, fromTier) : null), [setup, kind, fromTier]);
  const toChange = picked.filter((id) => rows.find((r) => r.tierId === id)?.change === "changes");

  useEffect(() => {
    if (!open || !staleCount || copied || toChange.length === 0) { setStale(null); return; }
    let live = true;
    staleCount(kind, toChange, body).then((n) => { if (live) setStale(n); }).catch(() => {});
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, kind, toChange.join(","), body, copied]);

  if (others.length === 0 || !from) return null;

  const close = () => { setOpen(false); setPicked([]); setCopied(null); setStale(null); };
  const all = picked.length === others.length;
  const toggle = (id: string) => { emit("selection"); setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id])); };

  const copy = () => {
    if (problems.length || toChange.length === 0) return;
    update((s) => copyToTiers(s, kind, fromTier, toChange));
    emit("confirm");
    setCopied(toChange);
  };

  const publishAll = () => {
    if (!copied) return;
    const now = new Date().toISOString();
    // the same pure step on what's on screen, for the message; the store applies it to its latest copy
    const r = publishTiers(setup, kind, copied, now);
    update((s) => publishTiers(s, kind, copied, now).setup);
    emit(r.skipped.length ? "warning" : "success");
    const names = (ids: string[]) => ids.map((id) => setup.tiers.find((t) => t.id === id)?.name ?? "A tier").join(", ");
    flash(r.skipped.length
      ? `Published ${plural(r.published.length, "tier")}. ${names(r.skipped.map((x) => x.tierId))} still need${r.skipped.length === 1 ? "s" : ""} sorting: ${r.skipped[0]!.problem}`
      : `${WHAT[kind].done} published to ${plural(copied.length, "tier")}`);
    close();
  };

  return (
    <>
      <div className="ct-row">
        <button className="btn btn-line t-xs" onClick={() => { setOpen(true); emit("selection"); }}>
          {WHAT[kind].button}
        </button>
      </div>
      <AnimatePresence>
        {open && (
          <>
            <motion.div className="cs-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: duration.fast, ease: ease.out } }} onClick={close} />
            <motion.div className="ct-modal" role="dialog" aria-modal="true" aria-label={`Copy ${what} to other tiers`}
              initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 12, transition: { duration: duration.fast, ease: ease.out } }} transition={spring.snap}>
              <CloseX onClose={close} />
              <div className="label accent">{from.name} · {WHAT[kind].label}</div>
              {copied ? (
                <>
                  <h2 className="d-m" style={{ margin: "6px 0 10px" }}>Copied as drafts</h2>
                  <p className="t-s" style={{ margin: 0 }}>
                    {plural(copied.length, "tier")} now {copied.length === 1 ? "has" : "have"} {WHAT[kind].these} as a draft. Nobody gets {WHAT[kind].it} until {kind === "checkin" ? "it's" : "they're"} published. You can open each tier and check it first, or publish them all now.
                  </p>
                  <ul className="ct-done">{copied.map((id) => <li key={id}>{setup.tiers.find((t) => t.id === id)?.name}</li>)}</ul>
                  {stale != null && stale > 0 && (
                    <p className="t-s muted" style={{ margin: "12px 0 0" }}>{plural(stale, "client")} had changes that no longer apply. Those are dropped when it&apos;s published; anything you added just for them stays.</p>
                  )}
                  <div className="cs-modal-go">
                    <button className="btn btn-line" onClick={() => { close(); flash("Saved as drafts. Publish each tier when you're ready."); }}>Done</button>
                    <Pressable className="btn btn-accent" feedback={null} onClick={publishAll}>Publish all {copied.length}</Pressable>
                  </div>
                </>
              ) : (
                <>
                  <h2 className="d-m" style={{ margin: "6px 0 6px" }}>Copy to other tiers</h2>
                  <p className="t-s muted" style={{ margin: "0 0 12px" }}>It replaces what&apos;s in each tier you tick and saves as a draft. Nothing changes for clients until you publish.</p>
                  {problems.length > 0 ? (
                    <>
                      <p className="t-s" style={{ color: "var(--attention)", margin: "0 0 8px" }}>Sort these first:</p>
                      <ul className="cs-problems">{problems.map((p) => <li key={p}>{p}</li>)}</ul>
                    </>
                  ) : (
                    <>
                      <label className="ct-all">
                        <input type="checkbox" checked={all} onChange={() => { emit("selection"); setPicked(all ? [] : others.map((t) => t.id)); }} />
                        <span>Select all</span>
                      </label>
                      <ul className="ct-list">
                        {rows.map((r) => (
                          <li key={r.tierId}>
                            <label>
                              <input type="checkbox" checked={picked.includes(r.tierId)} onChange={() => toggle(r.tierId)} aria-label={r.name} />
                              <span className="ct-name">{r.name}</span>
                              <span className="t-xs dim">{plural(r.clients, "client")}</span>
                              <span className={`ct-chg ${r.change === "same" ? "same" : ""}`}>{r.change === "same" ? "Same already" : summary(r.diff, kind)}</span>
                            </label>
                          </li>
                        ))}
                      </ul>
                      {picked.length > 0 && (
                        <p className="t-s muted" style={{ margin: "12px 0 0" }} aria-live="polite">
                          {toChange.length === 0 ? "Those tiers already have this. Nothing to copy." : `${plural(toChange.length, "tier")} will change.`}
                          {stale != null && stale > 0 && ` ${plural(stale, "client")} on ${toChange.length === 1 ? "it" : "them"} ha${stale === 1 ? "s" : "ve"} changes of their own that won't apply, so those get dropped when it's published. Anything added just for them stays.`}
                        </p>
                      )}
                    </>
                  )}
                  <div className="cs-modal-go">
                    <button className="btn btn-line" onClick={close}>Back</button>
                    <Pressable className="btn btn-accent" feedback={null} onClick={copy} disabled={problems.length > 0 || toChange.length === 0}>
                      Copy to {plural(toChange.length, "tier")}
                    </Pressable>
                  </div>
                </>
              )}
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </>
  );
}
