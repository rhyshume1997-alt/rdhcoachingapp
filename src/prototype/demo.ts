/** SYNTHETIC. Demo account key and a finished session for viewing the completion screen directly. */
import type { LoggedSet } from "@/domain/training/types";
import * as F from "./fixtures";

export const DEMO_OWNER = "demo-jamie";

export function demoFinishedSets(): LoggedSet[] {
  // what a good session looks like: double progression hit on most sets
  const done: Record<string, [number, number][]> = {
    ex_incline_smith: [[40, 8], [60, 4], [80, 8], [72.5, 9], [72.5, 8]],
    ex_seated_db_press: [[32, 8], [32, 8], [30, 9]],
    ex_ct_row: [[40, 10], [40, 10], [40, 9]],
    ex_cable_lateral: [[7.5, 14], [7.5, 13], [7.5, 12]],
    ex_rope_pushdown: [[32.5, 12], [32.5, 12], [32.5, 11]],
    ex_pullup: [[0, 9], [0, 8]],
  };
  return F.workout.exercises.flatMap((e) =>
    e.sets.map((p, i) => {
      const [loadKg, reps] = done[e.ref.id]![i]!;
      return { id: `${e.ref.id}#${i}`, exerciseId: e.ref.id, setIndex: i, type: p.type, loadKg, reps, completedAt: "2026-12-05T10:40:00Z", prescription: p };
    }),
  );
}
