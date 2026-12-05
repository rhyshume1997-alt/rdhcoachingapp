"use client";

import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { ClientShell, ProtoBar } from "./ClientShell";
import { GoalChart } from "./GoalChart";
import "./extras.css";
import { Wordmark } from "@/components/brand/Wordmark";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { Pressable, ProgressBar } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useToast } from "@/components/feedback/Toast";
import { spring } from "@/lib/motion/tokens";
import { goalProblems, liftAnalogy, mapConsistencyGoal, mapEventGoal, mapLiftGoal, type ClientGoal, type GoalKind } from "@/domain/engagement/goals";
import { strengthSinceStart } from "@/domain/engagement/progress";
import { fmtKg } from "@/domain/training/records";
import { TODAY } from "@/prototype/fixtures";
import { GOALS, LIFT_HISTORY } from "@/prototype/from-rhys";
import { ROADMAPS } from "@/prototype/plans";
import { useExtras } from "@/prototype/extras-store";
import { DEMO_CLIENT_ID } from "@/prototype/setup-store";
import { logActivity } from "@/prototype/activity-store";

const ME = DEMO_CLIENT_ID;
/** Jamie's programme has 4 sessions a week. Phase 1 reads it from the assigned programme. */
const PLANNED_PER_WEEK = 4;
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
export function GoalsPage() {
  const [x, setX, hydrated] = useExtras();
  const [adding, setAdding] = useState(false);
  if (!hydrated) return <ClientShell active="progress"><div style={{ minHeight: 600 }} /></ClientShell>;
  const mine = x.goals.filter((g) => g.clientId === ME);
  const rhys: ClientGoal[] = GOALS.map((g) => ({ id: g.id, clientId: ME, kind: "lift", title: g.label, exerciseId: g.exerciseId, targetKg: g.targetKg, reps: g.reps, status: "rhys", rhysNote: g.note, createdAt: TODAY }));

  return (
    <ClientShell active="progress">
      <ProtoBar items={[{ href: "/client/progress", label: "← Progress" }, { href: "/coach/goals", label: "Rhys's side →" }]} />
      <header className="app-top">
        <Wordmark height={20} />
        <div className="right"><ThemeToggle compact /></div>
      </header>
      <section className="section" style={{ paddingBottom: 14 }}>
        <div className="label accent">Goals</div>
        <h1 className="d-xl" style={{ margin: "8px 0 0" }}>Where you&apos;re heading</h1>
        <p className="t-s muted" style={{ margin: "6px 0 0" }}>Each one is mapped from your own sets, at a rate you can keep up. Rhys agrees them with you.</p>
      </section>

      <section className="section" aria-label="Rhys's targets">
        <div className="sec-head"><span className="label">From Rhys</span></div>
        {rhys.map((g) => <GoalCard key={g.id} g={g} />)}
      </section>

      <div className="sec-gap" />
      <section className="section" aria-label="Your goals">
        <div className="sec-head"><span className="label">Yours</span></div>
        {mine.map((g) => <GoalCard key={g.id} g={g} onRemove={g.status === "proposed" ? () => setX((s) => ({ ...s, goals: s.goals.filter((y) => y.id !== g.id) })) : undefined} />)}
        {mine.length === 0 && <p className="fr-empty">Nothing of your own yet.</p>}
        <AnimatePresence initial={false}>
          {adding ? (
            <motion.div key="f" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={spring.snap} style={{ marginTop: 12 }}>
              <AddGoal onDone={(g) => { setAdding(false); if (g) setX((s) => ({ ...s, goals: [...s.goals, g] })); }} />
            </motion.div>
          ) : (
            <motion.div key="b" initial={{ opacity: 0 }} animate={{ opacity: 1 }} style={{ marginTop: 12 }}>
              <button className="btn btn-line" style={{ width: "100%" }} onClick={() => setAdding(true)}>Add a goal</button>
            </motion.div>
          )}
        </AnimatePresence>
        <p className="t-xs dim" style={{ marginTop: 10 }}>Bodyweight goals live on your roadmap, set with Rhys.</p>
      </section>
      <div className="sec-gap" />
    </ClientShell>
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
      {g.why && <p className="gl-why">Why: <b>{g.why}</b></p>}
      {g.kind === "lift" && <LiftBody g={g} />}
      {g.kind === "consistency" && g.perWeek && <p className="gl-note">{mapConsistencyGoal(g.perWeek, PLANNED_PER_WEEK).text}</p>}
      {g.kind === "event" && g.by && <EventBody by={g.by} />}
      {g.kind === "other" && g.by && <p className="gl-note">By {fmtDate(g.by)}.</p>}
      {g.rhysNote && g.status !== "rhys" && <div className="gl-rhys"><b>Rhys:</b> {g.rhysNote}</div>}
      {g.rhysNote && g.status === "rhys" && <p className="gl-note">{g.rhysNote}.</p>}
      {g.status === "proposed" && <p className="gl-note">Rhys will look at this and agree it or tweak it with you.{onRemove && <> <button className="xx-link" onClick={onRemove}>Take it back</button></>}</p>}
    </article>
  );
}

function LiftBody({ g }: { g: ClientGoal }) {
  const h = g.exerciseId ? LIFT_HISTORY[g.exerciseId] : undefined;
  if (!h || !g.targetKg || !g.reps) return <p className="gl-note">Once you&apos;ve logged a few sets of this, the route shows here.</p>;
  const m = mapLiftGoal(h.points, g.targetKg, g.reps, TODAY, g.by);
  if (!m) return null;
  const since = strengthSinceStart(h, TODAY);
  const analogy = since ? liftAnalogy(since.changeKg) : null;
  const pct = Math.round(m.journey * 100);
  return (
    <>
      <div className="gl-pct">
        <span className="n num">{m.hit ? "Done" : `${pct}%`}</span>
        <span className="k">{m.hit ? "You've hit it. Rhys will set the next one." : "of the way there from where you started"}</span>
      </div>
      {!m.hit && <ProgressBar value={m.journey} max={1} label={`${g.title}: ${pct}% of the way`} />}
      <GoalChart points={h.points} targetKg={g.targetKg} reps={g.reps} map={m} today={TODAY} label={g.title} />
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
  const phases = (ROADMAPS[ME]?.phases ?? []).map((p) => ({ title: p.title, startsOn: p.startsOn, weeks: p.weeks }));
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

function AddGoal({ onDone }: { onDone: (g: ClientGoal | null) => void }) {
  const { emit } = useFeedback();
  const toast = useToast();
  const [kind, setKind] = useState<GoalKind>("lift");
  const [title, setTitle] = useState("");
  const [why, setWhy] = useState("");
  const [exerciseId, setExerciseId] = useState("ex_seated_db_press");
  const [kg, setKg] = useState("34");
  const [reps, setReps] = useState("10");
  const [perWeek, setPerWeek] = useState(PLANNED_PER_WEEK);
  const [by, setBy] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const lifts = Object.values(LIFT_HISTORY);
  const draft = { kind, title: title.trim() || (kind === "lift" ? `${lifts.find((l) => l.exerciseId === exerciseId)?.name ?? "Lift"} ${kg}kg for ${reps}` : ""), exerciseId: kind === "lift" ? exerciseId : undefined, targetKg: kind === "lift" ? Number(kg) : undefined, reps: kind === "lift" ? Number(reps) : undefined, perWeek: kind === "consistency" ? perWeek : undefined, by: by || undefined };
  const preview = kind === "lift" && draft.targetKg && draft.reps ? mapLiftGoal(LIFT_HISTORY[exerciseId]?.points ?? [], draft.targetKg, draft.reps, TODAY, draft.by) : null;
  const cons = kind === "consistency" ? mapConsistencyGoal(perWeek, PLANNED_PER_WEEK) : null;

  const send = () => {
    const probs = goalProblems(draft, TODAY);
    if (probs.length) { setErrors(probs); return; }
    emit("success");
    const g: ClientGoal = { id: `cg_${Date.now().toString(36)}`, clientId: ME, ...draft, perWeek: cons ? cons.perWeek : draft.perWeek, why: why.trim() || undefined, status: "proposed", createdAt: TODAY };
    toast({ title: "Sent to Rhys", body: "It's on your goals now. Rhys will agree it or tweak it with you." });
    logActivity("You set a goal", g.title);
    onDone(g);
  };

  return (
    <div className="gl-card xx-form" role="group" aria-label="New goal">
      <div className="xx-f">
        <span id="gl-kind">What kind</span>
        <div className="xx-chips" role="radiogroup" aria-labelledby="gl-kind">
          {KINDS.map((k) => <button key={k.id} className="xx-chip" role="radio" aria-checked={k.id === kind} onClick={() => { emit("selection"); setKind(k.id); setErrors([]); }}>{k.label}</button>)}
        </div>
      </div>
      {kind === "lift" && (
        <>
          <label className="xx-f"><span>Lift</span>
            <select value={exerciseId} onChange={(e) => setExerciseId(e.target.value)}>{lifts.map((l) => <option key={l.exerciseId} value={l.exerciseId}>{l.name}</option>)}</select>
          </label>
          <div className="xx-row">
            <label className="xx-f"><span>Weight (kg)</span><input inputMode="decimal" value={kg} onChange={(e) => setKg(e.target.value.replace(/[^\d.]/g, ""))} /></label>
            <label className="xx-f"><span>Reps</span><input inputMode="numeric" value={reps} onChange={(e) => setReps(e.target.value.replace(/\D/g, ""))} /></label>
          </div>
        </>
      )}
      {kind === "consistency" && (
        <label className="xx-f"><span>Sessions a week</span>
          <select value={perWeek} onChange={(e) => setPerWeek(Number(e.target.value))}>{[1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n}</option>)}</select>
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
        <Pressable className="btn btn-accent btn-lg" feedback={null} onClick={send}>Send to Rhys</Pressable>
        <button className="xx-link" onClick={() => onDone(null)}>Cancel</button>
      </div>
    </div>
  );
}
