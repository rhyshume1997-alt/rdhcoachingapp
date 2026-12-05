"use client";

import { AnimatePresence, motion, useAnimationControls } from "motion/react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
type Plan = F.ExercisePlan;
const plans: Plan[] = F.workout.exercises as unknown as Plan[];
const planById = Object.fromEntries(plans.map((p) => [p.ref.id, p]));
const setId = (exId: string, i: number) => `${exId}#${i}`;
const parseSetId = (id: string) => {
  const [ex, i] = id.split("#");
  return { exId: ex!, i: Number(i) };
};

function initialSets(): LoggedSet[] {
  return plans.flatMap((p) =>
    p.sets.map((presc, i) => ({ id: setId(p.ref.id, i), exerciseId: p.ref.id, setIndex: i, type: presc.type, loadKg: null, reps: null, rir: null, completedAt: null, prescription: presc })),
  );
}

/** Logging order: supersets alternate (4a1, 4b1, 4a2, 4b2...), everything else in sequence. */
function logOrder(): string[] {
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
const ORDER = logOrder();

function suggestion(s: LoggedSet, all: LoggedSet[]): { loadKg: number; reps: number } {
  const p = planById[s.exerciseId]!;
  const presc = p.sets[s.setIndex]!;
  const last = p.last[s.setIndex];
  if (presc.type === "warmup" && last) return { loadKg: last.loadKg, reps: last.reps };
  let reps = last ? suggestNext(last, presc, p.ref.incrementKg)?.reps ?? last.reps : presc.repsMin;
  let load = last ? suggestNext(last, presc, p.ref.incrementKg)?.loadKg ?? last.loadKg : 0;
  if (presc.loadDropFromTop) {
    const top = all.find((x) => x.exerciseId === s.exerciseId && x.type === "top");
    const topLoad = top?.loadKg ?? (top ? suggestion(top, all).loadKg : null);
    if (topLoad) load = Math.round((topLoad * (1 + presc.loadDropFromTop)) / p.ref.incrementKg) * p.ref.incrementKg;
    if (last) reps = Math.min(presc.repsMax, last.reps);
  }
  if (p.ref.loading === "bodyweight") load = 0;
  return { loadKg: load, reps };
}

const valuesOf = (s: LoggedSet, all: LoggedSet[]) => {
  const sg = suggestion(s, all);
  return { loadKg: s.loadKg ?? sg.loadKg, reps: s.reps ?? sg.reps, enteredLoad: s.loadKg != null, enteredReps: s.reps != null };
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
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // load or create the durable session
  useEffect(() => {
    if (!db) return;
    let alive = true;
    (async () => {
      const r = await resumeOrStartSession(db, { ownerKey: OWNER, workoutId: F.workout.id, prescriptionVersion: F.workout.version, title: F.workout.title, sets: initialSets() });
      const s = r.session;
      const resumed = r.resumed && s.sets.some((x) => x.completedAt);
      if (!alive) return;
      setSession(s);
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
    const v = valuesOf(s, sets);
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

  const nextSet = nextId ? byId[nextId] : null;
  const nextPlan = nextSet ? planById[nextSet.exerciseId] : null;
  const nextVals = nextSet ? valuesOf(nextSet, sets) : null;

  return (
    <ClientShell active="train" hideTabs>
      <ProtoBar items={[{ href: "/client", label: "← Today" }, { href: "/client/workout/complete", label: "Completion (demo data) →" }, { href: "/coach", label: "Coach workspace →" }]} />
      <button onClick={reset} className="proto-reset" style={{ position: "fixed", left: 12, bottom: 12, zIndex: 100, fontSize: 12, color: "var(--dim)", border: "1px solid var(--line)", padding: "7px 10px", borderRadius: 4 }}>
        Reset demo workout
      </button>

      <div className="wk">
        <header className="wk-top">
          <div className="wk-top-row">
            <Pressable className="icon-btn" aria-label="Back to today (your session keeps running)" onClick={() => router.push("/client")} size="small">
              <I.close />
            </Pressable>
            <div className="wk-title">
              <div className="d-s">{F.workout.title} · {F.workout.subtitle}</div>
              <div className="clock num" aria-label="Elapsed time">{mmss(elapsed)}</div>
            </div>
            <Pressable className="wk-finish" onClick={finish} style={confirmFinish ? { background: "var(--gold)", color: "var(--on-gold)", borderColor: "var(--gold)" } : undefined} feedback={null}>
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
            <Pressable className="btn btn-gold log-btn" size="large" feedback={null} onClick={() => logSet(nextSet.id)} aria-label={`Log ${labelFor(nextSet)} set: ${nextVals.loadKg} kilograms for ${nextVals.reps} reps`}>
              <DrawnCheck done size={20} stroke={3} /> Log set
            </Pressable>
          </div>
        ) : (
          <Pressable className="btn btn-gold btn-lg btn-block" onClick={finish} feedback={null}>
            Finish session <I.arrow />
          </Pressable>
        )}
      </div>


      <AnimatePresence>{kp && renderKeypad()}</AnimatePresence>
      <AnimatePresence>{info && renderInfo(info)}</AnimatePresence>
    </ClientShell>
  );

  function labelFor(s: LoggedSet) {
    const p = planById[s.exerciseId]!;
    if (s.type === "warmup") return `W${s.setIndex + 1}`;
    if (s.type === "top") return "Top set";
    if (s.type === "backoff") return "Back-off";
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
            <div className="ss-label"><span className="chip gold">Superset {p.supersetGroup}</span><span className="t-xs dim">Alternate sets, rest after both</span></div>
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
        {p.note && (
          <div className="ex-cue"><span className="rule-gold" /><span><b>Rhys:</b> {p.note}</span></div>
        )}
        <div className="sets" role="table" aria-label={`${p.ref.name} sets`}>
          <div className="set-h" role="row"><span>Set</span><span>Last time</span><span>{bw ? "+kg" : "kg"}</span><span>Reps</span><span>RIR</span><span /></div>
          {exSets.map((s) => {
            const v = valuesOf(s, sets);
            const last = p.last[s.setIndex];
            const isNext = s.id === nextId;
            const done = !!s.completedAt;
            return (
              <SetRow key={s.id} done={done} isNext={isNext}>
                <span className={`st ${s.type}`}>{s.type === "top" ? "TOP" : s.type === "backoff" ? "B/O" : s.type === "warmup" ? `W${s.setIndex + 1}` : s.type === "amrap" ? "MAX" : labelFor(s).replace("Set ", "")}</span>
                <span className="prev num">{last ? `${fmtLoad(last.loadKg, bw)}${bw ? "" : ""} × ${last.reps}` : "—"}</span>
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
    const v = valuesOf(s, sets);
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
            <div className="t-xs dim" style={{ textAlign: "right" }}>Target<br /><span className="num" style={{ color: "var(--muted)" }}>{s.prescription ? `${s.prescription.repsMin}–${s.prescription.repsMax} @ RIR ${s.prescription.rir ?? "–"}` : ""}</span></div>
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

  function renderInfo(exId: string) {
    const p = planById[exId]!;
    return (
      <>
        <motion.div className="scrim" key="iscrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setInfo(null)} />
        <motion.div className="sheet" key="isheet" role="dialog" aria-label={`${p.ref.name} details`} initial={{ y: "100%", x: "-50%" }} animate={{ y: 0, x: "-50%" }} exit={{ y: "100%", x: "-50%" }} transition={spring.snap}
          drag="y" dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0.05, bottom: 0.7 }} onDragEnd={(_, i) => { if (i.offset.y > 90) setInfo(null); }}>
          <div className="grab" />
          <div className="info">
            <div className="label gold">{p.ref.equipment}</div>
            <h3 className="d-m">{p.ref.name}</h3>
            <div className="demo">Demo video plays here (coach upload, loads on tap only)</div>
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

/** A set row. Completing pulses the gold wash once and pops the check (level 2). */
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
