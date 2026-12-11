/**
 * A session's logged sets, the way Rhys reads them: one line per exercise,
 * e.g. "Incline Barbell Press 40kg × 8, 8, 8". Only sets the client actually did,
 * named after the exercise actually done.
 */

export interface LoggedSetLite { exercise: string; swappedFrom: string | null; type: string; loadKg: number | null; reps: number | null; rir: number | null; done: boolean }

export interface SetChunk { type: string; loadKg: number; reps: number[]; rir: (number | null)[] }
export interface ExerciseLine { exercise: string; swappedFrom: string | null; chunks: SetChunk[]; sets: number }

const TYPE_LABEL: Record<string, string> = {
  warmup: "warm-up", top: "top set", backoff: "back-off", drop: "drop", amrap: "AMRAP", myorep: "myo-reps", restpause: "rest-pause", cluster: "cluster",
};
export const setTypeLabel = (t: string) => (t === "working" ? "" : TYPE_LABEL[t] ?? t);

/** Groups done sets by exercise (in the order first done), then runs of the same type and load. */
export function summariseSets(sets: LoggedSetLite[]): ExerciseLine[] {
  const out: ExerciseLine[] = [];
  for (const s of sets) {
    if (!s.done) continue;
    let line = out.find((l) => l.exercise === s.exercise && l.swappedFrom === s.swappedFrom);
    if (!line) { line = { exercise: s.exercise, swappedFrom: s.swappedFrom, chunks: [], sets: 0 }; out.push(line); }
    const load = s.loadKg ?? 0;
    const last = line.chunks[line.chunks.length - 1];
    if (last && last.type === s.type && last.loadKg === load) { last.reps.push(s.reps ?? 0); last.rir.push(s.rir); }
    else line.chunks.push({ type: s.type, loadKg: load, reps: [s.reps ?? 0], rir: [s.rir] });
    line.sets++;
  }
  return out;
}

/** "40kg × 8, 8, 8" or "warm-up 20kg × 10". */
export function chunkText(c: SetChunk): string {
  const t = setTypeLabel(c.type);
  return `${t ? `${t} ` : ""}${c.loadKg}kg × ${c.reps.join(", ")}`;
}
