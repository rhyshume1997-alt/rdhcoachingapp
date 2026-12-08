"use client";

import { useState, type ReactNode } from "react";
import "./coach.css";
import "./setup.css";
import "./updates.css";
import "./plans.css";
import "@/components/client/plans.css";
import { Pressable } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import {
  defaultAims, endsOn, OVERALL_LABEL, PHASE_LABEL, phaseState, roadmapProblems, STATUS_LABEL, WEIGHT_RANGE,
  type Aim, type AimKind, type AimResult, type Overall, type Phase, type PhaseKind, type Roadmap,
} from "@/domain/coaching/roadmap";

const newId = (p: string) => `${p}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
const AIM_LABEL: Record<AimKind, string> = { sessions: "Planned sessions done", nutrition: "Days on their numbers", steps: "Daily steps", weight: "Weight trend", checkins: "Check-ins in", lift: "A lift target" };

export type LiftOption = { id: string; name: string };

export interface RoadmapEditorViewProps {
  value: Roadmap | null;
  onChange: (r: Roadmap) => void;
  /** start a first roadmap */
  onStart: (r: Roadmap) => void;
  today: string;
  first: string;
  lifts: LiftOption[];
  /** how it's going in the current phase */
  status: { current: Phase | null; week: number; results: AimResult[]; overall: Overall };
  /** under the Phases heading, e.g. when changes reach the client */
  note: string;
  /** e.g. the live Save button */
  footer?: ReactNode;
}

/** Rhys's roadmap editor: phases, what "on track" means for each, and how the current one's going. */
export function RoadmapEditorView({ value: r, onChange: save, onStart, today, first, lifts, status, note, footer }: RoadmapEditorViewProps) {
  const { emit } = useFeedback();
  const [open, setOpen] = useState<string | null>(null);

  if (!r) {
    return (
      <div className="cs cu cp cp-empty">
        <p className="t-s muted">No roadmap for {first} yet.</p>
        <Pressable className="btn btn-accent" onClick={() => onStart({ showWeight: true, phases: [{ id: newId("p"), title: "First phase", kind: "fat_loss", startsOn: today, weeks: 12, goal: "", aims: defaultAims("fat_loss") }] })}>Start a roadmap</Pressable>
      </div>
    );
  }

  const sorted = [...r.phases].sort((a, b) => a.startsOn.localeCompare(b.startsOn));
  const { current, week, results, overall: o } = status;
  const problems = roadmapProblems(r);
  const setPhase = (id: string, fn: (p: Phase) => Phase) => save({ ...r, phases: r.phases.map((p) => (p.id === id ? fn(p) : p)) });

  return (
    <div className="cs cu cp cp-cols">
      <section aria-label="Phases">
        <div className="cu-sec-head"><h2 className="d-m">Phases</h2><span className="t-xs dim">{note}</span></div>
        <ol className="cp-phases">
          {sorted.map((p) => {
            const st = phaseState(p, today);
            const isOpen = open === p.id;
            return (
              <li key={p.id} className={`cp-phase ${isOpen ? "open" : ""}`} data-state={st}>
                <div className="cp-ph-row">
                  <span className="cp-ph-st">{st === "done" ? "Done" : st === "now" ? "Now" : "Next"}</span>
                  <input aria-label="Phase name" value={p.title} maxLength={60} onChange={(e) => setPhase(p.id, (x) => ({ ...x, title: e.target.value }))} />
                  <select aria-label="Phase type" value={p.kind} onChange={(e) => setPhase(p.id, (x) => ({ ...x, kind: e.target.value as PhaseKind }))}>
                    {Object.entries(PHASE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                  <input aria-label="Starts" type="date" value={p.startsOn} onChange={(e) => e.target.value && setPhase(p.id, (x) => ({ ...x, startsOn: e.target.value }))} />
                  <label className="cp-weeks"><input aria-label="Weeks" type="number" min={1} max={52} value={p.weeks} onChange={(e) => setPhase(p.id, (x) => ({ ...x, weeks: Number(e.target.value) }))} /> wks</label>
                  <button className="cs-link" onClick={() => setOpen(isOpen ? null : p.id)} aria-expanded={isOpen}>Aims ({p.aims.length})</button>
                  <button className="cp-x" aria-label={`Remove ${p.title}`} onClick={() => { save({ ...r, phases: r.phases.filter((x) => x.id !== p.id) }); emit("confirm"); }}>×</button>
                </div>
                <input className="cp-goal" aria-label="What this phase is for" maxLength={140} placeholder="What it's for, in a line the client sees" value={p.goal} onChange={(e) => setPhase(p.id, (x) => ({ ...x, goal: e.target.value }))} />
                {isOpen && <AimsEditor phase={p} lifts={lifts} onChange={(aims) => setPhase(p.id, (x) => ({ ...x, aims }))} />}
              </li>
            );
          })}
        </ol>
        <button className="cs-addsec" onClick={() => {
          const last = sorted.at(-1);
          const start = last ? endsOn(last) : today;
          save({ ...r, phases: [...r.phases, { id: newId("p"), title: "Maintenance", kind: "maintenance", startsOn: start, weeks: 4, goal: "", aims: defaultAims("maintenance") }] });
          emit("selection");
        }}>+ Add a phase</button>
        {problems.length > 0 && <ul className="cu-problems" role="alert">{problems.map((x) => <li key={x}>{x}</li>)}</ul>}
        <label className="cs-check" style={{ marginTop: 16 }}>
          <input type="checkbox" checked={r.showWeight} onChange={(e) => save({ ...r, showWeight: e.target.checked })} />
          Show {first} the weight trend aim
        </label>
        <p className="t-xs dim" style={{ margin: "4px 0 0 26px" }}>Untick for anyone who&apos;s better off not seeing it. You still see it here.</p>
        {footer}
      </section>

      <aside className="cp-status" aria-label="How it's going">
        <div className="label">{current ? `${current.title} · week ${week} of ${current.weeks}` : "No phase running today"}</div>
        {current && (
          <>
            <div className="rm-now" style={{ borderTop: 0, paddingTop: 8 }}>
              <div className="rm-now-top"><span className="d-s">How it&apos;s going</span><span className={`rm-overall s-${o}`}>{OVERALL_LABEL[o]}</span></div>
            </div>
            <ul className="rm-aims">
              {results.map((x) => (
                <li key={x.aim.id} className="rm-aim">
                  <span className={`rm-dot s-${x.status}`} aria-hidden />
                  <div>
                    <div className="rm-aim-top"><span className="rt">{x.label}{x.aim.kind === "weight" && !r.showWeight ? " (hidden from client)" : ""}</span><span className={`rm-st s-${x.status}`}>{STATUS_LABEL[x.status]}</span></div>
                    <div className="rs num">{x.headline}</div>
                  </div>
                </li>
              ))}
            </ul>
            <p className="t-xs dim" style={{ marginTop: 10 }}>Last two full weeks. Sessions are capped at what was planned.</p>
          </>
        )}
      </aside>
    </div>
  );
}

function AimsEditor({ phase, lifts, onChange }: { phase: Phase; lifts: LiftOption[]; onChange: (a: Aim[]) => void }) {
  const set = (id: string, patch: Partial<Aim>) => onChange(phase.aims.map((a) => (a.id === id ? ({ ...a, ...patch } as Aim) : a)));
  const have = new Set(phase.aims.map((a) => a.kind));
  const add = (kind: AimKind) => {
    const id = newId("aim");
    const [min, max] = WEIGHT_RANGE[phase.kind];
    const lift = lifts[0];
    const a: Aim =
      kind === "nutrition" ? { id, kind, daysPerWeek: 5 } : kind === "steps" ? { id, kind, perDay: 10000 } : kind === "weight" ? { id, kind, minPctPerWeek: min, maxPctPerWeek: max }
        : kind === "lift" ? { id, kind, exerciseId: lift?.id ?? "", name: lift?.name ?? "", targetKg: 100, reps: 8 } : { id, kind } as Aim;
    onChange([...phase.aims, a]);
  };
  const kinds = (Object.keys(AIM_LABEL) as AimKind[]).filter((k) => (k === "lift" ? lifts.length > 0 : !have.has(k)));
  return (
    <div className="cp-aims">
      {phase.aims.map((a) => (
        <div key={a.id} className="cp-aim">
          <span className="cp-aim-k">{AIM_LABEL[a.kind]}</span>
          <span className="cp-aim-v">
            {a.kind === "nutrition" && <><input type="number" min={1} max={7} value={a.daysPerWeek} aria-label="Days a week" onChange={(e) => set(a.id, { daysPerWeek: Number(e.target.value) })} /> days a week</>}
            {a.kind === "steps" && <><input type="number" step={500} value={a.perDay} aria-label="Steps a day" onChange={(e) => set(a.id, { perDay: Number(e.target.value) })} /> a day</>}
            {a.kind === "weight" && <><input type="number" step={0.05} value={a.minPctPerWeek} aria-label="Lowest % a week" onChange={(e) => set(a.id, { minPctPerWeek: Number(e.target.value) })} /> to <input type="number" step={0.05} value={a.maxPctPerWeek} aria-label="Highest % a week" onChange={(e) => set(a.id, { maxPctPerWeek: Number(e.target.value) })} /> % of bodyweight a week</>}
            {a.kind === "lift" && <>
              <select aria-label="Lift" value={a.exerciseId} onChange={(e) => set(a.id, { exerciseId: e.target.value, name: lifts.find((l) => l.id === e.target.value)?.name ?? "" })}>
                {!lifts.some((l) => l.id === a.exerciseId) && <option value={a.exerciseId}>{a.name || "Pick a lift"}</option>}
                {lifts.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
              </select>
              <input type="number" step={2.5} value={a.targetKg} aria-label="Target kg" onChange={(e) => set(a.id, { targetKg: Number(e.target.value) })} />kg ×
              <input type="number" value={a.reps} aria-label="Reps" onChange={(e) => set(a.id, { reps: Number(e.target.value) })} /> by the end
            </>}
            {(a.kind === "sessions" || a.kind === "checkins") && <span className="t-xs dim">{a.kind === "sessions" ? "90% or more is on track. Extra never counts." : "All in is on track."}</span>}
          </span>
          <button className="cp-x" aria-label={`Remove ${AIM_LABEL[a.kind]}`} onClick={() => onChange(phase.aims.filter((x) => x.id !== a.id))}>×</button>
        </div>
      ))}
      <div className="cs-addq">
        {kinds.map((k) => <button key={k} onClick={() => add(k)}>+ {AIM_LABEL[k]}</button>)}
      </div>
    </div>
  );
}
