"use client";

import { submit as submitTok } from "@/lib/motion/tokens";
import { SubmitButton, useSubmitState } from "@/components/feedback/Submit";
import { CloseX } from "@/components/ui/Dismiss";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import "./extras.css";
import "./onboarding.css";
import "./off-plan.css";
import { Pressable } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useToast } from "@/components/feedback/Toast";
import { duration, ease, ui } from "@/lib/motion/tokens";
import { addDays, KIND_LABEL, type CardioKind } from "@/domain/engagement/cardio";
import { CARDIO_CHOICES, describeOffPlan, kindFor, OFF_PLAN_TYPES, offPlanProblems, type OffPlanInput, type OffPlanType } from "@/domain/engagement/off-plan";

export interface OffPlanSheetProps {
  today: string;
  /** save it; returns an error to show, or null */
  /** an error to show, or null; live can also hand back an undo for the toast */
  onSave: (e: OffPlanInput) => Promise<string | null | { undo: () => Promise<string | null> }>;
}

const DEFAULT_MIN: Record<OffPlanType, number> = { class: 45, cardio: 30, sport: 60, gym: 45 };

/**
 * "Add a session": something done outside the plan. Quick to fill in, Rhys sees it, and that's
 * all. It doesn't count toward planned sessions, so there's nothing to celebrate and nothing is:
 * a plain toast says it's saved.
 */
export function OffPlanSheet({ today, onSave }: OffPlanSheetProps) {
  const { emit } = useFeedback();
  const toast = useToast();
  const reduce = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<OffPlanType>("class");
  const [cardio, setCardio] = useState<CardioKind>("walk");
  const [label, setLabel] = useState("");
  const [minutes, setMinutes] = useState(DEFAULT_MIN.class);
  const [date, setDate] = useState(today);
  const [rpe, setRpe] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const sub = useSubmitState({ isOk: (r) => typeof r !== "string" });
  const busy = sub.busy;
  const opener = useRef<HTMLButtonElement>(null);
  const first = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    first.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const days = Array.from({ length: 8 }, (_, i) => addDays(today, -i));
  const dayText = (iso: string) => (iso === today ? "Today" : iso === addDays(today, -1) ? "Yesterday" : new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }));
  const close = () => { setOpen(false); setErrors([]); opener.current?.focus(); };
  const pickType = (t: OffPlanType) => { emit("selection"); setType(t); setMinutes(DEFAULT_MIN[t]); setErrors([]); };

  const save = async () => {
    if (busy) return;
    const entry: OffPlanInput = { type, cardio: type === "cardio" ? cardio : undefined, minutes, rpe: rpe ?? undefined, label: label.trim() || undefined, note: note.trim() || undefined, date };
    const probs = offPlanProblems(entry, today);
    if (probs.length) { emit("warning"); sub.show(false); setErrors(probs); return; }
    emit("confirm");
    const res = await sub.run(() => onSave(entry).catch(() => "Check your signal and try again."));
    if (res === undefined) return;
    if (typeof res === "string") { setErrors([res]); return; }
    const undo = res?.undo;
    const what = describeOffPlan({ kind: kindFor(type, cardio), minutes, label: entry.label });
    toast({
      title: "Added. Rhys can see it.", body: `${what.charAt(0).toUpperCase() + what.slice(1)}${type === "cardio" ? "" : `, ${minutes} min`}. Off plan.`,
      action: undo ? { label: "Undo", onClick: () => { void undo().then((e) => toast(e ? { title: "Couldn't undo that", body: e, tone: "problem" } : { title: "Taken off", body: "It's not on your week any more." })); } } : undefined,
    });
    // the sheet waits a moment so the green "Added" is seen
    window.setTimeout(() => { setOpen(false); setErrors([]); setLabel(""); setNote(""); setRpe(null); setDate(today); opener.current?.focus(); }, submitTok.seeMs);
  };

  return (
    <>
      <Pressable ref={opener} className="op-add" onClick={() => setOpen(true)} aria-haspopup="dialog">
        <span><span className="rt" style={{ display: "block" }}>Add a session</span><span className="rs" style={{ display: "block" }}>A class, cardio, sport or another gym session</span></span>
        <span className="op-plus" aria-hidden>+</span>
      </Pressable>

      <AnimatePresence>
        {open && (
          <>
            <motion.div className="op-scrim" key="op-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: duration.fast * ui.exitFactor } }} transition={{ duration: duration.fast }} onClick={close} />
            <motion.div className="op-sheet" key="op-sheet" role="dialog" aria-modal="true" aria-labelledby="op-title"
              initial={{ y: reduce ? 0 : 40, opacity: 0, x: "-50%" }} animate={{ y: 0, opacity: 1, x: "-50%" }}
              exit={{ y: reduce ? 0 : 24, opacity: 0, x: "-50%", transition: { duration: duration.base * ui.exitFactor, ease: ease.out } }}
              transition={{ duration: duration.base, ease: ease.out }}>
              <div className="op-grab" aria-hidden />
              <CloseX onClose={close} />
              <div className="label">Off plan</div>
              <h2 id="op-title" className="d-m" style={{ margin: "4px 0 0" }}>Add a session</h2>
              <div className="op-body">
                <p className="t-s muted" style={{ margin: "4px 0 14px" }}>Something outside your plan. Rhys sees it. It doesn&apos;t count toward your planned sessions.</p>
                <div className="xx-form">
                  <div className="xx-f">
                    <span id="op-type">What</span>
                    <div className="xx-chips" role="radiogroup" aria-labelledby="op-type">
                      {OFF_PLAN_TYPES.map((t, i) => (
                        <button key={t.id} ref={i === 0 ? first : undefined} className="xx-chip" role="radio" aria-checked={t.id === type} onClick={() => pickType(t.id)}>{t.label}</button>
                      ))}
                    </div>
                  </div>
                  {type === "cardio" && (
                    <div className="xx-f">
                      <span id="op-cardio">Which</span>
                      <div className="xx-chips" role="radiogroup" aria-labelledby="op-cardio">
                        {CARDIO_CHOICES.map((k) => (
                          <button key={k} className="xx-chip" role="radio" aria-checked={k === cardio} onClick={() => { emit("selection"); setCardio(k); }}>{KIND_LABEL[k]}</button>
                        ))}
                      </div>
                    </div>
                  )}
                  {(type === "class" || type === "sport") && (
                    <label className="xx-f"><span>{type === "class" ? "What class?" : "What sport?"}</span>
                      <input value={label} maxLength={40} placeholder={type === "class" ? "Optional, like spin or yoga" : "Optional, like football"} onChange={(e) => setLabel(e.target.value)} />
                    </label>
                  )}
                  <div className="xx-row">
                    <div className="xx-f">
                      <span id="op-min">Minutes</span>
                      <div className="xx-step">
                        <button aria-label="5 minutes less" onClick={() => { emit("selection"); setMinutes((m) => Math.max(5, m - 5)); }}>−</button>
                        <input aria-labelledby="op-min" inputMode="numeric" value={minutes} onChange={(e) => setMinutes(Number(e.target.value.replace(/\D/g, "")) || 0)} />
                        <button aria-label="5 minutes more" onClick={() => { emit("selection"); setMinutes((m) => Math.min(300, m + 5)); }}>+</button>
                      </div>
                    </div>
                    <label className="xx-f"><span>When</span>
                      <select value={date} onChange={(e) => setDate(e.target.value)}>
                        {days.map((d) => <option key={d} value={d}>{dayText(d)}</option>)}
                      </select>
                    </label>
                  </div>
                  <div className="xx-f">
                    <span id="op-rpe">How hard, 1 to 10 <em className="op-opt">optional</em></span>
                    <div className="op-rpe" role="radiogroup" aria-labelledby="op-rpe">
                      {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                        <button key={n} className="op-rpe-b num" role="radio" aria-checked={rpe === n} aria-label={`Effort ${n} of 10`}
                          onClick={() => { emit("selection"); setRpe((r) => (r === n ? null : n)); }}>{n}</button>
                      ))}
                    </div>
                  </div>
                  <label className="xx-f"><span>Note for Rhys <em className="op-opt">optional</em></span>
                    <input value={note} maxLength={120} placeholder="Anything Rhys should know" onChange={(e) => setNote(e.target.value)} />
                  </label>
                  {errors.length > 0 && <div role="alert">{errors.map((e) => <p key={e} className="xx-err">{e}</p>)}</div>}
                  <div className="op-acts">
                    <SubmitButton type="button" className="btn btn-accent btn-lg" phase={sub.phase} haptic={null} onClick={() => void save()} busyLabel="Adding…" doneLabel="Added">Add it</SubmitButton>
                    <button className="st-later" onClick={close}>Not now</button>
                  </div>
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </>
  );
}
