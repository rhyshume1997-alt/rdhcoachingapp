import { estimateOneRepMax } from "./records";

/**
 * Load calculator. Turns a recent set into a target for a different rep range, using the same
 * Epley model as the records engine, with reps in reserve added to the reps:
 *   load = e1RM / (1 + (reps + rir) / 30), rounded DOWN to the exercise increment.
 * Rounding down is deliberate: a suggestion should be achievable, the client can always add.
 * Sets above 12 reps are ignored as a basis because the estimate gets unreliable.
 */

export const CALC_MAX_REPS = 12;

export interface BasisSet {
  loadKg: number;
  reps: number;
  rir?: number | null;
  date?: string;
}

export function e1rmWithRir(s: BasisSet): number {
  return estimateOneRepMax(s.loadKg, s.reps + (s.rir ?? 0));
}

/** The strongest usable recent set (highest e1RM, reps 1–12). */
export function bestBasis(sets: BasisSet[]): (BasisSet & { e1rm: number }) | null {
  let best: (BasisSet & { e1rm: number }) | null = null;
  for (const s of sets) {
    if (!(s.loadKg > 0) || !(s.reps > 0) || s.reps > CALC_MAX_REPS) continue;
    const e = e1rmWithRir(s);
    if (!best || e > best.e1rm) best = { ...s, e1rm: e };
  }
  return best;
}

export function floorTo(v: number, step: number): number {
  if (step <= 0) return Math.round(v * 100) / 100;
  return Math.round(Math.floor(v / step + 1e-9) * step * 100) / 100;
}

export function loadForReps(e1rm: number, reps: number, rir = 0, incrementKg = 2.5): number {
  if (e1rm <= 0 || reps <= 0) return 0;
  return floorTo(e1rm / (1 + (reps + rir) / 30), incrementKg);
}

export interface CalcRow { reps: number; loadKg: number }

export function loadTable(e1rm: number, rir: number, incrementKg: number, reps: number[] = [5, 6, 8, 10, 12, 15]): CalcRow[] {
  return reps.map((r) => ({ reps: r, loadKg: loadForReps(e1rm, r, rir, incrementKg) }));
}
