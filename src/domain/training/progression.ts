/**
 * Double progression suggestion used to prefill a set.
 *
 * If the client reached the top of the rep range last time, suggest the next load increment
 * at the bottom of the range. Otherwise suggest the same load for one more rep (capped at the
 * top of the range). The suggestion is only a prefill: the client confirms or edits it, and a
 * coach override in the prescription always wins.
 */

export interface PreviousSet {
  loadKg: number;
  reps: number;
}

export interface Suggestion {
  loadKg: number;
  reps: number;
  reason: "add_load" | "add_rep" | "repeat" | "no_history";
}

export function suggestNext(
  prev: PreviousSet | null,
  range: { repsMin: number; repsMax: number },
  incrementKg: number,
): Suggestion | null {
  if (!prev || prev.loadKg <= 0 || prev.reps <= 0) return null;
  if (prev.reps >= range.repsMax) {
    return { loadKg: roundTo(prev.loadKg + incrementKg, incrementKg), reps: range.repsMin, reason: "add_load" };
  }
  if (prev.reps < range.repsMin) {
    return { loadKg: prev.loadKg, reps: range.repsMin, reason: "repeat" };
  }
  return { loadKg: prev.loadKg, reps: Math.min(range.repsMax, prev.reps + 1), reason: "add_rep" };
}

function roundTo(v: number, step: number) {
  const r = Math.round(v / step) * step;
  return Math.round(r * 100) / 100;
}
