/**
 * Training domain types.
 *
 * Prescribed data (what the coach set) and observed data (what the client did) are kept
 * as separate shapes. A logged set carries a snapshot of the prescription it answered, so
 * a completed workout keeps meaning even after the programme is edited.
 */

export type SetType = "warmup" | "top" | "backoff" | "straight" | "drop" | "restpause" | "cluster" | "amrap";

/**
 * Intensity techniques. A technique set is logged as one row: load, and total reps across
 * all mini-sets or clusters. Technique sets count towards volume but never towards records.
 */
export type SetTechnique =
  | { kind: "restpause"; miniSets: number; pauseSeconds: number }
  | { kind: "cluster"; clusters: number; repsPerCluster: number; intraRestSeconds: number };

/**
 * How the number a client types maps to external load moved.
 * - bilateral_total: the number is the total load (barbell, machine stack, cable stack).
 * - per_hand_pair: the number is one dumbbell, two are used at once (DB bench press).
 * - unilateral_per_side: the number is the load for one side, each side is logged separately
 *   or the reps are per side (single arm row, Bulgarian split squat with one DB).
 * - bodyweight: load is the client's bodyweight times a movement fraction, plus any added load.
 * - assisted: load is bodyweight minus the assistance shown on the machine.
 * - plate_loaded_per_side: the number is plates on one side of a plate loaded machine.
 *   The sled or carriage weight is usually unknown, so volume is a floor value.
 */
export type LoadingConvention =
  | "bilateral_total"
  | "per_hand_pair"
  | "unilateral_per_side"
  | "bodyweight"
  | "assisted"
  | "plate_loaded_per_side";

export interface ExerciseRef {
  id: string;
  name: string;
  loading: LoadingConvention;
  /** Fraction of bodyweight moved for bodyweight movements (e.g. push up about 0.64). */
  bodyweightFraction?: number;
  /** Count both sides when reps are logged per side (unilateral). Default true. */
  countBothSides?: boolean;
}

export interface SetPrescription {
  type: SetType;
  repsMin: number;
  repsMax: number;
  rir?: number;
  rpe?: number;
  /** Relative load for back off sets, e.g. -0.1 for 10 percent lighter than the top set. */
  loadDropFromTop?: number;
  restSeconds?: number;
  technique?: SetTechnique;
}

export interface LoggedSet {
  id: string;
  exerciseId: string;
  setIndex: number;
  type: SetType;
  /** The number the client entered, interpreted through the exercise loading convention. */
  loadKg: number | null;
  reps: number | null;
  rir?: number | null;
  rpe?: number | null;
  completedAt: string | null;
  prescription?: SetPrescription;
  /**
   * Set when the client swapped the exercise (kit taken): the library exercise actually done.
   * `exerciseId` stays the programme slot, so the session keeps its shape. Records and history
   * use the performed exercise.
   */
  performedExerciseId?: string;
}

/** The exercise a set was actually done on. */
export const performedId = (s: Pick<LoggedSet, "exerciseId" | "performedExerciseId">) => s.performedExerciseId ?? s.exerciseId;

export interface VolumeContext {
  /** Most recent bodyweight in kg. Needed for bodyweight and assisted movements. */
  bodyweightKg?: number | null;
}
