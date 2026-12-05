"use client";

import { AnimatePresence, motion, useAnimationControls } from "motion/react";
import { useRouter } from "next/navigation";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ClientShell, ProtoBar } from "./ClientShell";
import { I } from "./icons";
import "./workout.css";
import { AnimatedNumber, DrawnCheck, Pressable, ProgressBar, useInterval } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { spring } from "@/lib/motion/tokens";
import { destroyOfflineDB, openOfflineDB, type OfflineSession } from "@/lib/offline/db";
import { completeSet, finishSession, resumeOrStartSession, uncompleteSet, upsertSet } from "@/lib/offline/workout-store";
import { applyToBests, bestsFromHistory, detectRecords, headlineRecord, fmtKg } from "@/domain/training/records";
import { suggestNext } from "@/domain/training/progression";
import type { LoggedSet } from "@/domain/training/types";
import * as F from "@/prototype/fixtures";

import { DEMO_OWNER as OWNER } from "@/prototype/demo";
import { TimeFitPanel, ChangeList, type TimeChoice } from "./TimeFit";
import { DemoPlayer } from "./DemoPlayer";
import { parseDemoUrl } from "@/domain/content/demo";
import { bestBasis, e1rmWithRir, loadForReps, loadTable } from "@/domain/training/load-calc";
import type { SessionPlan } from "@/lib/offline/db";
import { findActiveSession, replanSession, saveExerciseNote, setSessionNotes } from "@/lib/offline/workout-store";

type BasePlan = F.ExercisePlan;
/** A plan as trained today: the prescription, possibly adapted to the time available. */
type Plan = BasePlan & { src: number[] };
interface Ctx { plans: Plan[]; planById: Record<string, Plan>; order: string[] }

const BASE: BasePlan[] = F.workout.exercises as unknown as BasePlan[];
const setId = (exId: string, i: number) => `${exId}#${i}`;
const parseSetId = (id: string) => {
  const [ex, i] = id.split("#");
  return { exId: ex!, i: Number(i) };
};

function buildCtx(plan?: SessionPlan): Ctx {
  const plans: Plan[] = plan
    ? plan.exercises.map((e) => {
        const b = BASE.find((x) => x.ref.id === e.id)!;
        return { ...b, supersetGroup: e.supersetGroup, sets: e.sets.map(({ src: _src, ...rest }) => rest), src: e.sets.map((x) => x.src) };
      })
    : BASE.map((b) => ({ ...b, src: b.sets.map((_, i) => i) }));
  return { plans, planById: Object.fromEntries(plans.map((p) => [p.ref.id, p])), order: logOrder(plans) };
}

function planFromChoice(c: TimeChoice): SessionPlan | undefined {
  if (c.minutes == null || !c.result) return undefined;
  return {
    minutes: c.minutes,
    methods: c.methods,
    changes: c.result.changes,
    estimateSec: c.result.estimateSec,
    exercises: c.result.exercises.map((e) => ({ id: e.id, supersetGroup: e.supersetGroup, sets: e.sets })),
  };
}

function initialSets(plans: Plan[]): LoggedSet[] {
  return plans.flatMap((p) =>
    p.sets.map((presc, i) => ({ id: setId(p.ref.id, i), exerciseId: p.ref.id, setIndex: i, type: presc.type, loadKg: null, reps: null, rir: null, completedAt: null, prescription: presc })),
  );
}

/** Logging order: supersets alternate (4a1, 4b1, 4a2, 4b2...), everything else in sequence. */
function logOrder(plans: Plan[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const p of plans) {
    if (seen.has(p.ref.id)) continue;
    const group = p.supersetGroup ? plans.filter((x) => x.supersetGroup === p.supersetGroup) : [p];
    group.forEach((g) => seen.add(g.ref.id));
    const max = Math.max(...group.map((g) => g.sets.length));
    for (let i = 0; i < max; i++) for (const g of group) if (g.sets[i]) out.push(setId(g.ref.id, i));
  }
  return out;
}

type Why = "add_load" | "add_rep" | "repeat" | "calc" | "derived" | "warmup" | "none";

/** The best recent working set for an exercise (synthetic history), used by the calculator. */
function basisFor(p: BasePlan) {
  return bestBasis(p.last.map((l, i) => ({ loadKg: l.loadKg, reps: l.reps, rir: l.rir ?? p.sets[i]?.rir ?? null, date: p.lastDate })).filter((_, i) => p.sets[i]?.type !== "warmup"));
}

/**
 * The prefilled target for a set. Double progression from the same slot last time when it
 * exists; otherwise the load calculator from the best recent set. Back-offs follow the top set.
 * Technique sets (rest-pause, cluster) show total reps across their mini-sets.
 */
function suggestion(s: LoggedSet, all: LoggedSet[], ctx: Ctx): { loadKg: number; reps: number; why: Why } {
  const p = ctx.planById[s.exerciseId]!;
  const presc = p.sets[s.setIndex]!;
  const last = p.last[p.src[s.setIndex] ?? s.setIndex];
  if (presc.type === "warmup" && last) return { loadKg: last.loadKg, reps: last.reps, why: "warmup" };
  const prog = last ? suggestNext(last, presc, p.ref.incrementKg) : null;
  let reps = prog?.reps ?? last?.reps ?? presc.repsMin;
  let load = prog?.loadKg ?? last?.loadKg ?? 0;
  let why: Why = prog ? prog.reason === "no_history" ? "none" : prog.reason : "none";
  if (!last || load <= 0) {
    const b = basisFor(p);
    if (b) { load = loadForReps(b.e1rm, presc.repsMin, presc.rir ?? 1, p.ref.incrementKg); reps = presc.repsMin; why = "calc"; }
  }
  if (presc.loadDropFromTop) {
    const top = all.find((x) => x.exerciseId === s.exerciseId && x.type === "top");
    const topLoad = top?.loadKg ?? (top ? suggestion(top, all, ctx).loadKg : null);
    if (topLoad) { load = Math.round((topLoad * (1 + presc.loadDropFromTop)) / p.ref.incrementKg) * p.ref.incrementKg; why = "derived"; }
    if (last) reps = Math.min(presc.repsMax, last.reps);
  }
  const t = presc.technique;
  if (t?.kind === "restpause") reps = reps + Math.max(2, Math.round(reps * 0.35)) * t.miniSets;
  if (t?.kind === "cluster") reps = t.clusters * t.repsPerCluster;
  if (p.ref.loading === "bodyweight") load = 0;
  return { loadKg: load, reps, why };
}

const valuesOf = (s: LoggedSet, all: LoggedSet[], ctx: Ctx) => {
  const sg = suggestion(s, all, ctx);
  return { loadKg: s.loadKg ?? sg.loadKg, reps: s.reps ?? sg.reps, enteredLoad: s.loadKg != null, enteredReps: s.reps != null, suggested: sg };
};
const fmtLoad = (kg: number, bw: boolean) => (bw ? (kg > 0 ? `+${kg}` : "BW") : Number.isInteger(kg) ? `${kg}` : kg.toFixed(1).replace(/\.0$/, ""));
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.max(0, s) % 60).padStart(2, "0")}`;

type Field = "load" | "reps";

export function ActiveWorkout() {
  const router = useRouter();
  const { emit, celebrate } = useFeedback();
  const db = useMemo(() => (typeof window === "undefined" ? null : openOfflineDB(OWNER)), []);
  const [session, setSession] = useState<OfflineSession | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [kp, setKp] = useState<{ setId: string; field: Field; buf: string } | null>(null);
  const [toast, setToast] = useState<{ text: string; undoSetId?: string; key: number } | null>(null);
  const [rest, setRest] = useState<{ endsAt: number; total: number } | null>(null);
  const [prSets, setPrSets] = useState<Record<string, string>>({});
  const [info, setInfo] = useState<string | null>(null);
  const [swaps, setSwaps] = useState<Record<string, string>>({});
  const [confirmFinish, setConfirmFinish] = useState(false);
  const [online, setOnline] = useState(true);
  const [setup, setSetup] = useState<null | "new" | "replan">(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [noteFor, setNoteFor] = useState<{ exId: string; text: string } | null>(null);
  const [calcFor, setCalcFor] = useState<string | null>(null);
  const [planSheet, setPlanSheet] = useState(false);
  const [sessionNote, setSessionNote] = useState("");
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // load or create the durable session
  useEffect(() => {
    if (!db) return;
    let alive = true;
    (async () => {
      const saved = await db.notes.toArray();
      if (alive) setNotes(Object.fromEntries(saved.map((n) => [n.exerciseId, n.text])));
      const s = await findActiveSession(db);
      if (!alive) return;
      if (!s) { setSetup("new"); return; }
      const resumed = s.sets.some((x) => x.completedAt);
      setSession(s);
      setSessionNote(s.notes ?? "");
      try {
        const rs = JSON.parse(sessionStorage.getItem(`rdh:rest:${s.id}`) ?? "null");
        if (rs && rs.endsAt > Date.now()) setRest(rs);
        setPrSets(JSON.parse(sessionStorage.getItem(`rdh:prs:${s.id}`) ?? "{}"));
        setSwaps(JSON.parse(localStorage.getItem(`rdh:swaps:${s.id}`) ?? "{}"));
      } catch {
        /* ignore */
      }
      if (resumed) showToast(`Picked up where you left off · ${s.sets.filter((x) => x.completedAt).length} sets saved`);
    })();
    const on = () => setOnline(navigator.onLine);
    on();
    window.addEventListener("online", on);
    window.addEventListener("offline", on);
    return () => {
      alive = false;
      window.removeEventListener("online", on);
      window.removeEventListener("offline", on);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db]);

  useInterval(() => setNow(Date.now()), 1000);

  const restLeft = rest ? Math.ceil((rest.endsAt - now) / 1000) : 0;
  useEffect(() => {
    if (rest && restLeft <= 0) {
      setRest(null);
      emit("confirm");
      if (session) sessionStorage.removeItem(`rdh:rest:${session.id}`);
    }
  }, [restLeft, rest, emit, session]);

  const showToast = useCallback((text: string, undoSetId?: string) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ text, undoSetId, key: Date.now() });
    toastTimer.current = setTimeout(() => setToast(null), undoSetId ? 5000 : 3000);
  }, []);

  const sets = session?.sets ?? [];
  const ctx = useMemo(() => buildCtx(session?.plan), [session?.plan]);
  const { plans, planById, order: ORDER } = ctx;
  const byId = useMemo(() => Object.fromEntries(sets.map((s) => [s.id, s])), [sets]);
  const nextId = ORDER.find((id) => byId[id] && !byId[id]!.completedAt) ?? null;
  const working = sets.filter((s) => s.type !== "warmup");
  const workingDone = working.filter((s) => s.completedAt).length;
  const elapsed = session ? Math.floor((now - new Date(session.startedAt).getTime()) / 1000) : 0;

  const startRest = (sec: number) => {
    if (!session || sec <= 0) return setRest(null);
    const r = { endsAt: Date.now() + sec * 1000, total: sec };
    setRest(r);
    sessionStorage.setItem(`rdh:rest:${session.id}`, JSON.stringify(r));
  };

  const logSet = async (id: string) => {
    if (!db || !session) return;
    const s = byId[id];
    if (!s || s.completedAt) return;
    emit("setComplete"); // synchronous inside the tap, before any await
    const v = valuesOf(s, sets, ctx);
    const done: LoggedSet = { ...s, loadKg: v.loadKg, reps: v.reps, completedAt: new Date().toISOString() };
    const prev = session;
    const optimistic = { ...session, sets: session.sets.map((x) => (x.id === id ? done : x)) };
    setSession(optimistic);
    setKp(null);
    try {
      const saved = await completeSet(db, session.id, id, { loadKg: v.loadKg, reps: v.reps });
      setSession(saved);
    } catch (e) {
      setSession(prev);
      emit("warning");
      showToast(`Couldn't save that set: ${e instanceof Error ? e.message : "unknown error"}`);
      return;
    }
    // personal records against history plus earlier sets today
    const p = planById[s.exerciseId]!;
    if (s.type !== "warmup") {
      let bests = bestsFromHistory(F.history, p.ref);
      for (const x of optimistic.sets) if (x.exerciseId === s.exerciseId && x.completedAt && x.id !== id) bests = applyToBests(bests, x, p.ref);
      const rec = headlineRecord(detectRecords(done, p.ref, bests));
      if (rec) {
        const label = rec.kind === "heaviest" ? "Heaviest ever" : rec.kind === "e1rm" ? "Strongest set" : "Rep record";
        const next = { ...prSets, [id]: label };
        setPrSets(next);
        sessionStorage.setItem(`rdh:prs:${session.id}`, JSON.stringify(next));
        celebrate({
          level: 4,
          eyebrow: `Personal record · ${label}`,
          title: p.ref.name,
          detail: rec.kind === "reps_at_load" && rec.loadKg === 0 ? `${rec.reps} reps · best was ${rec.previous}` : `${fmtKg(done.loadKg ?? 0)} × ${done.reps} · ${rec.kind === "heaviest" ? `best was ${fmtKg(rec.previous ?? 0)}` : rec.kind === "e1rm" ? "your best set yet" : `best was ${rec.previous} reps`}`,
        });
      }
    }
    // rest: skip between superset partners
    const nextAfter = ORDER[ORDER.indexOf(id) + 1];
    const partner = nextAfter && p.supersetGroup && planById[parseSetId(nextAfter).exId]?.supersetGroup === p.supersetGroup && parseSetId(nextAfter).exId !== s.exerciseId;
    startRest(partner ? 0 : s.prescription?.restSeconds ?? 90);
    showToast(`Set logged · ${fmtLoad(v.loadKg, p.ref.loading === "bodyweight")}${p.ref.loading === "bodyweight" ? "" : "kg"} × ${v.reps}`, id);
  };

  const startWith = async (c: TimeChoice) => {
    if (!db) return;
    const plan = planFromChoice(c);
    const fresh = initialSets(buildCtx(plan).plans);
    if (setup === "replan" && session) {
      try {
        const saved = await replanSession(db, session.id, plan, fresh);
        setSession(saved);
      } catch (e) {
        emit("warning");
        showToast(e instanceof Error ? e.message : "Couldn't change the plan");
      }
    } else {
      const r = await resumeOrStartSession(db, { ownerKey: OWNER, workoutId: F.workout.id, prescriptionVersion: F.workout.version, title: F.workout.title, sets: fresh, plan });
      setSession(r.session);
    }
    setSetup(null);
    window.scrollTo({ top: 0 });
    if (plan) showToast(`${plan.minutes}-min version · ${plan.changes.length} change${plan.changes.length === 1 ? "" : "s"}`);
  };

  const saveNote = async (exId: string, text: string) => {
    if (!db) return;
    const clean = await saveExerciseNote(db, exId, text);
    setNotes((n) => { const { [exId]: _, ...rest } = n; return clean ? { ...rest, [exId]: clean } : rest; });
    setNoteFor(null);
    showToast(clean ? "Note saved. You'll see it next time too." : "Note removed");
  };

  const saveSessionNote = async () => {
    if (!db || !session || sessionNote === (session.notes ?? "")) return;
    const saved = await setSessionNotes(db, session.id, sessionNote.trim().slice(0, 1000));
    setSession(saved);
  };

  /** Calculator "use": fills the next open working set of the exercise. The client can still edit it. */
  const applyCalc = async (exId: string, loadKg: number, reps: number) => {
    if (!db || !session) return;
    const target = ORDER.map((id) => byId[id]!).find((x) => x && x.exerciseId === exId && !x.completedAt && x.type !== "warmup");
    if (!target) return;
    emit("confirm");
    const next: LoggedSet = { ...target, loadKg, reps };
    setSession({ ...session, sets: session.sets.map((x) => (x.id === target.id ? next : x)) });
    setSession(await upsertSet(db, session.id, next));
    setCalcFor(null);
    showToast(`${labelFor(target)} set to ${loadKg}kg × ${reps}`);
  };

  const resetToSuggestion = async (id: string) => {
    if (!db || !session) return;
    emit("confirm");
    const next: LoggedSet = { ...byId[id]!, loadKg: null, reps: null };
    setSession(await upsertSet(db, session.id, next));
    setKp(null);
  };

  const undo = async (id: string) => {
    if (!db || !session) return;
    emit("confirm");
    const saved = await uncompleteSet(db, session.id, id);
    setSession(saved);
    setRest(null);
    const { [id]: _, ...rest } = prSets;
    setPrSets(rest);
    sessionStorage.setItem(`rdh:prs:${session.id}`, JSON.stringify(rest));
    showToast("Set un-logged. Values kept.");
  };

  const commitField = async (id: string, field: Field, raw: string) => {
    if (!db || !session || raw === "") return;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0) return;
    const s = byId[id]!;
    const next: LoggedSet = field === "load" ? { ...s, loadKg: n } : { ...s, reps: Math.round(n) };
    setSession({ ...session, sets: session.sets.map((x) => (x.id === id ? next : x)) });
    const saved = await upsertSet(db, session.id, next);
    setSession(saved);
  };

  const finish = async () => {
    if (!db || !session) return;
    if (!confirmFinish && workingDone < working.length) {
      setConfirmFinish(true);
      emit("selection");
      setTimeout(() => setConfirmFinish(false), 4000);
      return;
    }
    emit("success");
    await finishSession(db, session.id);
    router.push(`/client/workout/complete?s=${session.id}`);
  };

  const reset = async () => {
    await destroyOfflineDB(OWNER);
    sessionStorage.clear();
    location.reload();
  };

  const fitBase = useMemo(() => F.fitBase(), []);
  const nextSet = nextId ? byId[nextId] : null;
  const nextPlan = nextSet ? planById[nextSet.exerciseId] : null;
  const nextVals = nextSet ? valuesOf(nextSet, sets, ctx) : null;

  const proto = (
    <>
      <ProtoBar items={[{ href: "/client", label: "← Today" }, { href: "/client/workout/complete", label: "Completion (demo data) →" }, { href: "/client/check-in", label: "Check-in →" }, { href: "/coach", label: "Coach workspace →" }]} />
      <button onClick={reset} className="proto-reset" style={{ position: "fixed", left: 12, bottom: 12, zIndex: 100, fontSize: 12, color: "var(--dim)", border: "1px solid var(--line)", padding: "7px 10px", borderRadius: 4 }}>
        Reset demo workout
      </button>
    </>
  );

  if (setup) {
    return (
      <ClientShell active="train" hideTabs>
        {proto}
        <TimeFitPanel
          base={fitBase}
          allowed={F.timeFit.allowed}
          minMinutes={F.timeFit.minMinutes}
          title={F.workout.title}
          subtitle={F.workout.subtitle}
          initial={setup === "replan" && session?.plan ? { minutes: session.plan.minutes, methods: session.plan.methods } : undefined}
          onStart={startWith}
          onCancel={setup === "replan" ? () => setSetup(null) : () => router.push("/client")}
          startLabel={setup === "replan" ? "Use this version" : "Start workout"}
        />
      </ClientShell>
    );
  }
  if (!session) return <ClientShell active="train" hideTabs>{proto}</ClientShell>;
  const locked = sets.some((x) => x.completedAt);

  return (
    <ClientShell active="train" hideTabs>
      {proto}

      <div className="wk">
        <header className="wk-top">
          <div className="wk-top-row">
            <Pressable className="icon-btn" aria-label="Back to today (your session keeps running)" onClick={() => router.push("/client")} size="small">
              <I.close />
            </Pressable>
            <div className="wk-title">
              <div className="d-s">{F.workout.title} · {F.workout.subtitle}</div>
              <div className="clock num">
                <span aria-label="Elapsed time">{mmss(elapsed)}</span>
                {session.plan ? (
                  <> · <button className="ver" onClick={() => { emit("selection"); setPlanSheet(true); }}>{session.plan.minutes}-min version</button></>
                ) : !locked ? (
                  <> · <button className="ver" onClick={() => { emit("selection"); setSetup("replan"); }}><I.clock size={13} /> Short on time?</button></>
                ) : null}
              </div>
            </div>
            <Pressable className="wk-finish" onClick={finish} style={confirmFinish ? { background: "var(--accent)", color: "var(--on-accent)", borderColor: "var(--accent)" } : undefined} feedback={null}>
              {confirmFinish ? `Finish? ${working.length - workingDone} left` : "Finish"}
            </Pressable>
          </div>
          <div className="wk-prog">
            <ProgressBar value={workingDone} max={working.length || 1} height={3} label="Working sets completed" />
          </div>
        </header>

        <div className="wk-status">
          <span className="sv"><I.device /> {online ? "Saved on this device" : "Offline · still saving on this device"}</span>
          <span className="num"><AnimatedNumber value={workingDone} durationS={0.3} /> / {working.length} working sets</span>
        </div>

        {renderExercises()}

        <section className="wk-notes">
          <label className="label" htmlFor="wk-notes">Notes for this workout</label>
          <textarea id="wk-notes" value={sessionNote} onChange={(e) => setSessionNote(e.target.value)} onBlur={saveSessionNote} rows={3} maxLength={1000} placeholder="How it felt, anything you want Rhys to see…" />
          <div className="t-xs dim">Saved on this device and sent with your session.</div>
        </section>
      </div>

      {/* bottom dock: rest timer + next set */}
      <div className="dock">
        <AnimatePresence>
          {toast && (
            <motion.div key={toast.key} className="toast" role="status" initial={{ opacity: 0, y: 12, x: "-50%" }} animate={{ opacity: 1, y: 0, x: "-50%" }} exit={{ opacity: 0, y: 8, x: "-50%" }} transition={spring.snap}>
              {toast.text}
              {toast.undoSetId && (
                <button onClick={() => { const id = toast.undoSetId!; setToast(null); void undo(id); }}>
                  <I.undo /> Undo
                </button>
              )}
            </motion.div>
          )}
        </AnimatePresence>
        <AnimatePresence initial={false}>
          {rest && restLeft > 0 && (
            <motion.div className="rest" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={spring.snap}>
              <div>
                <div className="rl">Rest</div>
                <div className="rv num" aria-live="off">{mmss(restLeft)}</div>
              </div>
              <div />
              <div className="rb">
                <button onClick={() => { emit("selection"); setRest({ ...rest, endsAt: rest.endsAt - 15000 }); }}>−15</button>
                <button onClick={() => { emit("selection"); setRest({ ...rest, endsAt: rest.endsAt + 15000, total: rest.total + 15 }); }}>+15</button>
                <button onClick={() => { emit("selection"); setRest(null); }}>Skip</button>
              </div>
              <div className="rest-bar"><motion.div animate={{ scaleX: Math.max(0, restLeft / rest.total) }} transition={{ duration: 1, ease: "linear" }} /></div>
            </motion.div>
          )}
        </AnimatePresence>
        {nextSet && nextPlan && nextVals ? (
          <div className="dock-next">
            <div style={{ minWidth: 0 }}>
              <div className="nx-l">Next · {labelFor(nextSet)} {nextSet.type === "warmup" ? "warm-up" : ""}</div>
              <div className="nx-t">{swaps[nextPlan.ref.id] ?? nextPlan.ref.name}</div>
              <div className="nx-v num">
                {fmtLoad(nextVals.loadKg, nextPlan.ref.loading === "bodyweight")}
                {nextPlan.ref.loading === "bodyweight" ? "" : <span style={{ fontSize: 18 }}>kg</span>} × {nextVals.reps}
              </div>
            </div>
            <Pressable className="btn btn-accent log-btn" size="large" feedback={null} onClick={() => logSet(nextSet.id)} aria-label={`Log ${labelFor(nextSet)} set: ${nextVals.loadKg} kilograms for ${nextVals.reps} reps`}>
              <DrawnCheck done size={20} stroke={3} /> Log set
            </Pressable>
          </div>
        ) : (
          <Pressable className="btn btn-accent btn-lg btn-block" onClick={finish} feedback={null}>
            Finish session <I.arrow />
          </Pressable>
        )}
      </div>


      <AnimatePresence>{kp && renderKeypad()}</AnimatePresence>
      <AnimatePresence>{info && renderInfo(info)}</AnimatePresence>
      <AnimatePresence>{calcFor && renderCalc(calcFor)}</AnimatePresence>
      <AnimatePresence>{noteFor && renderNote()}</AnimatePresence>
      <AnimatePresence>{planSheet && session.plan && renderPlan(session.plan)}</AnimatePresence>
    </ClientShell>
  );

  function labelFor(s: LoggedSet) {
    const p = planById[s.exerciseId]!;
    if (s.type === "warmup") return `W${s.setIndex + 1}`;
    if (s.type === "top") return "Top set";
    if (s.type === "backoff") return "Back-off";
    if (s.type === "restpause") return "Rest-pause";
    if (s.type === "cluster") return "Cluster";
    const workingIdx = p.sets.slice(0, s.setIndex + 1).filter((x) => x.type !== "warmup").length;
    return `Set ${workingIdx}`;
  }

  function renderExercises() {
    let n = 0;
    const blocks: React.ReactNode[] = [];
    const doneGroups = new Set<string>();
    for (const p of plans) {
      if (p.supersetGroup) {
        if (doneGroups.has(p.supersetGroup)) continue;
        doneGroups.add(p.supersetGroup);
        const group = plans.filter((x) => x.supersetGroup === p.supersetGroup);
        blocks.push(
          <div className="ss ex" key={`ss-${p.supersetGroup}`} style={{ paddingTop: 0 }}>
            <div className="ss-label"><span className="chip accent">Superset {p.supersetGroup}</span><span className="t-xs dim">Alternate sets, rest after both</span></div>
            {group.map((g, gi) => renderExercise(g, `${++n}${"ab"[gi]}`, true))}
          </div>,
        );
      } else blocks.push(<div className="ex" key={p.ref.id}>{renderExercise(p, String(++n).padStart(2, "0"), false)}</div>);
    }
    return blocks;
  }

  function renderExercise(p: Plan, num: string, inSuperset: boolean) {
    const exSets = sets.filter((s) => s.exerciseId === p.ref.id);
    const bw = p.ref.loading === "bodyweight";
    return (
      <div key={p.ref.id} style={inSuperset ? { paddingTop: 18 } : undefined}>
        <div className="ex-head">
          <div className="ex-n">{num.toUpperCase()}</div>
          <div>
            <div className="ex-name">{swaps[p.ref.id] ?? p.ref.name}</div>
            <div className="ex-sub">{swaps[p.ref.id] ? `Swapped from ${p.ref.name} · ` : ""}{p.ref.muscles} · {loadingNote(p)}</div>
          </div>
          <Pressable className="ex-more" aria-label={`${p.ref.name}: cues, demo and swaps`} onClick={() => setInfo(p.ref.id)} size="small"><I.info /></Pressable>
        </div>
        <ul className="ex-cues" aria-label={`How to do ${p.ref.name}`}>{p.ref.cues.map((c) => <li key={c}>{c}</li>)}</ul>
        <div className="ex-tools">
          <button onClick={() => { emit("selection"); setInfo(p.ref.id); }}><I.play size={12} /> {!p.ref.demo ? "How to" : parseDemoUrl(p.ref.demo.url)?.kind === "link" ? "Guide" : "Demo"}</button>
          <button onClick={() => { emit("selection"); setCalcFor(p.ref.id); }}><I.calc size={15} /> Calculator</button>
          <button onClick={() => { emit("selection"); setNoteFor({ exId: p.ref.id, text: notes[p.ref.id] ?? "" }); }}><I.note size={15} /> {notes[p.ref.id] ? "Edit note" : "Add note"}</button>
        </div>
        {notes[p.ref.id] && (
          <button className="ex-mynote" onClick={() => setNoteFor({ exId: p.ref.id, text: notes[p.ref.id]! })}><b>Your note</b> {notes[p.ref.id]}</button>
        )}
        {p.note && (
          <div className="ex-cue"><span className="rule-accent" /><span><b>Rhys:</b> {p.note}</span></div>
        )}
        {renderAim(p, exSets)}
        <div className="sets" role="table" aria-label={`${p.ref.name} sets`}>
          <div className="set-h" role="row"><span>Set</span><span>Last time</span><span>{bw ? "+kg" : "kg"}</span><span>Reps</span><span>RIR</span><span /></div>
          {exSets.map((s) => {
            const v = valuesOf(s, sets, ctx);
            const last = p.last[p.src[s.setIndex] ?? s.setIndex];
            const isNext = s.id === nextId;
            const done = !!s.completedAt;
            return (
              <Fragment key={s.id}>
              <SetRow done={done} isNext={isNext}>
                <span className={`st ${s.type}`}>{s.type === "top" ? "TOP" : s.type === "backoff" ? "B/O" : s.type === "warmup" ? `W${s.setIndex + 1}` : s.type === "amrap" ? "MAX" : s.type === "restpause" ? "RP" : s.type === "cluster" ? "CL" : labelFor(s).replace("Set ", "")}</span>
                <span className="prev num">{s.prescription?.technique ? techShort(s) : last ? `${fmtLoad(last.loadKg, bw)} × ${last.reps}` : "—"}</span>
                <button className={`cell num ${v.enteredLoad ? "entered" : "suggested"} ${kp?.setId === s.id && kp.field === "load" ? "active" : ""}`} onClick={() => { emit("selection"); setKp({ setId: s.id, field: "load", buf: "" }); }} aria-label={`Load, ${v.loadKg} kilograms${v.enteredLoad ? "" : " suggested"}`}>
                  {fmtLoad(v.loadKg, bw)}
                </button>
                <button className={`cell num ${v.enteredReps ? "entered" : "suggested"} ${kp?.setId === s.id && kp.field === "reps" ? "active" : ""}`} onClick={() => { emit("selection"); setKp({ setId: s.id, field: "reps", buf: "" }); }} aria-label={`Reps, ${v.reps}${v.enteredReps ? "" : " suggested"}`}>
                  {v.reps}
                </button>
                {prSets[s.id] ? <motion.span className="pr-tag" initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={spring.reward} title={prSets[s.id]}>PR</motion.span> : <span className="cell rir num">{s.prescription?.rir ?? "–"}</span>}
                <Pressable className="tick" size="small" feedback={null} aria-pressed={done} aria-label={done ? "Undo set" : "Log set with these values"} onClick={() => (done ? undo(s.id) : logSet(s.id))}>
                  <DrawnCheck done={done} size={20} stroke={3} />
                </Pressable>
              </SetRow>
              {s.prescription?.technique && <div className="tech-hint">{techHint(s.prescription.technique, s.prescription.rir)}</div>}
              </Fragment>
            );
          })}
        </div>
      </div>
    );
  }

  function renderKeypad() {
    if (!kp) return null;
    const s = byId[kp.setId]!;
    const p = planById[s.exerciseId]!;
    const v = valuesOf(s, sets, ctx);
    const bw = p.ref.loading === "bodyweight";
    const shown = (f: Field) => (kp.field === f && kp.buf !== "" ? kp.buf : f === "load" ? fmtLoad(v.loadKg, bw) : String(v.reps));
    const press = (k: string) => {
      emit("selection");
      setKp((prev) => {
        if (!prev) return prev;
        let b = prev.buf;
        if (k === "del") b = b.slice(0, -1);
        else if (k === ".") b = prev.field === "reps" || b.includes(".") ? b : (b || "0") + ".";
        else b = (b + k).slice(0, 6);
        return { ...prev, buf: b };
      });
    };
    const step = (dir: 1 | -1) => {
      emit("selection");
      const base = kp.buf !== "" ? Number(kp.buf) : kp.field === "load" ? v.loadKg : v.reps;
      const inc = kp.field === "load" ? p.ref.incrementKg : 1;
      const nv = Math.max(0, Math.round((base + dir * inc) * 100) / 100);
      setKp({ ...kp, buf: String(nv) });
    };
    const next = async () => {
      emit("confirm");
      await commitField(kp.setId, kp.field, kp.buf);
      if (kp.field === "load") setKp({ setId: kp.setId, field: "reps", buf: "" });
      else setKp(null);
    };
    const switchTo = async (f: Field) => {
      if (f === kp.field) return;
      emit("selection");
      await commitField(kp.setId, kp.field, kp.buf);
      setKp({ setId: kp.setId, field: f, buf: "" });
    };
    return (
      <>
        <motion.div className="scrim" key="scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={async () => { await commitField(kp.setId, kp.field, kp.buf); setKp(null); }} />
        <motion.div
          className="sheet"
          key="sheet"
          role="dialog"
          aria-label="Enter set values"
          initial={{ y: "100%", x: "-50%" }}
          animate={{ y: 0, x: "-50%" }}
          exit={{ y: "100%", x: "-50%" }}
          transition={spring.snap}
          drag="y"
          dragConstraints={{ top: 0, bottom: 0 }}
          dragElastic={{ top: 0.05, bottom: 0.7 }}
          onDragEnd={(_, info) => { if (info.offset.y > 90 || info.velocity.y > 600) { void commitField(kp.setId, kp.field, kp.buf); setKp(null); } }}
        >
          <div className="grab" />
          <div className="kp-head">
            <div>
              <div className="kp-ctx">{p.ref.name} · {labelFor(s)}</div>
              <div className="kp-fields">
                {(["load", "reps"] as Field[]).map((f) => (
                  <button key={f} className={`kp-field ${kp.field === f ? "on" : ""}`} onClick={() => switchTo(f)}>
                    <div className="fl">{f === "load" ? (bw ? "ADDED KG" : "KG") : "REPS"}</div>
                    <div className="fv num" style={{ color: kp.field === f && kp.buf === "" ? "var(--muted-2)" : undefined }}>
                      {shown(f)}{kp.field === f && <span className="caret" />}
                    </div>
                  </button>
                ))}
              </div>
            </div>
            <div className="t-xs dim" style={{ textAlign: "right" }}>
              Target<br /><span className="num" style={{ color: "var(--muted)" }}>{s.prescription ? `${s.prescription.repsMin}–${s.prescription.repsMax} @ RIR ${s.prescription.rir ?? "–"}` : ""}</span>
              {(v.enteredLoad || v.enteredReps) && (
                <button className="kp-reset" onClick={() => resetToSuggestion(s.id)}>Use suggested <span className="num">{fmtLoad(v.suggested.loadKg, bw)} × {v.suggested.reps}</span></button>
              )}
            </div>
          </div>
          <div className="kp">
            {["7", "8", "9"].map((k) => <Key key={k} onPress={() => press(k)}>{k}</Key>)}
            <Key className="fn" onPress={() => step(1)}>+{kp.field === "load" ? p.ref.incrementKg : 1}</Key>
            {["4", "5", "6"].map((k) => <Key key={k} onPress={() => press(k)}>{k}</Key>)}
            <Key className="fn" onPress={() => step(-1)}>−{kp.field === "load" ? p.ref.incrementKg : 1}</Key>
            {["1", "2", "3"].map((k) => <Key key={k} onPress={() => press(k)}>{k}</Key>)}
            <Key className="go" onPress={next}>{kp.field === "load" ? "Next" : "Done"}</Key>
            <Key onPress={() => press(".")} disabled={kp.field === "reps"}>.</Key>
            <Key onPress={() => press("0")}>0</Key>
            <Key className="fn" onPress={() => press("del")} aria-label="Delete">⌫</Key>
          </div>
        </motion.div>
      </>
    );
  }

  function sheet(key: string, label: string, onClose: () => void, children: React.ReactNode) {
    return (
      <>
        <motion.div className="scrim" key={`${key}-scrim`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
        <motion.div className="sheet" key={`${key}-sheet`} role="dialog" aria-label={label} initial={{ y: "100%", x: "-50%" }} animate={{ y: 0, x: "-50%" }} exit={{ y: "100%", x: "-50%" }} transition={spring.snap}
          drag="y" dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0.05, bottom: 0.7 }} onDragEnd={(_, i) => { if (i.offset.y > 90) onClose(); }}>
          <div className="grab" />
          <div className="info">{children}</div>
        </motion.div>
      </>
    );
  }

  /** "Aim for" line: the first open working set's target and, in plain words, why. */
  function renderAim(p: Plan, exSets: LoggedSet[]) {
    const s = exSets.find((x) => x.type !== "warmup" && !x.completedAt) ?? exSets.find((x) => x.type !== "warmup");
    if (!s) return null;
    const v = valuesOf(s, sets, ctx);
    const bw = p.ref.loading === "bodyweight";
    const last = p.last[p.src[s.setIndex] ?? s.setIndex];
    const presc = p.sets[s.setIndex]!;
    const b = basisFor(p);
    const why = (() => {
      switch (v.suggested.why) {
        case "add_load": return `you hit ${last?.reps} last time, so +${p.ref.incrementKg}kg`;
        case "add_rep": return `one more rep than last time`;
        case "repeat": return `same weight, aim for ${presc.repsMin}`;
        case "calc": return b ? `from your best recent set, ${b.loadKg} × ${b.reps}` : "";
        case "derived": return `${Math.round(Math.abs(presc.loadDropFromTop ?? 0) * 100)}% under your top set`;
        default: return "";
      }
    })();
    const tech = presc.technique ? (presc.technique.kind === "restpause" ? " total" : ` (${presc.technique.clusters}×${presc.technique.repsPerCluster})`) : "";
    return (
      <div className="ex-aim">
        <span className="label">{v.enteredLoad || v.enteredReps ? "Your numbers" : "Aim for"}</span>
        <b className="num">{fmtLoad(v.loadKg, bw)}{bw ? "" : "kg"} × {v.reps}{tech}</b>
        {!(v.enteredLoad || v.enteredReps) && why && <span className="muted">· {why}</span>}
      </div>
    );
  }

  function renderCalc(exId: string) {
    const p = planById[exId]!;
    const b = basisFor(p);
    const target = ORDER.map((id) => byId[id]!).find((x) => x && x.exerciseId === exId && !x.completedAt && x.type !== "warmup");
    const presc = target ? p.sets[target.setIndex]! : p.sets.find((x) => x.type !== "warmup")!;
    const rir = presc.rir ?? 1;
    return sheet("calc", `${p.ref.name} load calculator`, () => setCalcFor(null), (
      <CalcBody
        name={p.ref.name}
        increment={p.ref.incrementKg}
        basis={b}
        rir={rir}
        repsMin={presc.repsMin}
        repsMax={presc.repsMax}
        bodyweight={p.ref.loading === "bodyweight"}
        targetLabel={target ? calcTarget(labelFor(target)) : null}
        onUse={(load, reps) => void applyCalc(exId, load, reps)}
      />
    ));
  }

  function renderNote() {
    if (!noteFor) return null;
    const p = planById[noteFor.exId]!;
    return sheet("note", `Note for ${p.ref.name}`, () => setNoteFor(null), (
      <>
        <div className="label accent">Your note · {p.ref.name}</div>
        <p className="t-xs muted" style={{ margin: "6px 0 10px" }}>Seat height, grip, cable pin, how it felt. It shows here every time you do this exercise, and Rhys can see it.</p>
        <textarea className="note-input" autoFocus value={noteFor.text} maxLength={500} rows={4} onChange={(e) => setNoteFor({ ...noteFor, text: e.target.value })} placeholder="e.g. Seat 4, pin 3. Left shoulder felt better with a narrower grip." />
        <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
          {notes[noteFor.exId] && <button className="btn btn-line" onClick={() => saveNote(noteFor.exId, "")}>Delete</button>}
          <Pressable className="btn btn-accent" style={{ flex: 1 }} feedback="confirm" onClick={() => saveNote(noteFor.exId, noteFor.text)}>Save note</Pressable>
        </div>
      </>
    ));
  }

  function renderPlan(plan: SessionPlan) {
    return sheet("plan", "Today's version", () => setPlanSheet(false), (
      <>
        <div className="label accent">Today&apos;s version</div>
        <h3 className="d-m" style={{ margin: "4px 0 2px" }}>{plan.minutes} minutes</h3>
        <div className="t-s muted">About {Math.round(plan.estimateSec / 60)} min instead of ~{F.plannedMinutes}. Rhys will see this version on your log.</div>
        {plan.changes.length ? <ChangeList changes={plan.changes} /> : <p className="t-s muted">No changes were needed.</p>}
        {locked ? (
          <p className="t-xs dim" style={{ marginTop: 10 }}>Locked now that you&apos;ve logged a set, so your log matches what you did.</p>
        ) : (
          <button className="btn btn-line btn-block" style={{ marginTop: 12 }} onClick={() => { setPlanSheet(false); setSetup("replan"); }}>Change time or options</button>
        )}
      </>
    ));
  }

  function renderInfo(exId: string) {
    const p = planById[exId]!;
    return (
      <>
        <motion.div className="scrim" key="iscrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setInfo(null)} />
        <motion.div className="sheet" key="isheet" role="dialog" aria-label={`${p.ref.name} details`} initial={{ y: "100%", x: "-50%" }} animate={{ y: 0, x: "-50%" }} exit={{ y: "100%", x: "-50%" }} transition={spring.snap}
          drag="y" dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0.05, bottom: 0.7 }} onDragEnd={(_, i) => { if (i.offset.y > 90) setInfo(null); }}>
          <div className="grab" />
          <div className="info">
            <div className="label accent">{p.ref.equipment}</div>
            <h3 className="d-m">{p.ref.name}</h3>
            <DemoPlayer url={p.ref.demo?.url} label={p.ref.demo?.label} name={p.ref.name} />
            <div className="label">Cues</div>
            <ol>{p.ref.cues.map((c) => <li key={c}>{c}</li>)}</ol>
            <div className="label" style={{ marginBottom: 6 }}>Approved swaps</div>
            {p.ref.alternatives.map((a) => (
              <Pressable key={a} className="alt" size="large" onClick={() => { const n = { ...swaps, [exId]: a }; setSwaps(n); if (session) localStorage.setItem(`rdh:swaps:${session.id}`, JSON.stringify(n)); setInfo(null); showToast(`Swapped to ${a} for today`); }}>
                {a} <span className="t-xs muted" style={{ display: "inline-flex", gap: 6, alignItems: "center" }}><I.swap size={16} /> Swap for today</span>
              </Pressable>
            ))}
          </div>
        </motion.div>
      </>
    );
  }
}

/** "Top set" -> "top set", "Set 2" -> "set 2", "Back-off" -> "back-off set". */
function calcTarget(label: string) {
  if (/^set \d/i.test(label) || /set$/i.test(label)) return label.charAt(0).toLowerCase() + label.slice(1);
  return `${label.toLowerCase()} set`;
}

function techHint(t: NonNullable<LoggedSet["prescription"]>["technique"], rir?: number) {
  if (t?.kind === "restpause") return `Rest-pause: go to ${rir ?? 1} rep shy, breathe ${t.pauseSeconds}s, then ${t.miniSets} mini-sets with ${t.pauseSeconds}s breaths. Log total reps.`;
  if (t?.kind === "cluster") return `Cluster: ${t.clusters} × ${t.repsPerCluster} at the same weight, ${t.intraRestSeconds}s between. Log total reps.`;
  return "";
}

/** Load calculator body: works from the best recent set, or any set the client types in. */
function CalcBody({ name, increment, basis, rir, repsMin, repsMax, bodyweight, targetLabel, onUse }: {
  name: string; increment: number; basis: ReturnType<typeof basisFor>; rir: number; repsMin: number; repsMax: number; bodyweight: boolean; targetLabel: string | null;
  onUse: (loadKg: number, reps: number) => void;
}) {
  const [load, setLoad] = useState(basis ? String(basis.loadKg) : "");
  const [reps, setReps] = useState(basis ? String(basis.reps) : "");
  const [r, setR] = useState(String(basis?.rir ?? rir));
  if (bodyweight) return <><div className="label accent">Calculator · {name}</div><p className="t-s muted">Bodyweight lifts are tracked by reps. Add weight once you pass {repsMax} clean reps.</p></>;
  const L = Number(load), N = Number(reps), K = Number(r) || 0;
  const e1rm = L > 0 && N > 0 && N <= 12 ? e1rmWithRir({ loadKg: L, reps: N, rir: K }) : 0;
  const reps2 = Array.from(new Set([repsMin, Math.round((repsMin + repsMax) / 2), repsMax, 5, 12])).filter((x) => x > 0).sort((a, b) => a - b);
  const rows = e1rm ? loadTable(e1rm, rir, increment, reps2) : [];
  return (
    <>
      <div className="label accent">Calculator · {name}</div>
      <p className="t-xs muted" style={{ margin: "6px 0 12px" }}>
        {basis ? <>Starts from your best recent set. Change it to any set you&apos;ve done.</> : <>Type a recent set to get targets.</>}
      </p>
      <div className="calc-in">
        <label><span>kg</span><input inputMode="decimal" value={load} onChange={(e) => setLoad(e.target.value.replace(/[^0-9.]/g, ""))} aria-label="Load in kg" /></label>
        <span className="x">×</span>
        <label><span>reps</span><input inputMode="numeric" value={reps} onChange={(e) => setReps(e.target.value.replace(/\D/g, ""))} aria-label="Reps" /></label>
        <label><span>reps left</span><input inputMode="numeric" value={r} onChange={(e) => setR(e.target.value.replace(/\D/g, ""))} aria-label="Reps in reserve" /></label>
      </div>
      {N > 12 && <p className="t-xs" style={{ color: "var(--attention)" }}>Use a set of 12 reps or fewer. Higher rep sets make the estimate unreliable.</p>}
      {e1rm > 0 && (
        <>
          <div className="calc-sum">Estimated max <b className="num">{Math.round(e1rm * 10) / 10}kg</b> · targets leave {rir} rep{rir === 1 ? "" : "s"} in the tank, rounded down to {increment}kg</div>
          <div className="calc-table" role="table" aria-label="Suggested loads">
            {rows.map((row) => {
              const inRange = row.reps >= repsMin && row.reps <= repsMax;
              return (
                <div key={row.reps} role="row" className={`calc-row ${inRange ? "in" : ""}`}>
                  <span className="num">{row.reps} reps</span>
                  <b className="num">{row.loadKg}kg</b>
                  {targetLabel && inRange ? <button onClick={() => onUse(row.loadKg, row.reps)}>Use for {targetLabel}</button> : <span className="t-xs dim">{inRange ? "" : "outside your range"}</span>}
                </div>
              );
            })}
          </div>
          <p className="t-xs dim" style={{ marginTop: 10 }}>A guide, not a rule. If it moves faster than expected, add weight. You can always type your own numbers.</p>
        </>
      )}
    </>
  );
}

function techShort(s: LoggedSet) {
  const t = s.prescription?.technique;
  if (t?.kind === "restpause") return `+${t.miniSets} mini`;
  if (t?.kind === "cluster") return `${t.clusters}×${t.repsPerCluster}`;
  return "";
}

function loadingNote(p: Plan) {
  switch (p.ref.loading) {
    case "per_hand_pair": return "kg per dumbbell";
    case "unilateral_per_side": return "kg per side";
    case "plate_loaded_per_side": return "plates per side";
    case "bodyweight": return "bodyweight + added";
    case "assisted": return "assistance kg";
    default: return "total kg";
  }
}

function Key({ children, onPress, className = "", disabled, ...rest }: { children: React.ReactNode; onPress: () => void; className?: string; disabled?: boolean; "aria-label"?: string }) {
  return (
    <motion.button className={`key ${className}`} whileTap={{ scale: 0.93, backgroundColor: "var(--raise-3)" }} transition={spring.press} onPointerDown={(e) => { e.preventDefault(); if (!disabled) onPress(); }} disabled={disabled} style={disabled ? { opacity: 0.3 } : undefined} {...rest}>
      {children}
    </motion.button>
  );
}

/** A set row. Completing pulses the accent wash once and pops the check (level 2). */
function SetRow({ done, isNext, children }: { done: boolean; isNext: boolean; children: React.ReactNode }) {
  const bg = useAnimationControls();
  const prevDone = useRef(done);
  useEffect(() => {
    if (done && !prevDone.current) void bg.start({ opacity: [0, 1, 0], transition: { duration: 0.7, times: [0, 0.15, 1] } });
    prevDone.current = done;
  }, [done, bg]);
  return (
    <motion.div role="row" className={`set ${done ? "done" : ""} ${isNext ? "next" : ""}`} layout="position">
      <motion.span className="bg" animate={bg} />
      {children}
    </motion.div>
  );
}
