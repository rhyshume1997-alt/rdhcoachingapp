import type { SetPrescription } from "./types";

/**
 * Fit a session into the time a client has.
 *
 * Deterministic and explainable. Every change is listed with the time it saves, so the
 * client sees exactly what moved and Rhys sees which version was trained. Rules:
 * - Warm-ups and top sets are never removed or turned into techniques.
 * - Methods run in order of least change first (supersets, shorter rest, rest-pause,
 *   clusters, fewer sets) and stop as soon as the session fits.
 * - Only methods the coach allows for the exercise or programme are used.
 * - Working sets never drop below two per exercise.
 */

export type FitMethod = "superset" | "shorter_rest" | "rest_pause" | "cluster" | "fewer_sets";
export const FIT_ORDER: FitMethod[] = ["superset", "shorter_rest", "rest_pause", "cluster", "fewer_sets"];

export type MovementPattern = "push" | "pull" | "legs" | "hinge" | "delts" | "arms" | "core";

export interface FitSet extends SetPrescription {
  /** Index of the original prescribed set this one comes from (history lookup). */
  src: number;
}

export interface FitExercise {
  id: string;
  name: string;
  pattern: MovementPattern;
  /** Heavy multi-joint lift: keeps a longer rest floor. */
  compound: boolean;
  /** Methods Rhys allows on this exercise (superset, shorter rest and fewer sets are programme wide). */
  techniques?: ("rest_pause" | "cluster")[];
  supersetGroup?: string;
  sets: FitSet[];
}

export interface FitChange {
  method: FitMethod;
  exerciseIds: string[];
  text: string;
  savedSec: number;
}

export interface FitResult {
  exercises: FitExercise[];
  originalSec: number;
  estimateSec: number;
  targetSec: number;
  fits: boolean;
  changes: FitChange[];
}

// Time model. Deliberately simple and conservative; calibrated so a typical 6 exercise upper
// session lands near the coach's own estimate.
export const TIME = { secPerRep: 4, setSetup: 20, transition: 45 } as const;

const avgReps = (s: SetPrescription) => (s.repsMin + s.repsMax) / 2;

function workSeconds(s: SetPrescription): number {
  const t = s.technique;
  if (t?.kind === "restpause") {
    const activation = avgReps(s);
    const mini = Math.max(2, Math.round(activation * 0.35));
    return TIME.setSetup + (activation + mini * t.miniSets) * TIME.secPerRep + t.pauseSeconds * t.miniSets;
  }
  if (t?.kind === "cluster") {
    return TIME.setSetup + t.clusters * t.repsPerCluster * TIME.secPerRep + (t.clusters - 1) * t.intraRestSeconds;
  }
  return TIME.setSetup + avgReps(s) * TIME.secPerRep;
}

/** Blocks in logging order: a superset group is one block whose rounds alternate exercises. */
function blocks(exs: FitExercise[]): FitExercise[][] {
  const out: FitExercise[][] = [];
  const seen = new Set<string>();
  for (const e of exs) {
    if (seen.has(e.id)) continue;
    const group = e.supersetGroup ? exs.filter((x) => x.supersetGroup === e.supersetGroup) : [e];
    group.forEach((g) => seen.add(g.id));
    out.push(group);
  }
  return out;
}

export function estimateSeconds(exs: FitExercise[]): number {
  let total = 0;
  const bs = blocks(exs);
  bs.forEach((group, bi) => {
    const rounds = Math.max(...group.map((g) => g.sets.length));
    for (let r = 0; r < rounds; r++) {
      const inRound = group.map((g) => g.sets[r]).filter((s): s is FitSet => !!s);
      for (const s of inRound) total += workSeconds(s);
      // superset partners go back to back; rest once after the round
      const lastRound = r === rounds - 1;
      if (!(lastRound && bi === bs.length - 1)) total += Math.max(0, ...inRound.map((s) => s.restSeconds ?? 90));
    }
    if (bi < bs.length - 1) total += TIME.transition;
  });
  return Math.round(total);
}

const COMPATIBLE: Record<MovementPattern, MovementPattern[]> = {
  push: ["pull", "legs", "hinge", "core"],
  pull: ["push", "legs", "delts", "arms", "core"],
  legs: ["push", "pull", "delts", "arms", "core"],
  hinge: ["push", "delts", "arms", "core"],
  delts: ["pull", "legs", "hinge", "core"],
  arms: ["pull", "legs", "hinge", "core"],
  core: ["push", "pull", "legs", "hinge", "delts", "arms"],
};

const isHeavy = (e: FitExercise) => e.sets.some((s) => s.type === "top");
const working = (e: FitExercise) => e.sets.filter((s) => s.type !== "warmup");
const clone = (exs: FitExercise[]): FitExercise[] => exs.map((e) => ({ ...e, sets: e.sets.map((s) => ({ ...s })) }));
const roundTo15 = (n: number) => Math.round(n / 15) * 15;

type Step = (exs: FitExercise[], target: number) => { exs: FitExercise[]; changes: Omit<FitChange, "savedSec">[] }[];

/**
 * Each method yields a list of candidate steps (smallest first). The fitter applies one step
 * at a time and re-estimates, so it never does more than needed.
 */
const METHODS: Record<FitMethod, Step> = {
  superset(exs) {
    const steps: ReturnType<Step> = [];
    let cur = clone(exs);
    const used = new Set(cur.filter((e) => e.supersetGroup).map((e) => e.supersetGroup!));
    let letter = "B";
    for (let i = 0; i < cur.length - 1; i++) {
      const a = cur[i]!;
      const b = cur[i + 1]!;
      if (a.supersetGroup || b.supersetGroup || isHeavy(a) || isHeavy(b)) continue;
      if (!COMPATIBLE[a.pattern].includes(b.pattern)) continue;
      while (used.has(letter)) letter = String.fromCharCode(letter.charCodeAt(0) + 1);
      used.add(letter);
      cur = clone(cur);
      cur[i]!.supersetGroup = letter;
      cur[i + 1]!.supersetGroup = letter;
      steps.push({ exs: cur, changes: [{ method: "superset", exerciseIds: [a.id, b.id], text: `${a.name} + ${b.name} become a superset. Alternate sets, rest after both.` }] });
      i++;
    }
    return steps;
  },
  shorter_rest(exs) {
    const cur = clone(exs);
    let changed = false;
    for (const e of cur)
      for (const s of e.sets) {
        if (s.restSeconds == null || s.restSeconds === 0) continue;
        const floor = s.type === "top" ? 120 : e.compound ? 90 : 45;
        const next = Math.max(floor, roundTo15(s.restSeconds * 0.67));
        if (next < s.restSeconds) { s.restSeconds = next; changed = true; }
      }
    return changed ? [{ exs: cur, changes: [{ method: "shorter_rest", exerciseIds: [], text: "Rest cut by about a third. Heavy sets keep at least 2 minutes, other compounds 90 seconds." }] }] : [];
  },
  rest_pause(exs) {
    const steps: ReturnType<Step> = [];
    let cur = clone(exs);
    for (let i = cur.length - 1; i >= 0; i--) {
      const e = cur[i]!;
      if (!e.techniques?.includes("rest_pause")) continue;
      const w = working(e).filter((s) => s.type === "straight" && !s.technique);
      if (w.length < 3) continue;
      cur = clone(cur);
      const ex = cur[i]!;
      const folded = new Set(w.slice(1).map((s) => s.src));
      const rp: FitSet = { ...w[0]!, src: w[1]!.src, type: "restpause", technique: { kind: "restpause", miniSets: w.length - 1, pauseSeconds: 15 } };
      const kept = ex.sets.filter((s) => !folded.has(s.src));
      const at = kept.findIndex((s) => s.src === w[0]!.src);
      ex.sets = [...kept.slice(0, at + 1), rp, ...kept.slice(at + 1)];
      steps.push({ exs: cur, changes: [{ method: "rest_pause", exerciseIds: [e.id], text: `${e.name}: last ${w.length - 1} sets become 1 rest-pause set. Go to 1 rep shy, breathe 15 seconds, then ${w.length - 1} mini-sets.` }] });
    }
    return steps;
  },
  cluster(exs) {
    const steps: ReturnType<Step> = [];
    let cur = clone(exs);
    for (let i = cur.length - 1; i >= 0; i--) {
      const e = cur[i]!;
      if (!e.techniques?.includes("cluster")) continue;
      const candidates = e.sets.filter((s) => (s.type === "backoff" || s.type === "straight" || s.type === "amrap") && !s.technique);
      // something else must remain (normally the top set), so the exercise keeps 2+ working sets
      if (candidates.length < 2 || working(e).length - candidates.length < 1) continue;
      cur = clone(cur);
      const ex = cur[i]!;
      const totalReps = candidates.reduce((n, s) => n + s.repsMin, 0);
      const clusters = 4;
      const per = Math.max(2, Math.ceil(totalReps / clusters));
      const first = candidates[0]!;
      const cl: FitSet = { ...first, type: "cluster", technique: { kind: "cluster", clusters, repsPerCluster: per, intraRestSeconds: 20 } };
      const replaced = new Set(candidates.map((s) => s.src));
      ex.sets = [...ex.sets.filter((s) => !replaced.has(s.src)), cl];
      steps.push({ exs: cur, changes: [{ method: "cluster", exerciseIds: [e.id], text: `${e.name}: ${candidates.length} sets become 1 cluster set, ${clusters} × ${per} at the same weight with 20 seconds between.` }] });
    }
    return steps;
  },
  fewer_sets(exs) {
    const steps: ReturnType<Step> = [];
    let cur = clone(exs);
    for (let i = cur.length - 1; i >= 0; i--) {
      const e = cur[i]!;
      const removable = e.sets.filter((s) => s.type !== "warmup" && s.type !== "top" && !s.technique);
      if (working(e).length < 3 || removable.length === 0) continue;
      cur = clone(cur);
      const ex = cur[i]!;
      const drop = removable[removable.length - 1]!;
      ex.sets = ex.sets.filter((s) => s.src !== drop.src);
      steps.push({ exs: cur, changes: [{ method: "fewer_sets", exerciseIds: [e.id], text: `${e.name}: ${working(e).length} working sets become ${working(e).length - 1}.` }] });
    }
    return steps;
  },
};

export function fitToTime(original: FitExercise[], minutes: number, allowed: FitMethod[] = FIT_ORDER): FitResult {
  const targetSec = Math.round(minutes * 60);
  const originalSec = estimateSeconds(original);
  let exs = clone(original);
  let est = originalSec;
  const changes: FitChange[] = [];
  for (const m of FIT_ORDER) {
    if (!allowed.includes(m)) continue;
    // apply this method's steps one at a time until it fits or the method is exhausted
    for (let guard = 0; guard < 20 && est > targetSec; guard++) {
      const step = METHODS[m](exs, targetSec)[0];
      if (!step) break;
      const next = estimateSeconds(step.exs);
      if (next >= est) break;
      changes.push(...step.changes.map((c) => ({ ...c, savedSec: est - next })));
      exs = step.exs;
      est = next;
      if (m === "shorter_rest") break; // one global step
    }
    if (est <= targetSec) break;
  }
  return { exercises: exs, originalSec, estimateSec: est, targetSec, fits: est <= targetSec, changes };
}

export const fmtMinutes = (sec: number) => `${Math.round(sec / 60)} min`;
