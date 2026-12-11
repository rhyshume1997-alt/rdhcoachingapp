import { applyToBests, bestsFromHistory, detectRecords, headlineRecord, type PersonalRecord } from "../training/records";
import { performedId, type ExerciseRef, type LoggedSet } from "../training/types";
import { sessionHighlights, type Highlight } from "./highlights";
import { weekFill, type DatedSet } from "./motivation";
import type { Goal, LiftHistory } from "./progress";

/**
 * The live finish screen, worked out from the session on the phone and the history before it.
 * Swapped sets count as the exercise actually done. Warm-ups and technique sets never count.
 */

export interface FinishInput {
  today: string;
  startedOn: string | null;
  /** completed sets before this session, dated */
  history: DatedSet[];
  refs: Record<string, ExerciseRef>;
  goals: Goal[];
  phase: { title: string; startsOn: string; weeks: number } | null;
  planned: number;
  /** days trained before this session */
  trainedDays: string[];
  sessionsBefore: number;
  /** this session's sets as logged on the phone, done or not */
  sets: LoggedSet[];
  /** the client picked a shorter version */
  shortMinutes: number | null;
}

export interface FinishSummary {
  workingSets: number;
  exercises: number;
  sessionNumber: number;
  records: { exerciseId: string; name: string; record: PersonalRecord }[];
  highlights: Highlight[];
  /** the one moment worth confetti: a target hit, a goal step or a milestone session */
  moment: Highlight | null;
}

const TECHNIQUE = new Set(["warmup", "restpause", "cluster", "drop"]);

/** Dated best-set points per lift, for "since you started", goals and projections. */
export function liftsFrom(history: DatedSet[], refs: Record<string, ExerciseRef>): Record<string, LiftHistory> {
  const out: Record<string, LiftHistory> = {};
  for (const s of history) {
    if (!s.completedAt || TECHNIQUE.has(s.type) || !s.reps || s.reps > 12 || !s.loadKg || s.loadKg <= 0) continue;
    (out[s.exerciseId] ??= { exerciseId: s.exerciseId, name: refs[s.exerciseId]?.name ?? "", points: [] }).points.push({ date: s.date, loadKg: s.loadKg, reps: s.reps });
  }
  return out;
}

/** The working sets from the last day this exercise was done, in order. */
export function lastTime(history: DatedSet[], exerciseId: string): { loadKg: number; reps: number }[] | null {
  const mine = history.filter((s) => s.exerciseId === exerciseId && s.completedAt && s.type !== "warmup");
  const last = mine.map((s) => s.date).sort().at(-1);
  if (!last) return null;
  return mine.filter((s) => s.date === last).sort((a, b) => (a.completedAt ?? "").localeCompare(b.completedAt ?? "") || a.setIndex - b.setIndex).map((s) => ({ loadKg: s.loadKg ?? 0, reps: s.reps ?? 0 }));
}

export function finishSummary(i: FinishInput): FinishSummary {
  const asDone = i.sets.map((s) => ({ ...s, exerciseId: performedId(s) }));
  const done = asDone.filter((s) => s.completedAt);
  const working = done.filter((s) => s.type !== "warmup");
  const ids = [...new Set(asDone.map((s) => s.exerciseId))];

  const byEx = new Map<string, { exerciseId: string; name: string; record: PersonalRecord }>();
  for (const id of ids) {
    const ref = i.refs[id];
    if (!ref) continue;
    let bests = bestsFromHistory(i.history, ref);
    for (const s of done.filter((x) => x.exerciseId === id)) {
      const r = headlineRecord(detectRecords(s, ref, bests));
      if (r) byEx.set(id, { exerciseId: id, name: ref.name, record: r });
      bests = applyToBests(bests, s, ref);
    }
  }

  const sessionNumber = i.sessionsBefore + 1;
  const week = weekFill([...i.trainedDays, i.today], i.today, i.planned);
  const highlights = sessionHighlights({
    today: i.today, lifts: liftsFrom(i.history, i.refs), goals: i.goals, phase: i.phase, prExerciseIds: [...byEx.keys()],
    shortOnTime: i.shortMinutes ? { minutes: i.shortMinutes } : null,
    week: i.planned > 0 ? { planned: week.planned, done: week.done } : null,
    sessionNumber, startedOn: i.startedOn,
    exercises: ids.filter((id) => i.refs[id]).map((id) => {
      const ref = i.refs[id]!;
      const mine = asDone.filter((s) => s.exerciseId === id);
      return {
        id, name: ref.name, sets: mine, last: lastTime(i.history, id),
        plannedWorking: mine.filter((s) => s.type !== "warmup").length,
        repsOnly: ref.loading === "bodyweight" || ref.loading === "assisted",
      };
    }),
  });
  return {
    workingSets: working.length,
    exercises: new Set(working.map((s) => s.exerciseId)).size,
    sessionNumber,
    records: [...byEx.values()],
    highlights,
    moment: highlights.find((h) => h.kind === "goal_hit" || h.kind === "goal_step" || h.kind === "milestone") ?? null,
  };
}
