import type { ExerciseRef, SetPrescription } from "./types";
import type { MovementPattern } from "./time-fit";

/**
 * Exercise swaps: the kit's taken, so do something else that hits the same muscles.
 *
 * Rules:
 * - Rhys's picks for an exercise come first, in the order Rhys set.
 * - If Rhys allows it, other library exercises with the same movement and at least one
 *   shared main muscle come after, best match first.
 * - Suggested matches on the same piece of kit are left out: if the rack's taken, a front squat
 *   is no help. Rhys's own picks always show, because Rhys chose them (a gym can have two cables).
 * - If today's version uses rest-pause or clusters on the sets still to do, only exercises
 *   Rhys allowed that technique on are offered.
 * - A swap only changes the sets still to do. Logged sets stay as they were.
 * - Each exercise keeps its own history and records. Nothing carries over from the original.
 */

export type Muscle =
  | "quads" | "glutes" | "hamstrings" | "adductors" | "calves"
  | "chest" | "upper_chest" | "front_delts" | "side_delts" | "rear_delts"
  | "triceps" | "biceps" | "lats" | "upper_back" | "lower_back";

export type Movement =
  | "squat" | "hinge" | "lunge" | "knee_extension" | "knee_flexion" | "calf_raise"
  | "flat_press" | "incline_press" | "vertical_press" | "fly"
  | "row" | "vertical_pull" | "lateral_raise" | "rear_delt" | "elbow_extension" | "elbow_flexion";

export const MUSCLE_LABEL: Record<Muscle, string> = {
  quads: "Quads", glutes: "Glutes", hamstrings: "Hamstrings", adductors: "Adductors", calves: "Calves",
  chest: "Chest", upper_chest: "Upper chest", front_delts: "Front delts", side_delts: "Side delts", rear_delts: "Rear delts",
  triceps: "Triceps", biceps: "Biceps", lats: "Lats", upper_back: "Upper back", lower_back: "Lower back",
};

export const MOVEMENT_LABEL: Record<Movement, string> = {
  squat: "Squats", hinge: "Hinges", lunge: "Lunges and split squats", knee_extension: "Leg extensions", knee_flexion: "Leg curls",
  calf_raise: "Calves", flat_press: "Flat presses", incline_press: "Incline presses", vertical_press: "Shoulder presses", fly: "Flys",
  row: "Rows", vertical_pull: "Pulldowns and pull-ups", lateral_raise: "Lateral raises", rear_delt: "Rear delts",
  elbow_extension: "Triceps", elbow_flexion: "Biceps",
};

export interface LibraryExercise extends ExerciseRef {
  movement: Movement;
  /** main muscles, used for matching */
  primary: Muscle[];
  secondary?: Muscle[];
  /** the piece of kit it needs: one id per thing that can be "taken" (squat_rack, hack_squat, dumbbells...) */
  kit: string;
  /** what the client sees, e.g. "Plate loaded" */
  equipment: string;
  incrementKg: number;
  cues: string[];
  /** time fit metadata */
  pattern: MovementPattern;
  compound: boolean;
  techniques?: ("rest_pause" | "cluster")[];
  demo?: { url: string; label: string };
  /** Rhys's own short clip, served by the app (live only): a silent MP4 that loops once tapped */
  clip?: string;
}

/** Rhys's settings for one exercise. */
export interface SwapRule {
  /** library ids, in the order Rhys wants them shown */
  picks: string[];
  /** also suggest other exercises with the same movement and muscles */
  matches: boolean;
}

export const DEFAULT_RULE: SwapRule = { picks: [], matches: true };

export interface SwapOption {
  ex: LibraryExercise;
  source: "rhys" | "match";
}

type Technique = "rest_pause" | "cluster";

const shared = (a: Muscle[], b: Muscle[]) => a.filter((m) => b.includes(m)).length;

/** Does `b` hit any of `a`'s main muscles? */
export const hitsSameMuscles = (a: LibraryExercise, b: LibraryExercise) => shared(a.primary, b.primary) > 0;

/** The swaps to offer when `original` can't be done. */
export function swapOptions(
  original: LibraryExercise,
  library: Record<string, LibraryExercise>,
  rule: SwapRule = DEFAULT_RULE,
  opts: { needs?: Technique[] } = {},
): SwapOption[] {
  const needs = opts.needs ?? [];
  const usable = (x: LibraryExercise | undefined): x is LibraryExercise =>
    !!x && x.id !== original.id && needs.every((t) => x.techniques?.includes(t));

  const out: SwapOption[] = [];
  const seen = new Set<string>();
  for (const id of rule.picks) {
    const x = library[id];
    if (usable(x) && !seen.has(x.id)) { out.push({ ex: x, source: "rhys" }); seen.add(x.id); }
  }
  if (rule.matches) {
    const matches = Object.values(library)
      .filter((x) => usable(x) && !seen.has(x.id) && x.kit !== original.kit && x.movement === original.movement && hitsSameMuscles(original, x))
      .sort((a, b) => shared(original.primary, b.primary) - shared(original.primary, a.primary)
        || shared(original.secondary ?? [], b.secondary ?? []) - shared(original.secondary ?? [], a.secondary ?? [])
        || a.name.localeCompare(b.name));
    for (const x of matches) out.push({ ex: x, source: "match" });
  }
  return out;
}

/**
 * What Rhys can add as a pick: anything that hits at least one of the same main muscles,
 * same movement first. Rhys decides; the app just doesn't offer bicep curls for squats.
 */
export function pickCandidates(original: LibraryExercise, library: Record<string, LibraryExercise>, picked: string[]): LibraryExercise[] {
  return Object.values(library)
    .filter((x) => x.id !== original.id && !picked.includes(x.id) && hitsSameMuscles(original, x))
    .sort((a, b) => Number(b.movement === original.movement) - Number(a.movement === original.movement) || a.name.localeCompare(b.name));
}

/** Techniques in use on the sets still to do, so swaps can be limited to ones that allow them. */
export function techniquesInUse(remaining: (SetPrescription | undefined)[]): Technique[] {
  const t = new Set<Technique>();
  for (const p of remaining) {
    if (p?.technique?.kind === "restpause") t.add("rest_pause");
    if (p?.technique?.kind === "cluster") t.add("cluster");
  }
  return [...t];
}

export interface PrevSet { loadKg: number; reps: number; rir?: number }

/**
 * Line up the last time a client did an exercise with today's sets: working sets in order,
 * the last one repeated if today has more. Warm-ups get nothing, they're worked out from the
 * first working set.
 */
export function alignHistory(today: SetPrescription[], previousWorking: PrevSet[]): (PrevSet | undefined)[] {
  let w = 0;
  return today.map((p) => {
    if (p.type === "warmup" || previousWorking.length === 0) return undefined;
    const prev = previousWorking[Math.min(w, previousWorking.length - 1)];
    w++;
    return prev;
  });
}

/** Rhys's rule for an exercise, or the default (no picks, matches on). */
export const ruleFor = (rules: Record<string, SwapRule>, id: string): SwapRule => rules[id] ?? DEFAULT_RULE;

/** "Upper chest · front delts · triceps" */
export function musclesLabel(e: Pick<LibraryExercise, "primary" | "secondary">): string {
  return [...e.primary, ...(e.secondary ?? [])].map((m, i) => (i === 0 ? MUSCLE_LABEL[m] : MUSCLE_LABEL[m].toLowerCase())).join(" · ");
}
