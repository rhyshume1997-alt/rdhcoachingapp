import type { ExerciseRef, LoggedSet, VolumeContext } from "./types";

export type VolumeExclusionReason =
  | "warmup"
  | "incomplete"
  | "missing_bodyweight"
  | "unknown_exercise";

export interface SetVolume {
  setId: string;
  kg: number;
  /** True when the true load is higher than counted (e.g. plate loaded sled weight unknown). */
  isFloor: boolean;
}

export interface VolumeResult {
  /** Total external load moved in kg, rounded to whole kg for display safety. */
  totalKg: number;
  countedSets: SetVolume[];
  excluded: { setId: string; reason: VolumeExclusionReason }[];
  /** At least one counted set is a lower bound. */
  hasFloorValues: boolean;
  /** Working sets that were completed but could not be counted. Shown as a caveat. */
  uncountedWorkingSets: number;
}

/**
 * Load moved for one completed working set, under the exercise loading convention.
 * Returns null if the load cannot be determined honestly (we never invent volume).
 */
export function setLoadKg(
  set: LoggedSet,
  exercise: ExerciseRef,
  ctx: VolumeContext,
): { kg: number; isFloor: boolean } | null {
  const reps = set.reps ?? 0;
  if (reps <= 0) return null;
  const entered = set.loadKg ?? 0;
  const bw = ctx.bodyweightKg ?? null;

  switch (exercise.loading) {
    case "bilateral_total":
      if (entered <= 0) return null;
      return { kg: entered * reps, isFloor: false };
    case "per_hand_pair":
      if (entered <= 0) return null;
      return { kg: entered * 2 * reps, isFloor: false };
    case "unilateral_per_side": {
      if (entered <= 0) return null;
      const sides = exercise.countBothSides === false ? 1 : 2;
      return { kg: entered * reps * sides, isFloor: false };
    }
    case "plate_loaded_per_side":
      if (entered <= 0) return null;
      return { kg: entered * 2 * reps, isFloor: true };
    case "bodyweight": {
      if (bw == null || bw <= 0) return null;
      const fraction = exercise.bodyweightFraction ?? 1;
      return { kg: (bw * fraction + Math.max(0, entered)) * reps, isFloor: false };
    }
    case "assisted": {
      if (bw == null || bw <= 0) return null;
      const moved = Math.max(0, bw - Math.max(0, entered));
      if (moved <= 0) return null;
      return { kg: moved * reps, isFloor: false };
    }
  }
}

/** Cumulative training volume across a session. Warm ups are never counted. */
export function sessionVolume(
  sets: LoggedSet[],
  exercises: Record<string, ExerciseRef>,
  ctx: VolumeContext = {},
): VolumeResult {
  const counted: SetVolume[] = [];
  const excluded: VolumeResult["excluded"] = [];
  let uncountedWorking = 0;

  for (const s of sets) {
    if (!s.completedAt) {
      excluded.push({ setId: s.id, reason: "incomplete" });
      continue;
    }
    if (s.type === "warmup") {
      excluded.push({ setId: s.id, reason: "warmup" });
      continue;
    }
    const ex = exercises[s.exerciseId];
    if (!ex) {
      excluded.push({ setId: s.id, reason: "unknown_exercise" });
      uncountedWorking++;
      continue;
    }
    const v = setLoadKg(s, ex, ctx);
    if (!v) {
      excluded.push({
        setId: s.id,
        reason: ex.loading === "bodyweight" || ex.loading === "assisted" ? "missing_bodyweight" : "incomplete",
      });
      uncountedWorking++;
      continue;
    }
    counted.push({ setId: s.id, kg: v.kg, isFloor: v.isFloor });
  }

  const total = counted.reduce((a, c) => a + c.kg, 0);
  return {
    totalKg: Math.round(total),
    countedSets: counted,
    excluded,
    hasFloorValues: counted.some((c) => c.isFloor),
    uncountedWorkingSets: uncountedWorking,
  };
}
