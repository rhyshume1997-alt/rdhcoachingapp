import type { ExerciseRef, LoggedSet, VolumeContext } from "./types";
import { setLoadKg } from "./volume";

/**
 * Personal record detection. Deterministic, explainable, conservative.
 *
 * Record kinds:
 * - heaviest: heaviest load ever completed for a working set (any reps >= 1)
 * - e1rm: best estimated one rep max (Epley), only from sets of 1 to 12 reps
 * - reps_at_load: most reps ever completed at this load or heavier
 *
 * Only completed working sets count. Bodyweight and assisted exercises use rep records only,
 * because their load depends on a bodyweight reading we may not have.
 */

export type RecordKind = "heaviest" | "e1rm" | "reps_at_load";

export interface PersonalRecord {
  kind: RecordKind;
  exerciseId: string;
  setId: string;
  value: number;
  previous: number | null;
  loadKg: number;
  reps: number;
}

const MAX_E1RM_REPS = 12;

/** Epley estimate. 1 rep returns the load itself. */
export function estimateOneRepMax(loadKg: number, reps: number): number {
  if (reps <= 0 || loadKg <= 0) return 0;
  if (reps === 1) return loadKg;
  return loadKg * (1 + reps / 30);
}

/** The comparable load for records: the number entered, which is how lifters think about it. */
function recordLoad(s: LoggedSet, ex: ExerciseRef): number | null {
  if (ex.loading === "bodyweight" || ex.loading === "assisted") return null;
  return s.loadKg != null && s.loadKg > 0 ? s.loadKg : null;
}

/** Technique sets (rest-pause, clusters, drops) add reps across mini-sets, so they never set records. */
const NOT_RECORD_ELIGIBLE = new Set(["warmup", "restpause", "cluster", "drop"]);
function isWorking(s: LoggedSet): boolean {
  return !NOT_RECORD_ELIGIBLE.has(s.type) && !!s.completedAt && (s.reps ?? 0) > 0;
}

export interface ExerciseBests {
  heaviest: number | null;
  e1rm: number | null;
  /** load (kg) -> best reps at that load */
  repsAtLoad: Map<number, number>;
}

export function bestsFromHistory(history: LoggedSet[], ex: ExerciseRef): ExerciseBests {
  const bests: ExerciseBests = { heaviest: null, e1rm: null, repsAtLoad: new Map() };
  for (const s of history) {
    if (s.exerciseId !== ex.id || !isWorking(s)) continue;
    const reps = s.reps as number;
    const load = recordLoad(s, ex);
    if (load == null) {
      // rep records for bodyweight style movements are keyed at load 0
      const prev = bests.repsAtLoad.get(0) ?? 0;
      if (reps > prev) bests.repsAtLoad.set(0, reps);
      continue;
    }
    if (bests.heaviest == null || load > bests.heaviest) bests.heaviest = load;
    if (reps <= MAX_E1RM_REPS) {
      const e = estimateOneRepMax(load, reps);
      if (bests.e1rm == null || e > bests.e1rm) bests.e1rm = e;
    }
    const prev = bests.repsAtLoad.get(load) ?? 0;
    if (reps > prev) bests.repsAtLoad.set(load, reps);
  }
  return bests;
}

/** Best reps previously achieved at this load or any heavier load. */
function bestRepsAtOrAbove(bests: ExerciseBests, load: number): number | null {
  let best: number | null = null;
  for (const [l, r] of bests.repsAtLoad) {
    if (l >= load && (best == null || r > best)) best = r;
  }
  return best;
}

/**
 * Detect records set by `candidate` against `bests`. A first ever set for an exercise is not
 * reported as a record (no baseline), which avoids a flood of hollow PRs in week one.
 */
export function detectRecords(candidate: LoggedSet, ex: ExerciseRef, bests: ExerciseBests): PersonalRecord[] {
  if (!isWorking(candidate) || candidate.exerciseId !== ex.id) return [];
  const reps = candidate.reps as number;
  const load = recordLoad(candidate, ex);
  const out: PersonalRecord[] = [];
  const hasBaseline = bests.heaviest != null || bests.repsAtLoad.size > 0;
  if (!hasBaseline) return out;

  if (load == null) {
    const prev = bests.repsAtLoad.get(0) ?? null;
    if (prev != null && reps > prev) {
      out.push({ kind: "reps_at_load", exerciseId: ex.id, setId: candidate.id, value: reps, previous: prev, loadKg: 0, reps });
    }
    return out;
  }

  if (bests.heaviest != null && load > bests.heaviest) {
    out.push({ kind: "heaviest", exerciseId: ex.id, setId: candidate.id, value: load, previous: bests.heaviest, loadKg: load, reps });
  }
  if (reps <= MAX_E1RM_REPS && bests.e1rm != null) {
    const e = estimateOneRepMax(load, reps);
    // require a meaningful improvement so rounding noise is never celebrated
    if (e > bests.e1rm + 0.25) {
      out.push({ kind: "e1rm", exerciseId: ex.id, setId: candidate.id, value: round1(e), previous: round1(bests.e1rm), loadKg: load, reps });
    }
  }
  const prevReps = bestRepsAtOrAbove(bests, load);
  if (prevReps != null && reps > prevReps) {
    out.push({ kind: "reps_at_load", exerciseId: ex.id, setId: candidate.id, value: reps, previous: prevReps, loadKg: load, reps });
  }
  return out;
}

/** Apply a completed set to the running bests (used live during a workout). */
export function applyToBests(bests: ExerciseBests, s: LoggedSet, ex: ExerciseRef): ExerciseBests {
  const next: ExerciseBests = { heaviest: bests.heaviest, e1rm: bests.e1rm, repsAtLoad: new Map(bests.repsAtLoad) };
  const merged = bestsFromHistory([s], ex);
  if (merged.heaviest != null && (next.heaviest == null || merged.heaviest > next.heaviest)) next.heaviest = merged.heaviest;
  if (merged.e1rm != null && (next.e1rm == null || merged.e1rm > next.e1rm)) next.e1rm = merged.e1rm;
  for (const [l, r] of merged.repsAtLoad) if (r > (next.repsAtLoad.get(l) ?? 0)) next.repsAtLoad.set(l, r);
  return next;
}

/** Most significant record for display: heaviest beats e1rm beats reps. */
export function headlineRecord(records: PersonalRecord[]): PersonalRecord | null {
  const order: RecordKind[] = ["heaviest", "e1rm", "reps_at_load"];
  for (const k of order) {
    const r = records.find((x) => x.kind === k);
    if (r) return r;
  }
  return null;
}

export function describeRecord(r: PersonalRecord, exerciseName: string): string {
  switch (r.kind) {
    case "heaviest":
      return `${exerciseName}: heaviest ever, ${fmtKg(r.loadKg)} (was ${fmtKg(r.previous ?? 0)})`;
    case "e1rm":
      return `${exerciseName}: ${fmtKg(r.loadKg)} × ${r.reps} is your strongest set yet`;
    case "reps_at_load":
      return r.loadKg > 0
        ? `${exerciseName}: ${r.reps} reps at ${fmtKg(r.loadKg)} (best was ${r.previous})`
        : `${exerciseName}: ${r.reps} reps (best was ${r.previous})`;
  }
}

export function fmtKg(kg: number): string {
  return `${Number.isInteger(kg) ? kg : kg.toFixed(1)}kg`;
}

function round1(n: number) {
  return Math.round(n * 10) / 10;
}

// re-export for convenience in UI layers
export { setLoadKg };
export type { VolumeContext };
