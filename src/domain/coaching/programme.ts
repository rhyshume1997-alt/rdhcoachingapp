import type { SetPrescription, SetType } from "../training/types";
import { FIT_ORDER, type FitMethod } from "../training/time-fit";

/**
 * A client's programme as Rhys writes it: workouts (days), each an ordered list of exercises
 * with their sets. Saved as a new version every time Rhys publishes, so logged sessions always
 * point at the version they answered.
 */

export interface ProgrammeSet extends SetPrescription {}
export interface ProgrammeExercise {
  exerciseId: string;
  supersetGroup?: string;
  note?: string;
  sets: ProgrammeSet[];
}
export interface ProgrammeWorkout {
  title: string;
  subtitle?: string;
  exercises: ProgrammeExercise[];
}
export interface ProgrammeBody {
  name: string;
  timeFit: { allowed: FitMethod[]; minMinutes: number };
  workouts: ProgrammeWorkout[];
}

export const SET_TYPES: { id: SetType; label: string }[] = [
  { id: "warmup", label: "Warm-up" },
  { id: "straight", label: "Working" },
  { id: "top", label: "Top set" },
  { id: "backoff", label: "Back-off" },
  { id: "amrap", label: "As many as you can" },
  { id: "drop", label: "Drop set" },
];

/** The database's set_type calls a working set "working"; the app calls it "straight". */
export const toDbSetType = (t: SetType) => (t === "straight" ? "working" : t);
export const fromDbSetType = (t: string): SetType => (t === "working" ? "straight" : (t as SetType));

export const blankProgramme = (): ProgrammeBody => ({ name: "Programme", timeFit: { allowed: [...FIT_ORDER], minMinutes: 25 }, workouts: [] });
export const workingSet = (repsMin = 8, repsMax = 10, rir = 1, restSeconds = 120): ProgrammeSet => ({ type: "straight", repsMin, repsMax, rir, restSeconds });

const MAX_WORKOUTS = 14, MAX_EXERCISES = 16, MAX_SETS = 12;

/** Everything that would stop a programme being published, in plain words. */
export function programmeProblems(p: ProgrammeBody, known: (id: string) => boolean): string[] {
  const out: string[] = [];
  if (!p.name.trim()) out.push("Give the programme a name.");
  if (p.name.length > 80) out.push("The programme name is too long.");
  if (p.workouts.length === 0) out.push("Add at least one workout.");
  if (p.workouts.length > MAX_WORKOUTS) out.push(`${MAX_WORKOUTS} workouts at most.`);
  if (!Number.isInteger(p.timeFit.minMinutes) || p.timeFit.minMinutes < 15 || p.timeFit.minMinutes > 90) out.push("Shortest session must be 15 to 90 minutes.");
  if (p.timeFit.allowed.some((m) => !FIT_ORDER.includes(m))) out.push("Unknown time-fit method.");
  p.workouts.forEach((w, wi) => {
    const name = w.title.trim() || `Workout ${wi + 1}`;
    if (!w.title.trim()) out.push(`Workout ${wi + 1} needs a name.`);
    if (w.title.length > 60 || (w.subtitle ?? "").length > 60) out.push(`${name}: the name is too long.`);
    if (w.exercises.length === 0) out.push(`${name} has no exercises.`);
    if (w.exercises.length > MAX_EXERCISES) out.push(`${name}: ${MAX_EXERCISES} exercises at most.`);
    const groups = new Map<string, number>();
    const seen = new Set<string>();
    w.exercises.forEach((e, ei) => {
      if (!known(e.exerciseId)) out.push(`${name}, exercise ${ei + 1}: pick one from the library.`);
      // the workout screen keys sets by exercise, so each exercise appears once per workout (add sets instead)
      else if (seen.has(e.exerciseId)) out.push(`${name}, exercise ${ei + 1}: that exercise is already in this workout. Add sets to it instead.`);
      seen.add(e.exerciseId);
      if (e.sets.length === 0) out.push(`${name}, exercise ${ei + 1} has no sets.`);
      if (e.sets.length > MAX_SETS) out.push(`${name}, exercise ${ei + 1}: ${MAX_SETS} sets at most.`);
      if ((e.note ?? "").length > 300) out.push(`${name}, exercise ${ei + 1}: the note is too long.`);
      if (e.supersetGroup) {
        if (!/^[A-F]$/.test(e.supersetGroup)) out.push(`${name}: supersets are A to F.`);
        groups.set(e.supersetGroup, (groups.get(e.supersetGroup) ?? 0) + 1);
      }
      e.sets.forEach((s, si) => {
        const at = `${name}, exercise ${ei + 1}, set ${si + 1}`;
        if (!SET_TYPES.some((t) => t.id === s.type)) out.push(`${at}: unknown set type.`);
        if (!Number.isInteger(s.repsMin) || !Number.isInteger(s.repsMax) || s.repsMin < 1 || s.repsMax > 100 || s.repsMin > s.repsMax) out.push(`${at}: reps should be like 8 to 10.`);
        if (s.rir != null && (s.rir < 0 || s.rir > 6)) out.push(`${at}: reps in reserve is 0 to 6.`);
        if (s.restSeconds != null && (s.restSeconds < 0 || s.restSeconds > 600)) out.push(`${at}: rest is 0 to 10 minutes.`);
        if (s.loadDropFromTop != null && (s.loadDropFromTop > 0 || s.loadDropFromTop < -0.5)) out.push(`${at}: the drop from the top set is 0 to 50%.`);
      });
      if (e.sets.some((s) => s.type === "backoff" && s.loadDropFromTop) && !e.sets.some((s) => s.type === "top")) out.push(`${name}, exercise ${ei + 1}: back-off sets need a top set.`);
    });
    for (const [g, n] of groups) if (n < 2) out.push(`${name}: superset ${g} needs two exercises.`);
  });
  return [...new Set(out)];
}
