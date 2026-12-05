"use client";

import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import "./coach.css";
import "./setup.css";
import "./updates.css";
import "./automations.css";
import "./goals.css";
import { CoachRail } from "./CoachRail";
import { ProgressBar } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { spring } from "@/lib/motion/tokens";
import { cardioWeek, KIND_LABEL, weekOf } from "@/domain/engagement/cardio";
import type { ClientGoal } from "@/domain/engagement/goals";
import { coachClients, TODAY } from "@/prototype/fixtures";
import { resetExtras, useExtras } from "@/prototype/extras-store";

const nameOf = (id: string) => coachClients.find((c) => c.id === id)?.name ?? "Client";
const fmt = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const KIND: Record<ClientGoal["kind"], string> = { lift: "Lift", consistency: "Turning up", event: "A date", other: "Something else" };

function goalDetail(g: ClientGoal) {
  if (g.kind === "lift") return `${g.targetKg}kg × ${g.reps}${g.by ? ` by ${fmt(g.by)}` : ""}`;
  if (g.kind === "consistency") return `${g.perWeek} planned sessions a week`;
  return g.by ? `By ${fmt(g.by)}` : "";
}

/** Goals clients have sent in, to agree or tweak, and everyone's extra cardio against what Rhys planned. */
export function CoachGoals() {
  const [x, setX, hydrated] = useExtras();
  const { emit } = useFeedback();
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [toast, setToast] = useState<string | null>(null);
  const flash = (t: string) => { setToast(t); setTimeout(() => setToast((v) => (v === t ? null : v)), 2600); };
  const waiting = x.goals.filter((g) => g.status === "proposed");
  const agreed = x.goals.filter((g) => g.status === "agreed");
  const rows = coachClients.filter((c) => c.status === "active").map((c) => ({ c, w: cardioWeek(x.cardio, c.id, TODAY, x.cardioTarget[c.id] ?? 0) }));
  const agree = (g: ClientGoal) => {
    emit("confirm");
    setX((s) => ({ ...s, goals: s.goals.map((y) => (y.id === g.id ? { ...y, status: "agreed" as const, rhysNote: notes[g.id]?.trim() || undefined } : y)) }));
    flash(`Agreed. ${nameOf(g.clientId).split(" ")[0]} gets a notification.`);
  };

  return (
    <div className="cw cs cu au cg">
      <CoachRail current="goals" />
      <main className="main">
        <div className="mh">
          <div>
            <div className="label">Clients</div>
            <h1 className="d-xl" style={{ margin: "8px 0 0" }}>Goals & cardio</h1>
            <div className="sub">Goals clients set themselves, waiting for a yes from you. And the cardio they do outside the plan.</div>
          </div>
          <button className="btn btn-ghost t-xs" onClick={() => { resetExtras(); flash("Demo reset"); }}>Reset demo</button>
        </div>
        {!hydrated ? <div style={{ minHeight: 400 }} /> : (
          <div className="au-cols">
            <div>
              <h2 className="label au-h">Waiting for you · {waiting.length}</h2>
              {waiting.length === 0 ? <p className="t-s muted">Nothing waiting.</p> : waiting.map((g) => (
                <div key={g.id} className="cg-goal">
                  <div className="h"><b>{nameOf(g.clientId)}: {g.title}</b><span className="au-tag">{KIND[g.kind]}</span></div>
                  <div className="t-s muted">{goalDetail(g)}{g.why ? ` · Why: ${g.why}` : ""}</div>
                  <div className="cg-acts">
                    <input aria-label={`Note to ${nameOf(g.clientId)}`} placeholder="Note back (optional)" value={notes[g.id] ?? ""} onChange={(e) => setNotes((n) => ({ ...n, [g.id]: e.target.value }))} />
                    <button className="btn btn-accent t-xs" onClick={() => agree(g)}>Agree it</button>
                  </div>
                </div>
              ))}

              <h2 className="label au-h" style={{ marginTop: 32 }}>Extra cardio this week</h2>
              <table className="cg-table">
                <thead><tr><th>Client</th><th>Logged</th><th>You planned (min)</th><th>Counted</th><th /></tr></thead>
                <tbody>
                  {rows.map(({ c, w }) => {
                    const recent = x.cardio.filter((e) => e.clientId === c.id && e.date >= weekOf(TODAY));
                    return (
                      <tr key={c.id}>
                        <td><b>{c.name}</b><div className="t-xs dim">{recent.map((e) => `${KIND_LABEL[e.kind]} ${e.minutes}`).join(", ") || "Nothing logged"}</div></td>
                        <td className="num">{w.minutes} min</td>
                        <td><input type="number" min={0} max={600} step={10} aria-label={`${c.name}: planned cardio minutes a week`} value={x.cardioTarget[c.id] ?? 0} onChange={(e) => setX((s) => ({ ...s, cardioTarget: { ...s.cardioTarget, [c.id]: Math.max(0, Number(e.target.value) || 0) } }))} /></td>
                        <td className="cg-bar">{w.target > 0 ? <ProgressBar value={w.counted} max={w.target} tone="ink" label={`${c.name} cardio`} /> : <span className="t-xs dim">None planned</span>}</td>
                        <td>{w.flagForRhys && <span className="cg-flag">Well over plan. Worth a word?</span>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <aside className="au-side">
              <section className="au-box" aria-label="How this works">
                <div className="label">How this works</div>
                <ul className="au-rules">
                  <li>Lift goals are mapped from the client&apos;s own sets at their own rate, never more than 1% a week.</li>
                  <li>A date sooner than their rate is shown to them as a stretch, never promised.</li>
                  <li>Turning-up goals stop at what you planned. Extra sessions don&apos;t count.</li>
                  <li>Weight goals can&apos;t be set here. They stay on your roadmap.</li>
                  <li>Extra cardio counts toward your number only up to it. Clients never get praised for more. Well over plan is flagged here, to you only.</li>
                </ul>
              </section>
              <section className="au-box" aria-label="Agreed goals">
                <div className="label">Agreed</div>
                <ul className="au-people">{agreed.map((g) => <li key={g.id}><b>{nameOf(g.clientId)}</b><span className="t-xs muted">{g.title} · {goalDetail(g)}</span></li>)}</ul>
              </section>
            </aside>
          </div>
        )}
      </main>
      <AnimatePresence>
        {toast && <motion.div className="cs-toast" role="status" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} transition={spring.snap}>{toast}</motion.div>}
      </AnimatePresence>
    </div>
  );
}
