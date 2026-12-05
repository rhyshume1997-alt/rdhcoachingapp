import { estimateSeconds, type FitExercise } from "./time-fit";
import type { SetPrescription } from "./types";
import type { LibraryExercise } from "./swaps";

/** One exercise in today's workout, as the workout screen needs it. */
export interface ExercisePlan {
  /** from Rhys's exercise library: cues, kit, muscles, time fit metadata, demo link */
  ref: LibraryExercise;
  supersetGroup?: string;
  sets: SetPrescription[];
  /** last time's sets, same order as `sets` */
  last: { loadKg: number; reps: number; rir?: number }[];
  lastDate: string;
  note?: string;
}

/** Today's workout in the shape the time fitter understands. */
export function fitBaseOf(exercises: ExercisePlan[]): FitExercise[] {
  return exercises.map((p) => ({
    id: p.ref.id, name: p.ref.name, pattern: p.ref.pattern, compound: p.ref.compound, techniques: p.ref.techniques,
    supersetGroup: p.supersetGroup, sets: p.sets.map((s, i) => ({ ...s, src: i })),
  }));
}
export const plannedMinutesOf = (exercises: ExercisePlan[]) => Math.round(estimateSeconds(fitBaseOf(exercises)) / 60);
