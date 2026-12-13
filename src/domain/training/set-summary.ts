import type { SetPrescription, SetType } from "./types";

/**
 * An exercise's sets in plain words, for the client before they start and for Rhys's editor:
 * "1 warm-up · 3 working sets", "8–10 reps", "2 min rest". Pure.
 */

const NAMES: Record<SetType, [string, string]> = {
  warmup: ["warm-up", "warm-ups"],
  straight: ["working set", "working sets"],
  top: ["top set", "top sets"],
  backoff: ["back-off set", "back-off sets"],
  drop: ["drop set", "drop sets"],
  amrap: ["set to failure", "sets to failure"],
  restpause: ["rest-pause set", "rest-pause sets"],
  cluster: ["cluster set", "cluster sets"],
};
const ORDER: SetType[] = ["warmup", "top", "straight", "backoff", "drop", "amrap", "restpause", "cluster"];

export interface SetSummary {
  /** one entry per kind of set, in the order they're done: [{ type: "warmup", text: "1 warm-up" }, ...] */
  kinds: { type: SetType; count: number; text: string }[];
  /** reps across the non-warm-up sets: "8–10 reps", "5 reps", or null when there are none */
  reps: string | null;
  /** the usual rest between sets: "2 min rest", "90 sec rest", or null when Rhys hasn't set one */
  rest: string | null;
}

export function restWords(sec: number): string {
  if (sec >= 60 && sec % 60 === 0) return `${sec / 60} min`;
  if (sec > 120 && sec % 30 === 0) return `${sec / 60} min`;
  return `${sec} sec`;
}

export function summariseSets(sets: Pick<SetPrescription, "type" | "repsMin" | "repsMax" | "restSeconds">[]): SetSummary {
  const counts = new Map<SetType, number>();
  for (const s of sets) counts.set(s.type, (counts.get(s.type) ?? 0) + 1);
  const kinds = ORDER.filter((t) => counts.has(t)).map((t) => {
    const n = counts.get(t)!;
    return { type: t, count: n, text: `${n} ${NAMES[t][n === 1 ? 0 : 1]}` };
  });
  const work = sets.filter((s) => s.type !== "warmup");
  let reps: string | null = null;
  if (work.length) {
    const lo = Math.min(...work.map((s) => s.repsMin));
    const hi = Math.max(...work.map((s) => s.repsMax));
    reps = lo === hi ? `${lo} ${lo === 1 ? "rep" : "reps"}` : `${lo}–${hi} reps`;
  }
  // the rest most of the working sets use
  const rests = work.map((s) => s.restSeconds).filter((r): r is number => r != null && r > 0);
  let rest: string | null = null;
  if (rests.length) {
    const tally = new Map<number, number>();
    for (const r of rests) tally.set(r, (tally.get(r) ?? 0) + 1);
    const common = [...tally.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]![0];
    rest = `${restWords(common)} rest`;
  }
  return { kinds, reps, rest };
}
