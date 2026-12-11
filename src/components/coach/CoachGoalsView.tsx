"use client";

import { useState, type ReactNode } from "react";
import "./coach.css";
import "./setup.css";
import "./updates.css";
import "./automations.css";
import "./goals.css";
import { MeetLine, ProgressBar } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { cardioWeek, KIND_LABEL, type CardioEntry } from "@/domain/engagement/cardio";
import type { ClientGoal } from "@/domain/engagement/goals";
import { goalDetail, goalLine } from "./goal-text";

const KIND: Record<ClientGoal["kind"], string> = { lift: "Lift", consistency: "Turning up", event: "A date", other: "Something else" };

export { goalDetail };

export interface CardioRow { clientId: string; name: string; target: number; entries: CardioEntry[] }

export interface CoachGoalsViewProps {
  today: string;
  goals: ClientGoal[];
  nameOf: (clientId: string) => string;
  cardio: CardioRow[];
  /** agree a proposed goal; returns an error or null */
  onAgree: (g: ClientGoal, note: string) => Promise<string | null>;
  /** the planned-minutes box changed */
  onTarget: (clientId: string, minutes: number) => void;
  /** the planned-minutes box lost focus (live saves here) */
  onTargetDone?: (clientId: string) => void;
  /** take a goal off a client's list (live) */
  onArchive?: (g: ClientGoal) => void;
  /** extra box in the side column, like setting a goal */
  side?: ReactNode;
  flash: (text: string) => void;
}

/** Goals clients have sent in, to agree or tweak, and everyone's extra cardio against what Rhys planned. */
export function CoachGoalsView({ today, goals, nameOf, cardio, onAgree, onTarget, onTargetDone, onArchive, side, flash }: CoachGoalsViewProps) {
  const { emit } = useFeedback();
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  // goals Rhys has just agreed with a tap: their line draws in from both ends, once
  const [justAgreed, setJustAgreed] = useState<Set<string>>(() => new Set());
  const first = (id: string) => nameOf(id).split(" ")[0];
  const waiting = goals.filter((g) => g.status === "proposed");
  const agreed = goals.filter((g) => g.status !== "proposed");
  const byClient = Object.entries(agreed.reduce<Record<string, ClientGoal[]>>((m, g) => ((m[g.clientId] ??= []).push(g), m), {}))
    .sort(([a], [b]) => nameOf(a).localeCompare(nameOf(b)));
  const agree = async (g: ClientGoal) => {
    setBusy(g.id);
    const err = await onAgree(g, notes[g.id]?.trim() ?? "");
    setBusy(null);
    if (err) { emit("warning"); flash(err); return; }
    emit("confirm");
    setJustAgreed((s) => new Set(s).add(g.id));
    flash(`Agreed. ${first(g.clientId)} sees it on their goals.`);
  };

  return (
    <div className="au-cols">
      <div>
        <h2 className="label au-h">Waiting for you · {waiting.length}</h2>
        {waiting.length === 0 ? <p className="t-s muted">Nothing waiting.</p> : waiting.map((g) => (
          <div key={g.id} className="cg-goal">
            <div className="h"><b>{nameOf(g.clientId)}: {g.title}</b><span className="au-tag">{KIND[g.kind]}</span></div>
            <div className="t-s muted">{goalDetail(g)}{g.why ? ` · Why: ${g.why}` : ""}</div>
            <div className="cg-acts">
              <input aria-label={`Note to ${nameOf(g.clientId)}`} placeholder="Note back (optional)" maxLength={200} value={notes[g.id] ?? ""} onChange={(e) => setNotes((n) => ({ ...n, [g.id]: e.target.value }))} />
              <button className="btn btn-accent t-xs" disabled={busy === g.id} onClick={() => agree(g)}>Agree it</button>
            </div>
          </div>
        ))}

        <h2 className="label au-h" style={{ marginTop: 32 }}>Agreed · {agreed.length}</h2>
        {agreed.length === 0 ? <p className="t-s muted">None yet.</p> : (
          <ul className="cg-agreed">
            {byClient.map(([clientId, gs]) => (
              <li key={clientId}>
                <b>{nameOf(clientId)}</b>
                <ul>
                  {gs.map((g) => (
                    <li key={g.id} className="cg-agreed-li">
                      {justAgreed.has(g.id) && <MeetLine key="agreed" play className="cg-meet" />}
                      <span>{goalLine(g)}{g.status === "rhys" && <span className="t-xs dim"> · set by you</span>}</span>
                      {onArchive && <button className="cg-link" onClick={() => onArchive(g)} aria-label={`Take ${g.title} off ${first(g.clientId)}'s goals`}>Take it off</button>}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}

        <h2 className="label au-h" style={{ marginTop: 32 }}>Extra cardio this week</h2>
        {cardio.length === 0 ? <p className="t-s muted">No active clients yet.</p> : (
          <table className="cg-table">
            <thead><tr><th>Client</th><th>Logged</th><th>You planned (min)</th><th>Counted</th><th /></tr></thead>
            <tbody>
              {cardio.map((r) => {
                const w = cardioWeek(r.entries, r.clientId, today, r.target);
                return (
                  <tr key={r.clientId}>
                    <td><b>{r.name}</b><div className="t-xs dim">{r.entries.map((e) => `${KIND_LABEL[e.kind]} ${e.minutes}`).join(", ") || "Nothing logged"}</div></td>
                    <td className="num">{w.minutes} min</td>
                    <td><input type="number" min={0} max={1000} step={10} aria-label={`${r.name}: planned cardio minutes a week`} value={r.target} onChange={(e) => onTarget(r.clientId, Math.max(0, Math.min(1000, Number(e.target.value) || 0)))} onBlur={() => onTargetDone?.(r.clientId)} /></td>
                    <td className="cg-bar">{w.target > 0 ? <ProgressBar value={w.counted} max={w.target} tone="ink" label={`${r.name} cardio`} /> : <span className="t-xs dim">None planned</span>}</td>
                    <td>{w.flagForRhys && <span className="cg-flag">Well over plan. Worth a word?</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      <aside className="au-side">
        {side}
        <details className="au-box lv-disc" aria-label="How this works">
          <summary><Chevron />How this works</summary>
          <ul className="au-rules">
            <li>Lift goals are mapped from the client&apos;s own sets at their own rate, never more than 1% a week.</li>
            <li>A date sooner than their rate is shown to them as a stretch, never promised.</li>
            <li>Turning-up goals stop at what you planned. Extra sessions don&apos;t count.</li>
            <li>Weight goals can&apos;t be set here. They stay on your roadmap.</li>
            <li>Extra cardio counts toward your number only up to it. Clients never get praised for more. Well over plan is flagged here, to you only.</li>
          </ul>
        </details>
      </aside>
    </div>
  );
}

const Chevron = () => <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden><path d="M6 3.5 10.5 8 6 12.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
