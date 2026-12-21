"use client";

import { FoldText } from "@/components/ui/FoldText";
import { CloseX, useDismiss } from "@/components/ui/Dismiss";
import { submit as submitTok } from "@/lib/motion/tokens";
import { SubmitButton, useSubmitState } from "@/components/feedback/Submit";
import { AnimatePresence, motion, useIsPresent } from "motion/react";
import { useRouter } from "next/navigation";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ClientShell, ProtoBar } from "./ClientShell";
import { SectionIntro } from "./SectionIntro";
import "./workout.css";
import { AnimatedNumber, Pressable, ProgressBar, useInterval } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { spring, tween, ui } from "@/lib/motion/tokens";
import { destroyOfflineDB, openOfflineDB, type OfflineSession } from "@/lib/offline/db";
import { completeSet, finishSession, resumeOrStartSession, uncompleteSet, upsertSet } from "@/lib/offline/workout-store";
import { applyToBests, bestsFromHistory, detectRecords, headlineRecord, fmtKg } from "@/domain/training/records";
import { suggestNext } from "@/domain/training/progression";
import { performedId, type LoggedSet } from "@/domain/training/types";
import { alignHistory, musclesLabel, ruleFor, swapOptions, techniquesInUse, type LibraryExercise, type PrevSet } from "@/domain/training/swaps";
import type { ExercisePlan } from "@/domain/training/session-plan";
import type { SwapRule } from "@/domain/training/swaps";
import type { FitExercise, FitMethod } from "@/domain/training/time-fit";

import { TimeFitPanel, ChangeList, type TimeChoice } from "./TimeFit";
import { summariseSets } from "@/domain/training/set-summary";
import { DemoPlayer } from "./DemoPlayer";
import { bestBasis, e1rmWithRir, loadForReps, loadTable } from "@/domain/training/load-calc";
import { plateKind, platesPerSide, type PlateKind } from "@/domain/engagement/hooks";
import { PlateStackView } from "./PlateStack";
import { LiftFactLine } from "./LiftFact";
import { factById, factSlot, pickFact, pickPrFact } from "@/domain/engagement/lift-facts";
import { useLiftFactsOn } from "@/lib/facts/pref";
import type { SessionPlan } from "@/lib/offline/db";
import { findActiveSession, replanSession, saveExerciseNote, setSessionNotes, swapExercise } from "@/lib/offline/workout-store";

type BasePlan = ExercisePlan;

/**
 * Everything the workout screen needs, from the demo fixtures or from the server. The screen
 * itself never reaches for data on its own, so the same screen runs both.
 */
export interface WorkoutSource {
  ownerKey: string;
  workout: { id: string; version: number; title: string; subtitle: string; exercises: ExercisePlan[] };
  library: Record<string, LibraryExercise>;
  /** latest session per exercise, for swaps */
  altHistory: Record<string, { date: string; sets: PrevSet[] }>;
  /** older completed sets, for records */
  history: LoggedSet[];
  swapRules: Record<string, SwapRule>;
  timeFit: { allowed: FitMethod[]; minMinutes: number };
  fitBase: FitExercise[];
  plannedMinutes: number;
  /** Rhys's own demo links, by exercise */
  demos: Record<string, string>;
  /** saved notes from the server (live), so a new phone shows them */
  notes?: Record<string, string>;
  paths: { today: string; complete: (sessionId: string) => string; checkIn: string };
  demo: boolean;
}
/** A plan as trained today: the prescription, possibly adapted to the time available. */
type Plan = BasePlan & { src: number[] };
interface Ctx { d: WorkoutSource; plans: Plan[]; planById: Record<string, Plan>; order: string[] }

const setId = (exId: string, i: number) => `${exId}#${i}`;
const parseSetId = (id: string) => {
  const [ex, i] = id.split("#");
  return { exId: ex!, i: Number(i) };
};

function buildCtx(d: WorkoutSource, plan?: SessionPlan): Ctx {
  const BASE = d.workout.exercises;
  const plans: Plan[] = plan
    ? plan.exercises.map((e) => {
        const b = BASE.find((x) => x.ref.id === e.id)!;
        return { ...b, supersetGroup: e.supersetGroup, sets: e.sets.map(({ src: _src, ...rest }) => rest), src: e.sets.map((x) => x.src) };
      })
    : BASE.map((b) => ({ ...b, src: b.sets.map((_, i) => i) }));
  return { d, plans, planById: Object.fromEntries(plans.map((p) => [p.ref.id, p])), order: logOrder(plans) };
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

type Why = "add_load" | "add_rep" | "repeat" | "calc" | "derived" | "warmup" | "first" | "none";

/** The exercise a set is done on: the programme's, or the one swapped in. */
const refOf = (d: WorkoutSource, s: Pick<LoggedSet, "exerciseId" | "performedExerciseId">, p: BasePlan): LibraryExercise =>
  (s.performedExerciseId && d.library[s.performedExerciseId]) || p.ref;

/** What the slot is set to now: the exercise on its next open set (or its last set). */
const currentRef = (d: WorkoutSource, p: BasePlan, slotSets: LoggedSet[]) => refOf(d, slotSets.find((x) => !x.completedAt) ?? slotSets.at(-1) ?? { exerciseId: p.ref.id }, p);

/** Last time on this exercise, lined up with this set. A swapped exercise uses its own history. */
function lastOf(d: WorkoutSource, p: Plan, s: LoggedSet): PrevSet | undefined {
  const id = performedId(s);
  if (id === p.ref.id) return p.last[p.src[s.setIndex] ?? s.setIndex];
  const h = d.altHistory[id];
  return h ? alignHistory(p.sets, h.sets)[s.setIndex] : undefined;
}

/** The best recent working set for an exercise (synthetic history), used by the calculator. */
function basisFor(d: WorkoutSource, p: BasePlan, exId: string = p.ref.id) {
  if (exId !== p.ref.id) {
    const h = d.altHistory[exId];
    return h ? bestBasis(h.sets.map((l) => ({ loadKg: l.loadKg, reps: l.reps, rir: l.rir ?? null, date: h.date }))) : null;
  }
  return bestBasis(p.last.map((l, i) => ({ loadKg: l.loadKg, reps: l.reps, rir: l.rir ?? p.sets[i]?.rir ?? null, date: p.lastDate })).filter((_, i) => p.sets[i]?.type !== "warmup"));
}

/**
 * The prefilled target for a set. Double progression from the same slot last time when it
 * exists; otherwise the load calculator from the best recent set. Back-offs follow the top set.
 * Technique sets (rest-pause, cluster) show total reps across their mini-sets.
 */
function suggestion(s: LoggedSet, all: LoggedSet[], ctx: Ctx): { loadKg: number; reps: number; why: Why } {
  const p = ctx.planById[s.exerciseId]!;
  const ref = refOf(ctx.d, s, p);
  const presc = p.sets[s.setIndex]!;
  const last = lastOf(ctx.d, p, s);
  if (presc.type === "warmup" && last) return { loadKg: last.loadKg, reps: last.reps, why: "warmup" };
  if (presc.type === "warmup") {
    // no history for this warm-up (usually a swap): a share of the first working set's target
    const first = all.find((x) => x.exerciseId === s.exerciseId && x.type !== "warmup" && performedId(x) === performedId(s));
    const nth = p.sets.slice(0, s.setIndex + 1).filter((x) => x.type === "warmup").length;
    const work = first ? suggestion(first, all, ctx).loadKg : 0;
    const load = work > 0 ? Math.round((work * (nth === 1 ? 0.5 : 0.7)) / ref.incrementKg) * ref.incrementKg : 0;
    return { loadKg: ref.loading === "bodyweight" ? 0 : load, reps: presc.repsMin, why: work > 0 ? "warmup" : "first" };
  }
  const prog = last ? suggestNext(last, presc, ref.incrementKg) : null;
  let reps = prog?.reps ?? last?.reps ?? presc.repsMin;
  let load = prog?.loadKg ?? last?.loadKg ?? 0;
  let why: Why = prog ? prog.reason === "no_history" ? "none" : prog.reason : "none";
  if (!last || load <= 0) {
    const b = basisFor(ctx.d, p, ref.id);
    if (b) { load = loadForReps(b.e1rm, presc.repsMin, presc.rir ?? 1, ref.incrementKg); reps = presc.repsMin; why = "calc"; }
    else if (!last) { load = 0; reps = presc.repsMin; why = "first"; }
  }
  if (presc.loadDropFromTop) {
    const top = all.find((x) => x.exerciseId === s.exerciseId && x.type === "top" && performedId(x) === performedId(s));
    const topLoad = top?.loadKg ?? (top ? suggestion(top, all, ctx).loadKg : null);
    if (topLoad) { load = Math.round((topLoad * (1 + presc.loadDropFromTop)) / ref.incrementKg) * ref.incrementKg; why = "derived"; }
    if (last) reps = Math.min(presc.repsMax, last.reps);
  }
  const t = presc.technique;
  if (t?.kind === "restpause") reps = reps + Math.max(2, Math.round(reps * 0.35)) * t.miniSets;
  if (t?.kind === "cluster") reps = t.clusters * t.repsPerCluster;
  if (ref.loading === "bodyweight") load = 0;
  return { loadKg: load, reps, why };
}

const valuesOf = (s: LoggedSet, all: LoggedSet[], ctx: Ctx) => {
  const sg = suggestion(s, all, ctx);
  const enteredLoad = s.loadKg != null;
  return {
    loadKg: s.loadKg ?? sg.loadKg, reps: s.reps ?? sg.reps, enteredLoad, enteredReps: s.reps != null, suggested: sg,
    /** never done this one and nothing typed yet: ask for a weight rather than log 0kg */
    needsLoad: !enteredLoad && sg.why === "first" && sg.loadKg === 0 && (s.performedExerciseId ? ctx.d.library[s.performedExerciseId]?.loading : undefined) !== "bodyweight",
  };
};
const fmtLoad = (kg: number, bw: boolean) => (bw ? (kg > 0 ? `+${kg}` : "BW") : `${kg}`);
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.max(0, s) % 60).padStart(2, "0")}`;

/** How long the session's been going. It ticks on its own, so only this little span re-renders each second. */
function Elapsed({ since }: { since: string }) {
  const [now, setNow] = useState(() => Date.now());
  useInterval(() => setNow(Date.now()), 1000);
  return <span aria-label="Elapsed time">{mmss(Math.floor((now - new Date(since).getTime()) / 1000))}</span>;
}

type Rest = { endsAt: number; total: number; factId?: string; factPr?: boolean };

// Only the countdown needs a render every second. The session owns the deadline.
function RestTimer({ rest, change }: { rest: Rest; change: (value: Rest | null) => void }) {
  const { emit } = useFeedback();
  const [, tick] = useState(0);
  useInterval(() => tick(n => n + 1), 1000);
  const restLeft = Math.max(0, Math.ceil((rest.endsAt - Date.now()) / 1000));
  return (
    <motion.div className="rest" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={spring.snap}>
      <div>
        <div className="rl">Rest</div>
        <div className="rv num" aria-live="off">{mmss(restLeft)}</div>
      </div>
      <div />
      <div className="rb">
        <button onClick={() => { emit("selection"); change({ ...rest, endsAt: rest.endsAt - 15000 }); }}>−15</button>
        <button onClick={() => { emit("selection"); change({ ...rest, endsAt: rest.endsAt + 15000, total: rest.total + 15 }); }}>+15</button>
        <button onClick={() => { emit("selection"); change(null); }}>Skip</button>
      </div>
      <div className="rest-bar"><motion.div animate={{ scaleX: Math.max(0, restLeft / rest.total) }} transition={{ duration: 1, ease: "linear" }} /></div>
    </motion.div>
  );
}

type Field = "load" | "reps";

export function ActiveWorkout({ source: d }: { source: WorkoutSource }) {
  const OWNER = d.ownerKey;
  const swapRules = d.swapRules;
  const content = { demos: d.demos };
  const router = useRouter();
  const { emit, reduced } = useFeedback();
  const db = useMemo(() => (typeof window === "undefined" ? null : openOfflineDB(OWNER)), [OWNER]);
  const [session, setSession] = useState<OfflineSession | null>(null);
  const [kp, setKp] = useState<{ setId: string; field: Field } | null>(null);
  const [toast, setToast] = useState<{ text: string; undoSetId?: string; record?: string; key: number } | null>(null);
  /** the rest under way, and the fact picked for it (kept with it, so a reload shows the same one); `factPr` when it followed a PB */
  const [rest, setRest] = useState<Rest | null>(null);
  const [factsOn] = useLiftFactsOn();
  const [prSets, setPrSets] = useState<Record<string, string>>({});
  const [historyFor, setHistoryFor] = useState<LibraryExercise | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [swapFor, setSwapFor] = useState<string | null>(null);
  const [confirmFinish, setConfirmFinish] = useState(false);
  const [online, setOnline] = useState(true);
  /** "Short on time?" open: the time-fit choices for a session that's started but has no sets logged */
  const [replanning, setReplanning] = useState(false);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const noteInput = useRef<HTMLTextAreaElement>(null);
  const [noteFor, setNoteFor] = useState<{ exId: string; text: string } | null>(null);
  const [calcFor, setCalcFor] = useState<string | null>(null);

  const [planSheet, setPlanSheet] = useState(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // load or create the durable session
  useEffect(() => {
    if (!db) return;
    let alive = true;
    (async () => {
      const saved = await db.notes.toArray();
      if (alive) setNotes(Object.fromEntries(saved.map((n) => [n.exerciseId, n.text])));
      let s = await findActiveSession(db);
      if (!alive) return;
      // Start means start: the full session Rhys planned, straight away. "Short on time?" in the
      // header changes it until the first set's logged. Starting is one transaction, so a double
      // mount (or a second tab) gets the same session rather than two.
      if (!s) {
        s = (await resumeOrStartSession(db, { ownerKey: OWNER, workoutId: d.workout.id, prescriptionVersion: d.workout.version, title: d.workout.title, sets: initialSets(buildCtx(d).plans) })).session;
        if (!alive) return;
      }
      const resumed = s.sets.some((x) => x.completedAt);
      setSession(s);
      try {
        const rs = JSON.parse(sessionStorage.getItem(`rdh:rest:${s.id}`) ?? "null");
        if (rs && rs.endsAt > Date.now()) setRest(rs);
        setPrSets(JSON.parse(sessionStorage.getItem(`rdh:prs:${s.id}`) ?? "{}"));
      } catch {
        /* ignore */
      }
      if (resumed) {
        const count = s.sets.filter(x => x.completedAt).length;
        showToast(`Picked up where you left off, ${count} ${count === 1 ? "set" : "sets"} saved`);
      }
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

  const sessionId = session?.id;
  const changeRest = useCallback((value: Rest | null) => {
    setRest(value);
    if (!sessionId) return;
    try {
      const key = "rdh:rest:" + sessionId;
      if (value) sessionStorage.setItem(key, JSON.stringify(value));
      else sessionStorage.removeItem(key);
    } catch { /* The timer still works without storage. */ }
  }, [sessionId]);

  useEffect(() => {
    if (!rest) return;
    const timeout = setTimeout(() => {
      changeRest(null);
      emit("confirm");
    }, Math.max(0, rest.endsAt - Date.now()));
    return () => clearTimeout(timeout);
  }, [rest, changeRest, emit]);

  const showToast = useCallback((text: string, undoSetId?: string, record?: string) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ text, undoSetId, record, key: Date.now() });
    toastTimer.current = setTimeout(() => setToast(null), undoSetId ? 5000 : 3000);
  }, []);

  const sets = session?.sets ?? [];
  const ctx = useMemo(() => buildCtx(d, session?.plan), [d, session?.plan]);
  const { plans, planById, order: ORDER } = ctx;
  const byId = useMemo(() => Object.fromEntries(sets.map((s) => [s.id, s])), [sets]);
  const nextId = ORDER.find((id) => byId[id] && !byId[id]!.completedAt) ?? null;
  const claimed = useRef(new Set<string>());
  // Keep an accidental second tap from logging the following set or finishing.
  const [tapGuard, setTapGuard] = useState(false);
  useEffect(() => {
    if (!tapGuard) return;
    const timeout = window.setTimeout(() => setTapGuard(false), 350);
    return () => window.clearTimeout(timeout);
  }, [tapGuard]);
  const working = sets.filter((s) => s.type !== "warmup");
  const workingDone = working.filter((s) => s.completedAt).length;

  const startRest = (sec: number, fact?: { id: string; pr: boolean }) => {
    if (!session || sec <= 0) return changeRest(null);
    const r = { endsAt: Date.now() + sec * 1000, total: sec, factId: fact?.id, factPr: fact?.pr || undefined };
    changeRest(r);
  };

  const logSet = async (id: string | null) => {
    if (!db || !session || !id) return;
    const s = byId[id];
    if (!s || s.completedAt || claimed.current.has(id)) return;
    const v = valuesOf(s, sets, ctx);
    if (v.needsLoad) { emit("selection"); setKp({ setId: id, field: "load" }); return; }
    const done: LoggedSet = { ...s, loadKg: v.loadKg, reps: v.reps, completedAt: new Date().toISOString() };
    const prev = session;
    const optimistic = { ...session, sets: session.sets.map((x) => (x.id === id ? done : x)) };
    // personal records against history plus earlier sets today, worked out before saving so a PR's
    // sound and buzz play inside the tap (records belong to the exercise actually done, so a swap
    // starts from its own history)
    const p = planById[s.exerciseId]!;
    const ref = refOf(d, s, p);
    let rec: ReturnType<typeof headlineRecord> = null;
    if (s.type !== "warmup") {
      const asDone = (x: LoggedSet) => ({ ...x, exerciseId: performedId(x) });
      let bests = bestsFromHistory(d.history, ref);
      for (const x of optimistic.sets) if (performedId(x) === ref.id && x.completedAt && x.id !== id) bests = applyToBests(bests, asDone(x), ref);
      const records = detectRecords(asDone(done), ref, bests);
      rec = records.find(r => r.kind === "reps_at_load") ?? headlineRecord(records);
    }
    emit(rec ? "record" : "setComplete"); // synchronous inside the tap, before any await
    claimed.current.add(id);
    // on top of whatever's newest, so a second quick tap doesn't undo the first on screen
    setSession((cur) => (cur ? { ...cur, sets: cur.sets.map((x) => (x.id === id ? done : x)) } : optimistic));
    setKp(null);
    try {
      const saved = await completeSet(db, session.id, id, { loadKg: v.loadKg, reps: v.reps });
      claimed.current.delete(id);
      // keep any set another quick tap ticked that's still saving
      setSession((cur) => (cur ? { ...saved, sets: saved.sets.map((x) => (claimed.current.has(x.id) ? (cur.sets.find((y) => y.id === x.id) ?? x) : x)) } : saved));
    } catch (e) {
      claimed.current.delete(id);
      setSession((cur) => (cur ? { ...cur, sets: cur.sets.map((x) => (x.id === id ? s : x)) } : prev));
      emit("warning");
      showToast(`Couldn't save that set: ${e instanceof Error ? e.message : "unknown error"}`);
      return;
    }
    if (rec) {
      const label = rec.kind === "heaviest" ? "Heaviest ever" : rec.kind === "e1rm" ? "Strongest set" : "Rep record";
      const next = { ...prSets, [id]: label };
      setPrSets(next);
      try { sessionStorage.setItem(`rdh:prs:${session.id}`, JSON.stringify(next)); } catch { /* the set is already saved */ }
    }
    // rest: skip between superset partners
    const nextAfter = ORDER[ORDER.indexOf(id) + 1];
    const partner = nextAfter && p.supersetGroup && planById[parseSetId(nextAfter).exId]?.supersetGroup === p.supersetGroup && parseSetId(nextAfter).exId !== s.exerciseId;
    // that was this exercise's last set: bring the next one up, so nobody has to scroll for it.
    // Only from this tap, and never between superset partners, which sit together anyway.
    const upNext = ORDER.find((x) => x !== id && byId[x] && !byId[x]!.completedAt && !claimed.current.has(x));
    const nextEx = upNext ? parseSetId(upNext).exId : null;
    if (nextEx && nextEx !== s.exerciseId && !(p.supersetGroup && planById[nextEx]?.supersetGroup === p.supersetGroup)) {
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      document.getElementById(`ex-${nextEx}`)?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    }
    startRest(partner ? 0 : s.prescription?.restSeconds ?? 90, partner || !factsOn ? undefined : restFact(id, ref, !!rec));
    const result = `${ref.loading === "bodyweight" ? v.loadKg ? "+" + v.loadKg + "kg" : "BW" : v.loadKg + "kg"} × ${v.reps}`;
    const delta = rec && rec.previous != null ? rec.value - rec.previous : 0;
    const gain = !rec ? undefined : rec.kind === "heaviest" ? `+${Number(delta.toFixed(2))}kg`
      : rec.kind === "reps_at_load" ? `+${delta} ${delta === 1 ? "rep" : "reps"}`
      : `Estimated max up ${fmtKg(delta)}`;
    showToast(rec ? result : `Logged ${result}`, id, gain);
  };

  /** one fact per rest, for the exercise just done (a strength one after a PB); ids shown this session are kept so none repeat */
  const restFact = (setKey: string, ex: LibraryExercise, pr: boolean) => {
    if (!session) return undefined;
    const key = `rdh:facts:${session.id}`;
    let shown: string[] = [];
    try { shown = JSON.parse(sessionStorage.getItem(key) ?? "[]"); } catch { /* ignore */ }
    const input = { seed: `${session.id}#${setKey}`, slot: factSlot(ex), shown };
    const f = (pr ? pickPrFact(input) : null) ?? pickFact(input);
    if (!f) return undefined;
    try { sessionStorage.setItem(key, JSON.stringify([...shown, f.id])); } catch { /* ignore */ }
    return { id: f.id, pr: !!(pr && f.pr) };
  };

  /** "Short on time?": swap the session's plan for the chosen version (or back to the full one) before any set's logged */
  const startWith = async (c: TimeChoice) => {
    if (!db || !session) return;
    const plan = planFromChoice(c);
    const fresh = initialSets(buildCtx(d, plan).plans);
    try {
      const saved = await replanSession(db, session.id, plan, fresh);
      setSession(saved);
    } catch (e) {
      emit("warning");
      showToast(e instanceof Error ? e.message : "Couldn't change the plan");
    }
    setReplanning(false);
    window.scrollTo({ top: 0 });
    if (plan) showToast(`${plan.minutes}-min version, ${plan.changes.length} change${plan.changes.length === 1 ? "" : "s"}`);
  };

  const saveNote = async (exId: string, text: string) => {
    if (!db) return;
    const clean = await saveExerciseNote(db, exId, text);
    setNotes((n) => { const { [exId]: _, ...rest } = n; return clean ? { ...rest, [exId]: clean } : rest; });
    setNoteFor(null);
    showToast(clean ? "Note saved. You'll see it next time too." : "Note removed");
  };

  /** Kit's taken: swap the sets still to do for something that hits the same muscles. */
  const doSwap = async (slotId: string, toId: string | null) => {
    if (!db || !session) return;
    emit("confirm"); // inside the tap
    try {
      setSession(await swapExercise(db, session.id, slotId, toId));
    } catch (e) {
      emit("warning");
      showToast(e instanceof Error ? e.message : "Couldn't swap that");
      return;
    }
    setKp(null);
    setSwapFor(null);
    const p = planById[slotId]!;
    showToast(toId ? `Swapped to ${d.library[toId]?.name}. Rhys will see it.` : `Back to ${p.ref.name}`);
  };

  const workoutNote = useRef<HTMLTextAreaElement>(null);
  const saveSessionNote = async (sessionNote: string) => {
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
    changeRest(null);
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

  const fin = useSubmitState();
  // once it's finished, more taps (while the green shows, before the finish screen) do nothing
  const finished = useRef(false);
  const finish = async () => {
    if (!db || !session || fin.busy || finished.current) return;
    if (!confirmFinish) {
      setConfirmFinish(true);
      emit("selection");
      setTimeout(() => setConfirmFinish(false), 4000);
      return;
    }
    const r = await fin.run(async () => {
      try { await finishSession(db, session.id); }
      catch (e) {
        // finished already (another tap, another tab): that's the outcome wanted, not an error
        if (!/already finished/i.test(String((e as Error)?.message ?? e))) throw e;
      }
      finished.current = true;
      return { ok: true };
    });
    // green for a moment, then the finish screen
    if (r) {
      emit("success");
      window.setTimeout(() => router.push(d.paths.complete(session.id)), submitTok.seeMs);
    }
  };

  const reset = async () => {
    await destroyOfflineDB(OWNER);
    sessionStorage.clear();
    location.reload();
  };

  const fitBase = d.fitBase;
  const nextSet = nextId ? byId[nextId] : null;
  const nextPlan = nextSet ? planById[nextSet.exerciseId] : null;
  const nextExercise = nextSet && nextPlan ? refOf(d, nextSet, nextPlan) : null;
  const bwNext = nextExercise?.loading === "bodyweight";
  const nextVals = nextSet ? valuesOf(nextSet, sets, ctx) : null;

  const proto = (
    <>
      {d.demo && <ProtoBar items={[{ href: "/client", label: "← Today" }, { href: "/client/workout/complete", label: "Completion (demo data) →" }, { href: "/client/check-in", label: "Check-in →" }, { href: "/coach", label: "Coach workspace →" }]} />}
      {d.demo && <button onClick={reset} className="proto-reset" style={{ position: "fixed", left: 12, bottom: 12, zIndex: 100, fontSize: 12, color: "var(--dim)", border: "1px solid var(--line)", padding: "7px 10px", borderRadius: 4 }}>
        Reset demo workout
      </button>}
    </>
  );

  // Escape closes whichever sheet is open (the keypad keeps what was typed, like a tap outside)
  const openSheet = historyFor ? "history" : info ? "info" : calcFor ? "calc" : noteFor ? "note" : planSheet ? "plan" : swapFor ? "swap" : null;
  useDismiss(!!openSheet, () => {
    if (historyFor) setHistoryFor(null);
    else if (info) setInfo(null);
    else if (calcFor) setCalcFor(null);
    else if (noteFor) setNoteFor(null);
    else if (planSheet) setPlanSheet(false);
    else if (swapFor) setSwapFor(null);
  });

  if (replanning && session) {
    return (
      <ClientShell active="train" hideTabs>
        {proto}
        <TimeFitPanel
          base={fitBase}
          allowed={d.timeFit.allowed}
          minMinutes={d.timeFit.minMinutes}
          title={d.workout.title}
          subtitle={d.workout.subtitle}
          initial={session.plan ? { minutes: session.plan.minutes, methods: session.plan.methods } : undefined}
          onStart={startWith}
          onCancel={() => setReplanning(false)}
          startLabel="Use this version"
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
            <Pressable className="icon-btn" data-back="" aria-label="Back to today (your session keeps running)" onClick={() => router.push(d.paths.today)} size="small">
              Back
            </Pressable>
            <div className="wk-title">
              <div className="d-s">{d.workout.title}{d.workout.subtitle ? `  ${d.workout.subtitle}` : ""}</div>
              <div className="clock num">
                <Elapsed since={session.startedAt} />
                {session.plan ? (
                  <Pressable className="ver" size="small" feedback={null} onClick={() => { emit("selection"); setPlanSheet(true); }}><span>{session.plan.minutes}-min version</span></Pressable>
                ) : !locked ? (
                  <Pressable className="ver" size="small" feedback={null} onClick={() => { emit("selection"); setReplanning(true); }}><span>Short on time?</span></Pressable>
                ) : null}
              </div>
            </div>
            <SubmitButton type="button" phase={fin.phase} className="wk-finish" haptic={null} onClick={() => void finish()} style={confirmFinish && fin.phase === "idle" ? { background: "var(--accent)", color: "var(--on-accent)", borderColor: "var(--accent)" } : undefined} busyLabel="Finishing…" doneLabel="Finished">
              {confirmFinish ? (working.length - workingDone > 0 ? `Finish? ${working.length - workingDone} left` : "Tap again to finish") : "Finish workout"}
            </SubmitButton>
          </div>
          <div className="wk-prog">
            <ProgressBar value={workingDone} max={working.length || 1} height={3} label="Working sets completed" />
          </div>
        </header>
        <SectionIntro section="workout" title={d.workout.title} />

        <div className="wk-status">
          <span className="sv" role="status">{claimed.current.size ? "Saving on this device…" : online ? "" : "Offline, still saving on this device"}</span>
          <span className="num"><AnimatedNumber value={workingDone} durationS={0.3} /> / {working.length} working sets</span>
        </div>

        {renderExercises()}

        {rest && factsOn && factById(rest.factId) && (
          <LiftFactLine fact={factById(rest.factId)!} variant="rest" pr={rest.factPr} />
        )}
        <section className="wk-notes">
          <label className="label" htmlFor="wk-notes">Notes for this workout</label>
          <div className="wk-feel" role="group" aria-label="How did the session feel?">
            {["Felt strong", "On plan", "Tough day"].map(label => (
              <button key={label} type="button" className="btn btn-line" aria-pressed={session.notes === label + "." || !!session.notes?.startsWith(label + ".\n")} onClick={() => {
                const field = workoutNote.current;
                if (!field) return;
                const original = field.value.replace(/^(Felt strong|On plan|Tough day)\.(?:\n|$)/, "");
                const next = field.value.startsWith(label + ".") ? original : (label + ".\n" + original).trimEnd();
                if (next.length > field.maxLength) { field.focus(); return; }
                emit("selection");
                field.value = next;
                void saveSessionNote(next);
              }}>{label}</button>
            ))}
          </div>
          <textarea ref={workoutNote} id="wk-notes" key={session.id} defaultValue={session.notes ?? ""} onBlur={(e) => void saveSessionNote(e.currentTarget.value)} rows={3} maxLength={1000} placeholder="How it felt, anything you want Rhys to see…" />
          <div className="t-xs dim">Saved on your phone and sent with your session.</div>
        </section>
      </div>

      {/* bottom dock: rest timer + next set */}
      <div className="dock">
        <AnimatePresence>
          {toast && (
            <motion.div key={toast.key} className="wk-toast" data-record={toast.record ? "pr" : undefined} role="status" initial={{ opacity: 0, y: reduced ? 0 : 12, x: "-50%" }} animate={{ opacity: 1, y: 0, x: "-50%", transition: tween.toast.in }} exit={{ opacity: 0, y: reduced ? 0 : 8, x: "-50%", transition: tween.toast.out }}>
              {toast.record ? <div className="wk-record"><small>Personal record</small>
                <strong>{toast.text}</strong><span>{toast.record}</span></div> : toast.text}
              {toast.undoSetId && (
                <button onClick={() => { const id = toast.undoSetId!; setToast(null); void undo(id); }}>
                  Undo
                </button>
              )}
            </motion.div>
          )}
        </AnimatePresence>
        <AnimatePresence initial={false}>
          {rest && (
            <RestTimer rest={rest} change={changeRest} />
          )}
        </AnimatePresence>
        {nextSet && nextExercise && nextVals ? (
          <div className="dock-next">
            <div className="nx-title">
              <strong>{nextExercise.name}</strong>
              <span>{nextSet.type === "warmup" ? `Warm-up ${nextSet.setIndex + 1}` : labelFor(nextSet)}</span>
            </div>
            <Pressable className="nx-edit" feedback="selection" onClick={() => setKp({ setId: nextSet.id, field: "load" })}>
              <span>{bwNext ? "Added weight" : "Weight"}</span>
              <b className="num">{nextVals.needsLoad ? "Add" : bwNext && !nextVals.loadKg ? "None" : `${nextVals.loadKg} kg`}</b>
            </Pressable>
            <Pressable className="nx-edit" feedback="selection" onClick={() => setKp({ setId: nextSet.id, field: "reps" })}>
              <span>Reps</span>
              <b className="num">{nextVals.reps}</b>
            </Pressable>
            <Pressable className="btn btn-accent log-btn" size="large" feedback={null}
              disabled={tapGuard}
              onClick={() => {
                if (!nextVals.needsLoad) setTapGuard(true);
                void logSet(nextSet.id);
              }}
              aria-label={nextVals.needsLoad ? undefined : `Log set, ${labelFor(nextSet)}, ${bwNext ? "bodyweight plus " : ""}${nextVals.loadKg} kilograms for ${nextVals.reps} reps`}>
              {nextVals.needsLoad ? "Add weight" : "Log set"}
            </Pressable>
          </div>
        ) : (
          <SubmitButton disabled={tapGuard} type="button" phase={fin.phase} className="btn btn-accent btn-lg btn-block" haptic={null} onClick={() => void finish()} busyLabel="Finishing…" doneLabel="Finished">
            {confirmFinish ? "Tap again to finish" : "Finish workout"}
          </SubmitButton>
        )}
      </div>


      <AnimatePresence>{kp && renderKeypad()}</AnimatePresence>
      <AnimatePresence>{historyFor && sheet("history", "Exercise history", () => setHistoryFor(null),
        <ExerciseHistory exercise={historyFor} history={d.history} />)}</AnimatePresence>
      <AnimatePresence>{info && renderInfo(info)}</AnimatePresence>
      <AnimatePresence>{calcFor && renderCalc(calcFor)}</AnimatePresence>
      <AnimatePresence>{noteFor && renderNote()}</AnimatePresence>
      <AnimatePresence>{planSheet && session.plan && renderPlan(session.plan)}</AnimatePresence>
      <AnimatePresence>{swapFor && renderSwap(swapFor)}</AnimatePresence>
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
    const cur = currentRef(d, p, exSets);
    const swapped = cur.id !== p.ref.id;
    const bw = cur.loading === "bodyweight";
    return (
      <div key={p.ref.id} id={`ex-${p.ref.id}`} className="ex-anchor" style={inSuperset ? { paddingTop: 18 } : undefined}>
        <div className="ex-head">
          <div className="ex-n">{num.toUpperCase()}</div>
          <div>
            <button type="button" className="history-link" aria-haspopup="dialog"
              aria-label={`History for ${cur.name}`} onClick={() => { emit("selection"); setHistoryFor(cur); }}>
              <span className="ex-name">{cur.name}</span><span className="history-label">History</span>
            </button>
            {(swapped || loadingNote(cur) !== "total kg") && <div className="ex-sub">{swapped && <span className="ex-swapped">Swapped from {p.ref.name}, </span>}{loadingNote(cur)}</div>}
          </div>
          <Pressable className="ex-more" aria-label={`Tools for ${cur.name}`} aria-haspopup="dialog" onClick={() => setInfo(p.ref.id)} size="small">Tools</Pressable>
        </div>
        {(() => {
          const sum = summariseSets(p.sets);
          return (
            <div className="ex-plan" aria-label={`${cur.name}: what Rhys has planned`}>
              {sum.kinds.map((k) => <span key={k.type} className="set-chip" data-set={k.type}>{k.text}</span>)}
              {(sum.reps || sum.rest) && <span className="ex-plan-t">{[sum.reps, sum.rest].filter(Boolean).join(", ")}</span>}
            </div>
          );
        })()}
        {notes[cur.id] && (
          <div className="ex-mynote"><FoldText lead="Your note" text={notes[cur.id]!} /><button type="button" className="ex-mynote-edit" onClick={() => setNoteFor({ exId: cur.id, text: notes[cur.id]! })}>Edit</button></div>
        )}
        {p.note && !swapped && (
          <div className="ex-cue"><FoldText lead="Rhys:" text={p.note} /></div>
        )}
        {renderAim(p, exSets)}
        <div className="sets" role="table" aria-label={`${cur.name} sets`}>
          <div className="set-h" role="row"><span>Set</span><span>Last time</span><span>{bw ? "Added kg" : "Weight kg"}</span><span>Reps</span><span title="Reps in reserve: how many more you could have done">In the tank</span><span>Done</span></div>
          {exSets.map((s) => {
            const v = valuesOf(s, sets, ctx);
            const last = lastOf(d, p, s);
            const sbw = refOf(d, s, p).loading === "bodyweight";
            const isNext = s.id === nextId;
            const done = !!s.completedAt;
            return (
              <Fragment key={s.id}>
              <SetRow done={done && !claimed.current.has(s.id)} isNext={isNext}>
                <span className={`st ${s.type}`} data-set={s.type}>{s.type === "top" ? "TOP" : s.type === "backoff" ? "B/O" : s.type === "warmup" ? `W${s.setIndex + 1}` : s.type === "amrap" ? "MAX" : s.type === "restpause" ? "RP" : s.type === "cluster" ? "CL" : labelFor(s).replace("Set ", "")}</span>
                <span className="prev num">{s.prescription?.technique ? techShort(s) : last ? `${fmtLoad(last.loadKg, sbw)} × ${last.reps}` : "N/A"}</span>
                <button className={`cell num ${v.enteredLoad ? "entered" : "suggested"} ${kp?.setId === s.id && kp.field === "load" ? "active" : ""}`} onClick={() => { emit("selection"); setKp({ setId: s.id, field: "load" }); }} aria-label={v.needsLoad ? "Load, not set yet" : `Load, ${v.loadKg} kilograms${v.enteredLoad ? "" : " suggested"}`}>
                  {v.needsLoad ? "?" : fmtLoad(v.loadKg, sbw)}
                </button>
                <button className={`cell num ${v.enteredReps ? "entered" : "suggested"} ${kp?.setId === s.id && kp.field === "reps" ? "active" : ""}`} onClick={() => { emit("selection"); setKp({ setId: s.id, field: "reps" }); }} aria-label={`Reps, ${v.reps}${v.enteredReps ? "" : " suggested"}`}>
                  {v.reps}
                </button>
                {prSets[s.id] ? <motion.span className="pr-tag" initial={{ scale: ui.enterScale, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={tween.popover.in} title={prSets[s.id]}>PR</motion.span> : <span className="cell rir num">{s.prescription?.rir ?? "–"}</span>}
                <button type="button" className="tick" aria-pressed={done} aria-label={done ? "Undo set" : "Log set with these values"} onClick={() => (done ? undo(s.id) : logSet(s.id))}>
                  <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M4.5 12.5l5 5L19.5 7" fill="none" stroke="currentColor" strokeWidth="3" pathLength="1" />
                  </svg>
                </button>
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
    return (
      <SetKeypad key={s.id} s={s} exercise={refOf(d, s, planById[s.exerciseId]!)} label={labelFor(s)}
        v={valuesOf(s, sets, ctx)} field={kp.field} commitField={commitField}
        resetToSuggestion={resetToSuggestion} onField={field => setKp({ setId: s.id, field })} close={() => setKp(null)} />
    );
  }

  function sheet(key: string, label: string, onClose: () => void, children: React.ReactNode) {
    return (
      <>
        <motion.div className="scrim" key={`${key}-scrim`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
        <motion.div className="sheet" key={`${key}-sheet`} role="dialog" aria-label={label} initial={{ y: "100%", x: "-50%" }} animate={{ y: 0, x: "-50%", transition: tween.sheet.in }} exit={{ y: "100%", x: "-50%", transition: tween.sheet.out }}
          drag={key === "history" ? false : "y"} style={key === "history" ? { touchAction: "pan-y" } : undefined} dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0.05, bottom: 0.7 }} onDragEnd={(_, i) => { if (i.offset.y > 90) onClose(); }}>
          <div className="grab" />
          <CloseX onClose={onClose} />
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
    const ref = refOf(d, s, p);
    const bw = ref.loading === "bodyweight";
    const last = lastOf(d, p, s);
    const presc = p.sets[s.setIndex]!;
    const b = basisFor(d, p, ref.id);
    const effort = presc.rir === 0 ? "Aim for technical failure. Stop when you can’t do another clean rep."
      : presc.rir == null ? "" : `Leave ${presc.rir} ${presc.rir === 1 ? "rep" : "reps"} in the tank.`;
    if (v.needsLoad) {
      return (
        <div className="ex-aim">
          <span className="label">First time</span>
          <span className="muted">Choose a weight for {presc.repsMin === presc.repsMax ? presc.repsMax : `${presc.repsMin}–${presc.repsMax}`} reps. {effort} Tap ? to enter the weight.</span>
        </div>
      );
    }
    const why = (() => {
      switch (v.suggested.why) {
        case "add_load": return `You hit ${last?.reps ?? presc.repsMax} last time. Go up ${ref.incrementKg} kg.`;
        case "add_rep": return "Keep the weight. Aim for one more rep.";
        case "repeat": return `Keep the weight and aim for ${presc.repsMin} reps.`;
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
        {!(v.enteredLoad || v.enteredReps) && why && <span className="muted">{why}</span>}
        {presc.rir === 0 && !presc.technique && <span className="muted">{effort}</span>}
      </div>
    );
  }

  function renderCalc(exId: string) {
    const p = planById[exId]!;
    const cur = currentRef(d, p, sets.filter((x) => x.exerciseId === exId));
    const b = basisFor(d, p, cur.id);
    const target = ORDER.map((id) => byId[id]!).find((x) => x && x.exerciseId === exId && !x.completedAt && x.type !== "warmup");
    const presc = target ? p.sets[target.setIndex]! : p.sets.find((x) => x.type !== "warmup")!;
    const rir = presc.rir ?? 1;
    return sheet("calc", `${cur.name} load calculator`, () => setCalcFor(null), (
      <CalcBody
        key={cur.id}
        name={cur.name}
        increment={cur.incrementKg}
        basis={b}
        rir={rir}
        repsMin={presc.repsMin}
        repsMax={presc.repsMax}
        bodyweight={cur.loading === "bodyweight"}
        targetLabel={target ? calcTarget(labelFor(target)) : null}
        plates={calcPlates(cur)}
        onUse={(load, reps) => void applyCalc(exId, load, reps)}
      />
    ));
  }

  function renderNote() {
    if (!noteFor) return null;
    const name = d.library[noteFor.exId]?.name ?? noteFor.exId;
    return sheet("note", `Note for ${name}`, () => setNoteFor(null), (
      <>
        <div className="label accent">Your note, {name}</div>
        <p className="t-xs muted" style={{ margin: "6px 0 10px" }}>Seat height, grip, which pin. It'll be here every time you do this one, and Rhys can see it.</p>
        <textarea className="note-input" ref={noteInput} defaultValue={noteFor.text} maxLength={500} rows={4} placeholder="e.g. Seat 4, pin 3. Left shoulder felt better with a narrower grip." />
        <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
          {notes[noteFor.exId] && <button className="btn btn-line" onClick={() => saveNote(noteFor.exId, "")}>Delete</button>}
          <Pressable className="btn btn-accent" style={{ flex: 1 }} feedback="confirm" onClick={() => saveNote(noteFor.exId, noteInput.current?.value ?? noteFor.text)}>Save note</Pressable>
        </div>
      </>
    ));
  }

  function renderPlan(plan: SessionPlan) {
    return sheet("plan", "Today's version", () => setPlanSheet(false), (
      <>
        <div className="label accent">Today&apos;s version</div>
        <h3 className="d-m" style={{ margin: "4px 0 2px" }}>{plan.minutes} minutes</h3>
        <div className="t-s muted">About {Math.round(plan.estimateSec / 60)} min instead of ~{d.plannedMinutes}. Rhys will see this version on your log.</div>
        {plan.changes.length ? <ChangeList changes={plan.changes} /> : <p className="t-s muted">Nothing needed changing.</p>}
        {locked ? (
          <p className="t-xs dim" style={{ marginTop: 10 }}>Locked once you&apos;ve logged a set, so your log matches what you actually did.</p>
        ) : (
          <button className="btn btn-line btn-block" style={{ marginTop: 12 }} onClick={() => { setPlanSheet(false); setReplanning(true); }}>Change time or options</button>
        )}
      </>
    ));
  }

  function renderInfo(exId: string) {
    const p = planById[exId]!;
    const slotSets = sets.filter((x) => x.exerciseId === exId);
    const cur = currentRef(d, p, slotSets);
    return (
      <>
        <motion.div className="scrim" key="iscrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setInfo(null)} />
        <motion.div className="sheet" key="isheet" role="dialog" aria-label={`${cur.name} details`} initial={{ y: "100%", x: "-50%" }} animate={{ y: 0, x: "-50%", transition: tween.sheet.in }} exit={{ y: "100%", x: "-50%", transition: tween.sheet.out }}
          drag="y" dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0.05, bottom: 0.7 }} onDragEnd={(_, i) => { if (i.offset.y > 90) setInfo(null); }}>
          <div className="grab" />
          <CloseX onClose={() => setInfo(null)} />
          <div className="info">
            <div className="label accent">{cur.equipment}</div>
            <h3 className="d-m">{cur.name}</h3>
            <p className="t-s muted">{musclesLabel(cur)}</p>
            <div className="exercise-options">
              <button type="button" onClick={() => { emit("selection"); setInfo(null); setCalcFor(exId); }}>Calculator</button>
              <button type="button" onClick={() => { emit("selection"); setInfo(null); setNoteFor({ exId: cur.id, text: notes[cur.id] ?? "" }); }}>{notes[cur.id] ? "Edit note" : "Add note"}</button>
              {slotSets.some(x => !x.completedAt) && <button type="button" aria-label={`Swap ${cur.name}`} onClick={() => { emit("selection"); setInfo(null); setSwapFor(exId); }}>Swap</button>}
            </div>
            <DemoPlayer url={content.demos[cur.id] || cur.demo?.url} label={content.demos[cur.id] ? undefined : cur.demo?.label} name={cur.name} clip={cur.clip} />
            <div className="label">Cues</div>
            <ol>{cur.cues.map((c) => <li key={c}>{c}</li>)}</ol>
          </div>
        </motion.div>
      </>
    );
  }

  function renderSwap(slotId: string) {
    const p = planById[slotId]!;
    const slotSets = sets.filter((x) => x.exerciseId === slotId);
    const open = slotSets.filter((x) => !x.completedAt);
    const logged = slotSets.length - open.length;
    const cur = currentRef(d, p, slotSets);
    const needs = techniquesInUse(open.map((x) => x.prescription));
    const options = swapOptions(p.ref, d.library, ruleFor(swapRules, p.ref.id), { needs }).filter((o) => o.ex.id !== cur.id);
    const picks = options.filter((o) => o.source === "rhys");
    const matches = options.filter((o) => o.source === "match");
    const lastLine = (id: string) => {
      const h = id === p.ref.id ? { sets: p.last.filter((_, i) => p.sets[i]?.type !== "warmup") } : d.altHistory[id];
      const top = h?.sets[0];
      const e = d.library[id]!;
      return top ? `Last time ${e.loading === "bodyweight" ? "BW" : fmtKg(top.loadKg)} × ${top.reps}` : "Not done it before";
    };
    const row = (e: LibraryExercise, tag?: string) => (
      <Pressable key={e.id} className="swap-opt" size="large" feedback={null} onClick={() => void doSwap(slotId, e.id === p.ref.id ? null : e.id)}>
        <span className="so-main">
          <span className="so-name">{e.name}</span>
          <span className="so-sub">{e.equipment}, {musclesLabel({ primary: e.primary })}</span>
        </span>
        <span className="so-side">
          {tag && <span className="so-tag">{tag}</span>}
          <span className="so-last num">{lastLine(e.id)}</span>
        </span>
      </Pressable>
    );
    return sheet("swap", `Swap ${cur.name}`, () => setSwapFor(null), (
      <>
        <div className="label accent">Swap, {cur.name}</div>
        <h3 className="d-m" style={{ margin: "4px 0 4px" }}>Kit taken?</h3>
        <p className="t-xs muted" style={{ margin: "0 0 12px" }}>
          Do one of these instead. Sets, reps and rest don&apos;t change, and the weights come from the last time you did it.
          {logged > 0 && <> Your {logged} logged set{logged === 1 ? "" : "s"} stay{logged === 1 ? "s" : ""} as {refOf(d, slotSets.find((x) => x.completedAt)!, p).name}.</>}
        </p>
        {cur.id !== p.ref.id && (
          <>
            <div className="label" style={{ marginBottom: 6 }}>In your programme</div>
            {row(p.ref, "Back to this")}
          </>
        )}
        {picks.length > 0 && <div className="label" style={{ margin: "12px 0 6px" }}>Rhys&apos;s picks</div>}
        {picks.map((o) => row(o.ex))}
        {matches.length > 0 && <div className="label" style={{ margin: "12px 0 6px" }}>Also hits the same muscles</div>}
        {matches.map((o) => row(o.ex))}
        {options.length === 0 && cur.id === p.ref.id && <p className="t-s muted">Nothing set up for this one yet. Message Rhys to get some added.</p>}
        {needs.length > 0 && (
          <p className="t-xs dim" style={{ marginTop: 10 }}>
            Only showing ones Rhys allows {needs.map((t) => (t === "rest_pause" ? "rest-pause" : "clusters")).join(" and ")} on, because today&apos;s version uses {needs.length > 1 ? "them" : "it"}.
          </p>
        )}
      </>
    ));
  }
}

/** "Top set" -> "top set", "Set 2" -> "set 2", "Back-off" -> "back-off set". */
/** Plate maths for a bar or a plate-loaded machine. Not a Smith machine: its bar weighs whatever that machine weighs. */
const calcPlates = (ref: LibraryExercise): PlateKind | null => {
  const k = plateKind(ref);
  return k === "barbell" && /smith/i.test(`${ref.equipment} ${ref.name}`) ? null : k;
};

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
function CalcBody({ name, increment, basis, rir, repsMin, repsMax, bodyweight, targetLabel, plates, onUse }: {
  name: string; increment: number; basis: ReturnType<typeof basisFor>; rir: number; repsMin: number; repsMax: number; bodyweight: boolean; targetLabel: string | null;
  /** a bar or a plate-loaded machine: show what goes on each side */
  plates: PlateKind | null;
  onUse: (loadKg: number, reps: number) => void;
}) {
  const [load, setLoad] = useState(basis ? String(basis.loadKg) : "");
  const [reps, setReps] = useState(basis ? String(basis.reps) : "");
  const [r, setR] = useState(String(basis?.rir ?? rir));
  if (bodyweight) return <><div className="label accent">Calculator, {name}</div><p className="t-s muted">Bodyweight lifts are tracked by reps. Add weight once you pass {repsMax} clean reps.</p></>;
  const L = Number(load), N = Number(reps), K = Number(r) || 0;
  const e1rm = L > 0 && N > 0 && N <= 12 ? e1rmWithRir({ loadKg: L, reps: N, rir: K }) : 0;
  const reps2 = Array.from(new Set([repsMin, Math.round((repsMin + repsMax) / 2), repsMax, 5, 12])).filter((x) => x > 0).sort((a, b) => a - b);
  const rows = e1rm ? loadTable(e1rm, rir, increment, reps2) : [];
  // plate maths for the heaviest row in Rhys's range
  const top = rows.find((row) => row.reps >= repsMin && row.reps <= repsMax);
  const stack = plates && top ? platesPerSide(top.loadKg, plates) : null;
  return (
    <>
      <div className="label accent">Calculator, {name}</div>
      <p className="t-xs muted" style={{ margin: "6px 0 12px" }}>
        {basis ? <>Starts from your best recent set. Change it to any set you&apos;ve done.</> : <>Type a recent set to get targets.</>}
      </p>
      <div className="calc-in">
        <label><span>kg</span><input inputMode="decimal" value={load} onChange={(e) => setLoad(e.target.value.replace(/[^0-9.]/g, ""))} aria-label="Load in kg" /></label>
        <span className="x">×</span>
        <label><span>reps</span><input inputMode="numeric" value={reps} onChange={(e) => setReps(e.target.value.replace(/\D/g, ""))} aria-label="Reps" /></label>
        <label><span>reps left</span><input inputMode="numeric" value={r} onChange={(e) => setR(e.target.value.replace(/\D/g, ""))} aria-label="Reps in reserve" /></label>
      </div>
      {N > 12 && <p className="t-xs" style={{ color: "var(--attention)" }}>Use a set of 12 reps or fewer. Any higher and the estimate is guesswork.</p>}
      {e1rm > 0 && (
        <>
          <div className="calc-sum">Estimated max <b className="num">{Math.round(e1rm * 10) / 10}kg</b>, targets leave {rir} rep{rir === 1 ? "" : "s"} in the tank, rounded down to {increment}kg</div>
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
          {stack && top && <PlateStackView stack={stack} loadKg={top.loadKg} reps={top.reps} play />}
          <p className="t-xs dim" style={{ marginTop: 10 }}>It's a guide. If it moves quicker than you expect, put more on. You can always type your own numbers in.</p>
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

function loadingNote(ref: LibraryExercise) {
  switch (ref.loading) {
    case "per_hand_pair": return "kg per dumbbell";
    case "unilateral_per_side": return "kg per side";
    case "plate_loaded_per_side": return "plates per side";
    case "bodyweight": return "bodyweight + added";
    case "assisted": return "assistance kg";
    default: return "total kg";
  }
}

// Draft digits stay inside the sheet so editing a set does not redraw every exercise.
function SetKeypad({ s, exercise, label, v, field, commitField, resetToSuggestion, onField, close }: {
  s: LoggedSet;
  exercise: LibraryExercise;
  label: string;
  v: ReturnType<typeof valuesOf>;
  field: Field;
  commitField: (id: string, field: Field, raw: string) => Promise<void>;
  resetToSuggestion: (id: string) => Promise<void>;
  onField: (field: Field) => void;
  close: () => void;
}) {
  const { emit } = useFeedback();
  const [buf, setBuf] = useState("");
  const present = useIsPresent();
  const saving = useRef(false);
  const bw = exercise.loading === "bodyweight";
  const shown = (f: Field) => (field === f && buf !== "" ? buf : f === "load" ? fmtLoad(v.loadKg, bw) : String(v.reps));
  const press = (k: string) => {
    if (saving.current) return;
    emit("selection");
    setBuf((b) => {
      if (k === "del") b = b.slice(0, -1);
      else if (k === ".") b = field === "reps" || b.includes(".") ? b : (b || "0") + ".";
      else b = (b + k).slice(0, 6);
      return b;
    });
  };
  const step = (dir: 1 | -1) => {
    if (saving.current) return;
    emit("selection");
    const base = buf !== "" ? Number(buf) : field === "load" ? v.loadKg : v.reps;
    const inc = field === "load" ? exercise.incrementKg : 1;
    const nv = Math.max(0, Math.round((base + dir * inc) * 100) / 100);
    setBuf(String(nv));
  };
  const switchTo = async (next: Field | null) => {
    if (next === field || saving.current) return;
    saving.current = true;
    try {
      await commitField(s.id, field, buf);
      if (next) {
        setBuf("");
        onField(next);
      } else close();
    } finally {
      saving.current = false;
    }
  };
  useDismiss(present, () => { void switchTo(null); });
  return (
    <>
      <motion.div className="scrim" key="scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => void switchTo(null)} />
      <motion.div
        className="sheet"
        key="sheet"
        role="dialog"
        aria-label="Enter set values"
        initial={{ y: "100%", x: "-50%" }}
        animate={{ y: 0, x: "-50%", transition: tween.sheet.in }}
        exit={{ y: "100%", x: "-50%", transition: tween.sheet.out }}
        drag="y"
        dragConstraints={{ top: 0, bottom: 0 }}
        dragElastic={{ top: 0.05, bottom: 0.7 }}
        onDragEnd={(_, info) => { if (info.offset.y > 90 || info.velocity.y > 600) { void switchTo(null); } }}
      >
        <div className="grab" />
        <div className="kp-head">
          <div>
            <div className="kp-ctx">{exercise.name}, {s.type === "warmup" ? `warm-up ${s.setIndex + 1}` : label}</div>
            <div className="kp-fields">
              {(["load", "reps"] as Field[]).map((f) => (
                <button key={f} className={`kp-field ${field === f ? "on" : ""}`} onClick={() => { if (f !== field) emit("selection"); void switchTo(f); }}>
                  <div className="fl">{f === "load" ? (bw ? "ADDED KG" : "KG") : "REPS"}</div>
                  <div className="fv num" style={{ color: field === f && buf === "" ? "var(--muted-2)" : undefined }}>
                    {shown(f)}{field === f && <span className="caret" />}
                  </div>
                </button>
              ))}
            </div>
          </div>
          <div className="t-xs dim" style={{ textAlign: "right" }}>
            {s.prescription && <>
              Target<br />
              <span className="num" style={{ color: "var(--muted)" }}>
                {s.prescription.repsMin === s.prescription.repsMax ? s.prescription.repsMin : `${s.prescription.repsMin}–${s.prescription.repsMax}`} reps
                {s.prescription.rir != null && <><br />{s.prescription.rir} in reserve</>}
              </span>
            </>}
            {(v.enteredLoad || v.enteredReps) && (
              <button className="kp-reset" onClick={() => resetToSuggestion(s.id)}>Use suggested <span className="num">{fmtLoad(v.suggested.loadKg, bw)} × {v.suggested.reps}</span></button>
            )}
          </div>
        </div>
        <div className="kp">
          {["7", "8", "9"].map((k) => <Key key={k} onPress={() => press(k)}>{k}</Key>)}
          <Key className="fn" onPress={() => step(1)}>+{field === "load" ? exercise.incrementKg : 1}</Key>
          {["4", "5", "6"].map((k) => <Key key={k} onPress={() => press(k)}>{k}</Key>)}
          <Key className="fn" onPress={() => step(-1)}>−{field === "load" ? exercise.incrementKg : 1}</Key>
          {["1", "2", "3"].map((k) => <Key key={k} onPress={() => press(k)}>{k}</Key>)}
          <Key className="go" onPress={() => { emit("confirm"); void switchTo(field === "load" ? "reps" : null); }}>{field === "load" ? "Next" : "Done"}</Key>
          <Key onPress={() => press(".")} disabled={field === "reps"}>.</Key>
          <Key onPress={() => press("0")}>0</Key>
          <Key className="fn" onPress={() => press("del")} aria-label="Delete">⌫</Key>
        </div>
      </motion.div>
    </>
  );
}

function Key({ children, onPress, className = "", disabled, ...rest }: { children: React.ReactNode; onPress: () => void; className?: string; disabled?: boolean; "aria-label"?: string }) {
  return (
    <button type="button" className={`key ${className}`} onClick={onPress} disabled={disabled} style={disabled ? { opacity: 0.3 } : undefined} {...rest}>
      {children}
    </button>
  );
}

/** A set row. Completing pulses the accent wash once and pops the check (level 2). */
function SetRow({ done, isNext, children }: { done: boolean; isNext: boolean; children: React.ReactNode }) {
  const flash = useRef<HTMLSpanElement>(null);
  const prevDone = useRef(done);
  useEffect(() => {
    if (done && !prevDone.current && document.documentElement.dataset.motion !== "less") {
      flash.current?.animate?.([{ opacity: 0 }, { opacity: 1, offset: .15 }, { opacity: 0 }], 440);
    }
    prevDone.current = done;
  }, [done]);
  return (
    <div role="row" className={`set ${done ? "done" : ""} ${isNext ? "next" : ""}`}>
      <span className="bg" ref={flash} />
      {children}
    </div>
  );
}


function ExerciseHistory({ exercise, history }: { exercise: LibraryExercise; history: LoggedSet[] }) {
  const days = new Map<string, string[]>();
  const bw = exercise.loading === "bodyweight";
  const date = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/London" });
  const recent = history.filter(s => performedId(s) === exercise.id && s.type !== "warmup" && s.completedAt && s.reps != null && s.loadKg != null)
    .sort((a,b) => b.completedAt!.localeCompare(a.completedAt!) || b.setIndex - a.setIndex);
  for (const s of recent) {
    const day = date.format(new Date(s.completedAt!));
    if (!days.has(day) && days.size === 6) break;
    const sets = days.get(day) ?? [];
    sets.unshift(`${fmtLoad(s.loadKg!, bw)}${bw && !s.loadKg ? "" : " kg"} × ${s.reps}`);
    days.set(day, sets);
  }
  return <div className="lift-history">
    <h2>{exercise.name}</h2>
    <p className="muted">{days.size ? "Recent working sets, weight × reps" : "Your working sets will appear here after your first session."}</p>
    {Array.from(days, ([day, sets]) => <div key={day}><strong>{day}</strong><p className="num">{sets.join("  ,   ")}</p></div>)}
  </div>;
}
