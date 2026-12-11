"use client";

import { submit as submitTok } from "@/lib/motion/tokens";
import { SubmitButton, useSubmitState } from "@/components/feedback/Submit";
import { Empty, PageHeader, backTo } from "@/components/client/ui/Ui";
import { AnimatePresence, motion } from "motion/react";
import { createContext, useContext, useState, type ReactNode } from "react";
import { ClientShell } from "./ClientShell";
import { GoalChartToggle } from "./GoalChart";
import "./extras.css";
import { DrawnCheck, MeetLine, Pressable, ProgressBar } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useToast } from "@/components/feedback/Toast";
import { tween, ui } from "@/lib/motion/tokens";
import { goalProblems, liftAnalogy, mapConsistencyGoal, mapEventGoal, mapLiftGoal, type ClientGoal, type GoalKind, type PhaseSpan } from "@/domain/engagement/goals";
import { strengthSinceStart, type LiftHistory } from "@/domain/engagement/progress";
import { goalSteps } from "@/domain/engagement/motivation";
import { fmtKg } from "@/domain/training/records";

export type NewGoal = Omit<ClientGoal, "id" | "clientId" | "status" | "createdAt" | "rhysNote">;

export interface GoalsViewProps {
  today: string;
  /** targets Rhys has set */
  rhys: ClientGoal[];
  /** the client's own: proposed or agreed */
  mine: ClientGoal[];
  /** their logged sets per lift (the route and the lift picker come from these) */
  lifts: Record<string, LiftHistory>;
  /** sessions a week Rhys has planned */
  plannedPerWeek: number;
  /** roadmap phases, for goals with a date */
  phases: PhaseSpan[];
  hydrated: boolean;
  onPropose: (g: NewGoal) => Promise<string | null>;
  onWithdraw: (g: ClientGoal) => Promise<string | null>;
  live?: boolean;
  protoBar?: ReactNode;
}

interface Ctx { today: string; lifts: Record<string, LiftHistory>; plannedPerWeek: number; phases: PhaseSpan[] }
const GoalsCtx = createContext<Ctx>({ today: "", lifts: {}, plannedPerWeek: 0, phases: [] });
const fmtDate = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const fmtShort = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const KINDS: { id: GoalKind; label: string }[] = [
  { id: "lift", label: "A lift" },
  { id: "consistency", label: "Turning up" },
  { id: "event", label: "A date" },
  { id: "other", label: "Something else" },
];
const STATUS: Record<ClientGoal["status"], { text: string; cls: string }> = {
  rhys: { text: "Set by Rhys", cls: "ok" },
  agreed: { text: "Agreed with Rhys", cls: "ok" },
  proposed: { text: "With Rhys", cls: "wait" },
};

/**
 * Goals, mapped out. Rhys's targets first, then the client's own. Each lift goal shows the real
 * sets so far, how far along they are from where they started, and a route at their own rate
 * (never more than 1% a week). Weight goals stay on Rhys's roadmap, not here.
 */
export function GoalsView({ today, rhys, mine, lifts, plannedPerWeek, phases, hydrated, onPropose, onWithdraw, live = false, protoBar }: GoalsViewProps) {
  const [adding, setAdding] = useState(false);
  const toast = useToast();
  if (!hydrated) return <ClientShell active="more" live={live}><div style={{ minHeight: 600 }} /></ClientShell>;

  return (
    <GoalsCtx.Provider value={{ today, lifts, plannedPerWeek, phases }}>
    <ClientShell active="more" live={live}>
      {protoBar}
      <PageHeader back={backTo("more", !!live)} eyebrow="Goals" title="Where you're heading" lede="Each one is mapped from your own sets, at a rate you can keep up. Rhys agrees them with you." />

      <section className="section" aria-label="Rhys's targets">
        <div className="sec-head"><span className="label">From Rhys</span></div>
        {rhys.map((g) => <GoalCard key={g.id} g={g} />)}
        {rhys.length === 0 && <Empty>Rhys hasn&apos;t set you a target yet. When there is one, you&apos;ll see the route to it here.</Empty>}
      </section>

      <div className="sec-gap" />
      <section className="section" aria-label="Your goals">
        <div className="sec-head"><span className="label">Yours</span></div>
        {mine.map((g) => <GoalCard key={g.id} g={g} onRemove={g.status === "proposed" ? async () => { const err = await onWithdraw(g); toast({ title: err ?? "Taken back" }); } : undefined} />)}
        {mine.length === 0 && <Empty>Nothing of your own yet. Suggest one below and Rhys will agree it with you.</Empty>}
        <AnimatePresence initial={false}>
          {adding ? (
            <motion.div key="f" initial={{ opacity: 0, scale: ui.enterScale }} animate={{ opacity: 1, scale: 1, transition: tween.popover.in }} exit={{ opacity: 0, transition: tween.popover.out }} style={{ marginTop: 12, transformOrigin: "top center" }}>
              <AddGoal onPropose={onPropose} onDone={() => setAdding(false)} />
            </motion.div>
          ) : (
            <motion.div key="b" initial={{ opacity: 0 }} animate={{ opacity: 1, transition: tween.micro.in }} style={{ marginTop: 12 }}>
              <button className="btn btn-line" style={{ width: "100%" }} onClick={() => setAdding(true)}>Add a goal</button>
            </motion.div>
          )}
        </AnimatePresence>
        <p className="t-xs dim" style={{ marginTop: 10 }}>Bodyweight goals live on your roadmap, set with Rhys.</p>
      </section>
      <div className="sec-gap" />
    </ClientShell>
    </GoalsCtx.Provider>
  );
}

function GoalCard({ g, onRemove }: { g: ClientGoal; onRemove?: () => void }) {
  const st = STATUS[g.status];
  return (
    <article className="gl-card" aria-label={g.title}>
      <div className="gl-head">
        <h3>{g.title}</h3>
        <span className={`xx-tag ${st.cls}`}>{st.text}</span>
      </div>
      {/* agreed with Rhys: the joined line, still (it only draws in on Rhys's own tap, on his side) */}
      {g.status === "agreed" && <MeetLine play={false} className="gl-meet" />}
      {g.why && <p className="gl-why">Why: <b>{g.why}</b></p>}
      {g.kind === "lift" && <LiftBody g={g} />}
      {g.kind === "consistency" && g.perWeek && <ConsistencyBody perWeek={g.perWeek} />}
      {g.kind === "event" && g.by && <EventBody by={g.by} />}
      {g.kind === "other" && g.by && <p className="gl-note">By {fmtDate(g.by)}.</p>}
      {g.rhysNote && g.status !== "rhys" && <div className="gl-rhys"><b>Rhys:</b> {g.rhysNote}</div>}
      {g.rhysNote && g.status === "rhys" && <p className="gl-note">{g.rhysNote}.</p>}
      {g.status === "proposed" && <p className="gl-note">Rhys will look at this and agree it or tweak it with you.{onRemove && <> <button className="xx-link" onClick={onRemove}>Take it back</button></>}</p>}
    </article>
  );
}

function ConsistencyBody({ perWeek }: { perWeek: number }) {
  const { plannedPerWeek } = useContext(GoalsCtx);
  return <p className="gl-note">{plannedPerWeek > 0 ? mapConsistencyGoal(perWeek, plannedPerWeek).text : `${perWeek} planned sessions a week. Rest days never count against it.`}</p>;
}

function LiftBody({ g }: { g: ClientGoal }) {
  const { today: TODAY, lifts } = useContext(GoalsCtx);
  const h = g.exerciseId ? lifts[g.exerciseId] : undefined;
  if (!h || !h.points.length || !g.targetKg || !g.reps) return <p className="gl-note">Once you&apos;ve logged a few sets of this, the route shows here.</p>;
  const m = mapLiftGoal(h.points, g.targetKg, g.reps, TODAY, g.by);
  if (!m) return null;
  const since = strengthSinceStart(h, TODAY);
  const analogy = since ? liftAnalogy(since.changeKg) : null;
  const pct = Math.round(m.journey * 100);
  const steps = goalSteps(h.points, g.targetKg, g.reps);
  return (
    <>
      <div className="gl-pct">
        <span className={`n num${m.hit || pct >= 90 ? " near" : ""}`}>{m.hit ? "Done" : `${pct}%`}</span>
        <span className="k">{m.hit ? "You've hit it. Rhys will set the next one." : "of the way there from where you started"}</span>
      </div>
      {!m.hit && <ProgressBar value={m.journey} max={1} label={`${g.title}: ${pct}% of the way`} />}
      {!m.hit && steps.length > 0 && (
        <ol className="gl-ticks" aria-label="Steps on the way">
          {steps.map((x) => (
            <li key={x.pct} className={x.passed ? "on" : ""}>
              <span className="bx"><DrawnCheck done={!!x.passed} size={14} stroke={3} /></span>
              <span><span className="t">{x.label}</span><span className="num"> · {fmtKg(x.loadKg)} × {x.reps}</span></span>
              <span className="w">{x.passed ? `Passed ${fmtShort(x.passed.date)}` : "To come"}</span>
            </li>
          ))}
        </ol>
      )}
      <GoalChartToggle points={h.points} targetKg={g.targetKg} reps={g.reps} map={m} today={TODAY} label={g.title} />
      {analogy && <p className="gl-note">{analogy}</p>}
      {!m.hit && (
        <>
          <ol className="gl-steps" aria-label="Route">
            {m.milestones.map((s, i) => (
              <li key={s.date} className={i === m.milestones.length - 1 ? "last" : ""}>
                <span>{i === m.milestones.length - 1 ? fmtDate(s.date) : fmtShort(s.date)}</span>
                <span className="num">{fmtKg(s.loadKg)} × {s.reps}</span>
              </li>
            ))}
          </ol>
          <p className="gl-note">
            {m.rateFrom === "trend"
              ? `At ${(m.rate * 100).toFixed(1)}% a week, your own rate over the last six months${m.rate >= 0.01 ? " (capped at 1%)" : ""}. Steady weeks get you there; a quiet one doesn't undo it.`
              : "Not enough recent sets to work out your own rate, so this uses a steady 0.5% a week. It firms up as you log."}
          </p>
          {m.stretch && g.by && <div className="gl-stretch">You said {fmtDate(g.by)}. That&apos;s quicker than your rate suggests, so treat it as a stretch. Rhys can talk it through.</div>}
        </>
      )}
    </>
  );
}

function EventBody({ by }: { by: string }) {
  const { today: TODAY, phases } = useContext(GoalsCtx);
  const ev = mapEventGoal(by, TODAY, phases);
  return (
    <>
      <div className="gl-pct"><span className="n num">{ev.weeks}</span><span className="k">weeks to go · {fmtDate(by)}</span></div>
      {ev.phases.length > 0 && (
        <>
          <div className="gl-phases" aria-label="Phases between now and then">{ev.phases.map((p) => <span key={p.title + p.from} title={p.title}>{p.title}</span>)}</div>
          <p className="gl-note">Your roadmap between now and then. Each phase does a job on the way.</p>
        </>
      )}
      {ev.tooSoon && <p className="gl-note">Under a month. Rhys will help you make the most of it.</p>}
    </>
  );
}

function AddGoal({ onPropose, onDone }: { onPropose: (g: NewGoal) => Promise<string | null>; onDone: () => void }) {
  const { today: TODAY, lifts: all, plannedPerWeek } = useContext(GoalsCtx);
  const { emit } = useFeedback();
  const toast = useToast();
  const lifts = Object.values(all).filter((l) => l.points.length > 0).sort((a, b) => a.name.localeCompare(b.name));
  const nextStep = (id: string) => {
    const last = all[id]?.points.at(-1);
    return last ? { kg: String(Math.round((last.loadKg + 2.5) * 2) / 2), reps: String(last.reps) } : { kg: "", reps: "8" };
  };
  const planned = plannedPerWeek > 0 ? plannedPerWeek : 7;
  const [kind, setKind] = useState<GoalKind>(lifts.length ? "lift" : "consistency");
  const [title, setTitle] = useState("");
  const [why, setWhy] = useState("");
  const [exerciseId, setExerciseId] = useState(lifts[0]?.exerciseId ?? "");
  const [kg, setKg] = useState(() => nextStep(lifts[0]?.exerciseId ?? "").kg);
  const [reps, setReps] = useState(() => nextStep(lifts[0]?.exerciseId ?? "").reps);
  const [perWeek, setPerWeek] = useState(Math.min(planned, 4));
  const [by, setBy] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const sub = useSubmitState({ isOk: (r) => !r });
  const busy = sub.busy;
  const pickLift = (id: string) => { setExerciseId(id); const n = nextStep(id); setKg(n.kg); setReps(n.reps); };
  const draft = { kind, title: kind === "lift" ? `${lifts.find((l) => l.exerciseId === exerciseId)?.name ?? "Lift"} ${kg}kg for ${reps}` : title.trim(), exerciseId: kind === "lift" ? exerciseId || undefined : undefined, targetKg: kind === "lift" ? Number(kg) : undefined, reps: kind === "lift" ? Number(reps) : undefined, perWeek: kind === "consistency" ? perWeek : undefined, by: by || undefined };
  const preview = kind === "lift" && draft.targetKg && draft.reps ? mapLiftGoal(all[exerciseId]?.points ?? [], draft.targetKg, draft.reps, TODAY, draft.by) : null;
  const cons = kind === "consistency" && plannedPerWeek > 0 ? mapConsistencyGoal(perWeek, plannedPerWeek) : null;

  const send = async () => {
    if (busy) return;
    if (kind === "lift" && !lifts.length) { sub.show(false); setErrors(["Log a few sets first, then pick the lift here."]); return; }
    const probs = goalProblems(draft, TODAY);
    if (probs.length) { emit("warning"); sub.show(false); setErrors(probs); return; }
    const g: NewGoal = { ...draft, perWeek: cons ? cons.perWeek : draft.perWeek, why: why.trim() || undefined };
    emit("confirm");
    const err = await sub.run(() => onPropose(g).catch(() => "Check your signal and try again."));
    if (err === undefined) return;
    if (err) { setErrors([err]); return; }
    toast({ title: "Sent to Rhys", body: "It's on your goals now. Rhys will agree it or tweak it with you." });
    // let the green "Sent" be seen before the form goes
    window.setTimeout(onDone, submitTok.seeMs);
  };

  return (
    <div className="gl-card xx-form" role="group" aria-label="New goal">
      <div className="xx-f">
        <span id="gl-kind">What kind</span>
        <div className="xx-chips" role="radiogroup" aria-labelledby="gl-kind">
          {KINDS.map((k) => <button key={k.id} className="xx-chip" role="radio" aria-checked={k.id === kind} onClick={() => { emit("selection"); setKind(k.id); setErrors([]); }}>{k.label}</button>)}
        </div>
      </div>
      {kind === "lift" && !lifts.length && <p className="gl-note">Once you&apos;ve logged a few sets, you can pick a lift here.</p>}
      {kind === "lift" && lifts.length > 0 && (
        <>
          <label className="xx-f"><span>Lift</span>
            <select value={exerciseId} onChange={(e) => pickLift(e.target.value)}>{lifts.map((l) => <option key={l.exerciseId} value={l.exerciseId}>{l.name}</option>)}</select>
          </label>
          <div className="xx-row">
            <label className="xx-f"><span>Weight (kg)</span><input inputMode="decimal" value={kg} onChange={(e) => setKg(e.target.value.replace(/[^\d.]/g, ""))} /></label>
            <label className="xx-f"><span>Reps</span><input inputMode="numeric" value={reps} onChange={(e) => setReps(e.target.value.replace(/\D/g, ""))} /></label>
          </div>
        </>
      )}
      {kind === "consistency" && (
        <label className="xx-f"><span>Sessions a week</span>
          <select value={perWeek} onChange={(e) => setPerWeek(Number(e.target.value))}>{Array.from({ length: planned }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}</select>
        </label>
      )}
      {kind !== "lift" && <label className="xx-f"><span>In your words</span><input value={title} maxLength={60} placeholder={kind === "event" ? "Like 'Feel good at the wedding'" : kind === "consistency" ? "Like 'Every planned session in January'" : "Like 'Do a pull-up'"} onChange={(e) => setTitle(e.target.value)} /></label>}
      {(kind === "event" || kind === "other" || kind === "lift") && (
        <label className="xx-f"><span>{kind === "event" ? "When is it" : "By when (optional)"}</span><input type="date" value={by} min={TODAY} onChange={(e) => setBy(e.target.value)} /></label>
      )}
      <label className="xx-f"><span>Why does it matter to you?</span><textarea value={why} maxLength={160} placeholder="Optional. It's for you, and Rhys." onChange={(e) => setWhy(e.target.value)} /></label>
      {preview && !preview.hit && <div className="gl-stretch" aria-live="polite">At your rate, about <b>{fmtDate(preview.realisticBy)}</b>{preview.stretch ? ". Sooner than the date you picked, so it'd be a stretch." : "."}</div>}
      {preview?.hit && <div className="gl-stretch" aria-live="polite">You&apos;ve already done that. Aim a bit higher?</div>}
      {cons && !cons.ok && <div className="gl-stretch" aria-live="polite">{cons.text}</div>}
      {errors.length > 0 && <div role="alert">{errors.map((e) => <p key={e} className="xx-err">{e}</p>)}</div>}
      <div className="st-go" style={{ display: "flex", gap: 12, alignItems: "center" }}>
        <SubmitButton type="button" className="btn btn-accent btn-lg" phase={sub.phase} haptic={null} onClick={() => void send()} busyLabel="Sending…" doneLabel="Sent">Send to Rhys</SubmitButton>
        <button className="xx-link" onClick={onDone}>Cancel</button>
      </div>
    </div>
  );
}
