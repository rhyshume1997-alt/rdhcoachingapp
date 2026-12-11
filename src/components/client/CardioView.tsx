"use client";

import { SubmitButton, useSubmitState } from "@/components/feedback/Submit";
import { Empty, PageHeader, backTo } from "@/components/client/ui/Ui";
import { useState, type ReactNode } from "react";
import { ClientShell } from "./ClientShell";
import "./extras.css";
import { Pressable, ProgressBar } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useToast } from "@/components/feedback/Toast";
import { addDays, CARDIO_KINDS, cardioProblems, cardioWeek, EFFORT_LABEL, isCardio, KIND_LABEL, loggedText, weekOf, type CardioEntry, type CardioKind, type Effort } from "@/domain/engagement/cardio";
import { describeOffPlan } from "@/domain/engagement/off-plan";

export type NewCardio = Omit<CardioEntry, "id" | "clientId">;

export interface CardioViewProps {
  today: string;
  /** Rhys's weekly minutes; 0 if none planned */
  target: number;
  /** this client's own entries */
  entries: CardioEntry[];
  hydrated: boolean;
  /** save it; returns an error to show, or null */
  onLog: (e: NewCardio) => Promise<string | null>;
  onRemove: (e: CardioEntry) => Promise<string | null>;
  live?: boolean;
  protoBar?: ReactNode;
}

/**
 * Cardio outside the plan. Quick to log, Rhys sees it, and it counts toward Rhys's weekly cardio
 * only up to what's planned. No praise for doing more: the words stay plain whatever the number.
 */
export function CardioView({ today, target, entries, hydrated, onLog, onRemove, live = false, protoBar }: CardioViewProps) {
  const { emit } = useFeedback();
  const toast = useToast();
  const [kind, setKind] = useState<CardioKind>("walk");
  const [minutes, setMinutes] = useState(30);
  const [km, setKm] = useState("");
  const [effort, setEffort] = useState<Effort>("easy");
  const [date, setDate] = useState(today);
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const sub = useSubmitState({ isOk: (r) => !r });
  const busy = sub.busy;
  const [removing, setRemoving] = useState<string | null>(null);
  if (!hydrated) return <ClientShell active="train" live={live}><div style={{ minHeight: 600 }} /></ClientShell>;

  const fmtDay = (iso: string) => (iso === today ? "Today" : iso === addDays(today, -1) ? "Yesterday" : new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }));
  const me = entries[0]?.clientId ?? "me";
  const all = entries.map((e) => ({ ...e, clientId: me }));
  const week = cardioWeek(all, me, today, target);
  const mine = all.filter((e) => e.date >= weekOf(today)).sort((a, b) => b.date.localeCompare(a.date));
  const days = Array.from({ length: 8 }, (_, i) => addDays(today, -i));

  const save = async () => {
    if (busy) return;
    const distanceKm = km.trim() ? Number(km) : undefined;
    const probs = cardioProblems({ minutes, distanceKm, date }, today);
    if (probs.length) { emit("warning"); sub.show(false); setErrors(probs); return; }
    const entry: NewCardio = { date, kind, minutes, distanceKm, effort, note: note.trim() || undefined };
    const after = cardioWeek([...all, { ...entry, id: "new", clientId: me }], me, today, target);
    emit("confirm");
    const err = await sub.run(() => onLog(entry).catch(() => "Check your signal and try again."));
    if (err === undefined) return;
    if (err) { setErrors([err]); return; }
    toast({ title: loggedText(week, after), body: `${KIND_LABEL[kind]}, ${minutes} min${distanceKm ? `, ${distanceKm} km` : ""}` });
    setErrors([]); setNote(""); setKm("");
  };

  return (
    <ClientShell active="train" live={live}>
      {protoBar}
      <PageHeader back={backTo("train", !!live)} eyebrow="Cardio" title="Log cardio" lede="A walk, a run, a swim. Anything outside your plan. Rhys sees it with your check-in." />

      <section className="section" aria-label="This week">
        <div className="xx-week">
          <div className="top">
            <span className="label">This week</span>
            {target > 0 && <span className="t-xs muted">Rhys planned {target} min</span>}
          </div>
          <div className="xx-big num">{week.minutes}<small>min</small></div>
          {target > 0 && <ProgressBar value={week.counted} max={target} label={`Cardio toward ${target} minutes`} />}
          <div className="t-s muted">{week.text}</div>
        </div>
      </section>

      <div className="sec-gap" />
      <section className="section" aria-label="Log it">
        <div className="xx-form">
          <div className="xx-f">
            <span id="cd-kind">What</span>
            <div className="xx-chips" role="radiogroup" aria-labelledby="cd-kind">
              {CARDIO_KINDS.map((k) => (
                <button key={k} className="xx-chip" role="radio" aria-checked={k === kind} onClick={() => { emit("selection"); setKind(k); }}>{KIND_LABEL[k]}</button>
              ))}
            </div>
          </div>
          <div className="xx-f">
            <span id="cd-min">Minutes</span>
            <div className="xx-step">
              <button aria-label="5 minutes less" onClick={() => { emit("selection"); setMinutes((m) => Math.max(5, m - 5)); }}>−</button>
              <input aria-labelledby="cd-min" inputMode="numeric" value={minutes} onChange={(e) => setMinutes(Number(e.target.value.replace(/\D/g, "")) || 0)} />
              <button aria-label="5 minutes more" onClick={() => { emit("selection"); setMinutes((m) => Math.min(300, m + 5)); }}>+</button>
            </div>
          </div>
          <div className="xx-row">
            <label className="xx-f"><span>Distance (km)</span><input inputMode="decimal" placeholder="Optional" value={km} onChange={(e) => setKm(e.target.value.replace(/[^\d.]/g, ""))} /></label>
            <label className="xx-f"><span>When</span>
              <select value={date} onChange={(e) => setDate(e.target.value)}>
                {days.map((d) => <option key={d} value={d}>{fmtDay(d)}</option>)}
              </select>
            </label>
          </div>
          <div className="xx-f">
            <span id="cd-eff">How hard</span>
            <div className="xx-chips xx-stack" role="radiogroup" aria-labelledby="cd-eff">
              {(Object.keys(EFFORT_LABEL) as Effort[]).map((k) => (
                <button key={k} className="xx-chip" role="radio" aria-checked={k === effort} onClick={() => { emit("selection"); setEffort(k); }}>{EFFORT_LABEL[k]}</button>
              ))}
            </div>
          </div>
          <label className="xx-f"><span>Note for Rhys</span><input placeholder="Optional, like 'spin class'" value={note} maxLength={120} onChange={(e) => setNote(e.target.value)} /></label>
          {errors.length > 0 && <div role="alert">{errors.map((e) => <p key={e} className="xx-err">{e}</p>)}</div>}
          <SubmitButton type="button" className="btn btn-accent btn-lg" phase={sub.phase} haptic={null} onClick={() => void save()} busyLabel="Saving…" doneLabel="Logged">Log it</SubmitButton>
        </div>
      </section>

      <div className="sec-gap" />
      <section className="section" aria-label="Logged this week">
        <div className="sec-head"><span className="label">Logged this week</span></div>
        {mine.length === 0 ? <Empty>Nothing yet this week. Log a walk, run or class above and it shows here.</Empty> : (
          <ul className="xx-list">
            {mine.map((e) => (
              <li key={e.id}>
                <div>
                  <div className="t">{isCardio(e.kind) ? KIND_LABEL[e.kind] : describeOffPlan(e).replace(/^./, (c) => c.toUpperCase())} · <span className="num">{e.minutes} min</span>{e.distanceKm ? <span className="num"> · {e.distanceKm} km</span> : null}</div>
                  <div className="s">{fmtDay(e.date)}{e.effort ? ` · ${EFFORT_LABEL[e.effort].split(",")[0]}` : e.rpe ? ` · effort ${e.rpe}/10` : ""}{isCardio(e.kind) ? "" : " · doesn't count toward cardio"}{e.note ? ` · ${e.note}` : ""}</div>
                </div>
                {removing === e.id ? (
                  <span className="xx-confirm">
                    <button className="xx-link" onClick={() => setRemoving(null)}>Keep</button>
                    <Pressable className="btn btn-line xx-yes" feedback={null} onClick={async () => {
                      emit("confirm");
                      setRemoving(null);
                      const err = await onRemove(e);
                      toast({ title: err ?? "Removed", body: err ? undefined : `${KIND_LABEL[e.kind]}, ${e.minutes} min on ${fmtDay(e.date)}` });
                    }}>Yes, remove</Pressable>
                  </span>
                ) : (
                  <button className="xx-link" onClick={() => setRemoving(e.id)} aria-label={`Remove ${KIND_LABEL[e.kind]} on ${fmtDay(e.date)}`}>Remove</button>
                )}
              </li>
            ))}
          </ul>
        )}
        <p className="t-xs dim" style={{ marginTop: 10 }}>Your sessions and steps come from your plan. This is just for the extras. A class, sport or another gym session goes in Add a session on Train.</p>
      </section>
      <div className="sec-gap" />
    </ClientShell>
  );
}
