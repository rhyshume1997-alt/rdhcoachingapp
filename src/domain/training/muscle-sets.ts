import type { ProgrammeBody } from "../coaching/programme";
import { MUSCLE_LABEL, type Muscle } from "./swaps";

/**
 * Weekly sets per muscle, for Rhys only, while he writes a programme. It's a design check: is
 * anything getting far too little or far too much? Clients never see it. More is never better
 * for them, so nothing here is ever shown as a score or a target to beat.
 *
 * Counting, for one week of the programme (each workout done once):
 * - every set that isn't a warm-up counts as one set (a drop set, rest-pause or cluster row is one set)
 * - the exercise's main muscles get 1 per set, its secondary muscles 0.5
 */

export const MUSCLES = Object.keys(MUSCLE_LABEL) as Muscle[];
export type MuscleSets = Partial<Record<Muscle, number>>;

/**
 * Red, amber or green from the number of sets in a week:
 *   red below `redBelow` · amber up to `greenMin` · green from `greenMin` to `greenMax` · amber up to `redAbove` · red above
 * A muscle on 0 sets is "Not trained" (grey) unless Rhys has said he wants it trained.
 */
export interface VolumeRange { redBelow: number; greenMin: number; greenMax: number; redAbove: number; mustTrain: boolean }

/**
 * A starting point for Rhys to change in his setup: green 10 to 20 hard sets a week, amber 6 to 9
 * or 21 to 25, red under 6 or over 25. Common guidance for most muscles, not a rule.
 */
export const DEFAULT_RANGE: VolumeRange = { redBelow: 6, greenMin: 10, greenMax: 20, redAbove: 25, mustTrain: false };

export interface VolumeRanges { all: VolumeRange; muscles: Partial<Record<Muscle, VolumeRange>> }
export const DEFAULT_RANGES: VolumeRanges = { all: DEFAULT_RANGE, muscles: {} };
export const rangeFor = (r: VolumeRanges, m: Muscle): VolumeRange => r.muscles[m] ?? r.all;

export function rangeProblem(r: VolumeRange): string | null {
  const n = [r.redBelow, r.greenMin, r.greenMax, r.redAbove];
  if (n.some((x) => !Number.isInteger(x) || x < 0 || x > 60)) return "Sets should be whole numbers from 0 to 60.";
  if (!(r.redBelow <= r.greenMin && r.greenMin <= r.greenMax && r.greenMax <= r.redAbove)) return "Each number should be at least the one before it.";
  return null;
}

export type Rag = "red" | "amber" | "green" | "none";
export interface Rating { rag: Rag; word: string }

export function rate(sets: number, r: VolumeRange): Rating {
  if (sets <= 0 && !r.mustTrain) return { rag: "none", word: "Not trained" };
  if (sets < r.redBelow) return { rag: "red", word: "Low" };
  if (sets < r.greenMin) return { rag: "amber", word: "Bit low" };
  if (sets <= r.greenMax) return { rag: "green", word: "Good" };
  if (sets <= r.redAbove) return { rag: "amber", word: "Bit high" };
  return { rag: "red", word: "High" };
}

export interface MuscleInfo { primary: Muscle[]; secondary?: Muscle[] }

const add = (out: MuscleSets, ex: MuscleInfo | undefined, n: number) => {
  if (!ex) return;
  for (const m of ex.primary) out[m] = (out[m] ?? 0) + n;
  // a muscle listed as both counts as main
  for (const m of ex.secondary ?? []) if (!ex.primary.includes(m)) out[m] = (out[m] ?? 0) + n * 0.5;
};

/** Planned sets per muscle for one week of a programme. Exercises not in the library add nothing. */
export function plannedSets(p: ProgrammeBody, lib: (id: string) => MuscleInfo | undefined): MuscleSets {
  const out: MuscleSets = {};
  for (const w of p.workouts) for (const e of w.exercises) add(out, lib(e.exerciseId), e.sets.filter((s) => s.type !== "warmup").length);
  return out;
}

/**
 * Logged sets per muscle. `exerciseId` is the exercise actually done (after a swap, the performed
 * one). Only sets ticked off count, never warm-ups; a rest-pause or cluster row is one set.
 * `n` lets the server pass rows it has already counted.
 */
export function doneSets(sets: { exerciseId: string; type: string; done?: boolean; n?: number }[], lib: (id: string) => MuscleInfo | undefined): MuscleSets {
  const out: MuscleSets = {};
  for (const s of sets) if (s.done !== false && s.type !== "warmup") add(out, lib(s.exerciseId), s.n ?? 1);
  return out;
}

/** Sets shown to one decimal, without a trailing .0. */
export const setsText = (n: number) => (Math.round(n * 10) / 10).toString();

/** The rows the panel shows: every muscle that has sets or that Rhys wants trained, then the rest greyed. */
export function volumeRows(sets: MuscleSets, ranges: VolumeRanges): { muscle: Muscle; label: string; sets: number; rating: Rating }[] {
  const rows = MUSCLES.map((m) => ({ muscle: m, label: MUSCLE_LABEL[m], sets: Math.round((sets[m] ?? 0) * 10) / 10, rating: rate(sets[m] ?? 0, rangeFor(ranges, m)) }));
  return [...rows.filter((r) => r.rating.rag !== "none"), ...rows.filter((r) => r.rating.rag === "none")];
}
