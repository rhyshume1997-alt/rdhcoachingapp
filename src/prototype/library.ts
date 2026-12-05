import type { PrevSet } from "@/domain/training/swaps";

export * from "@/data/starter-library";

/** The demo client's last time on some of the alternatives (working sets only). Synthetic. */
export const ALT_HISTORY: Record<string, { date: string; sets: PrevSet[] }> = {
  ex_incline_db: { date: "2026-10-31", sets: [{ loadKg: 32, reps: 9, rir: 1 }, { loadKg: 28, reps: 10, rir: 2 }, { loadKg: 28, reps: 9, rir: 2 }] },
  ex_machine_shoulder: { date: "2026-11-07", sets: [{ loadKg: 55, reps: 10, rir: 1 }, { loadKg: 55, reps: 9, rir: 1 }] },
  ex_lat_pulldown: { date: "2026-11-14", sets: [{ loadKg: 70, reps: 10, rir: 1 }, { loadKg: 70, reps: 9, rir: 1 }] },
  ex_db_lateral: { date: "2026-11-21", sets: [{ loadKg: 10, reps: 15 }, { loadKg: 10, reps: 13 }, { loadKg: 10, reps: 12 }] },
};
