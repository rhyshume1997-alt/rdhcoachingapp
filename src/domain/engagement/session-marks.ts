import { countedSessionDays } from "./game";
import { mondayOf } from "./motivation";

/**
 * The small marks on the finish screen: "Session complete", "Session 01" and "Week done". All from
 * the client's own logs, worked out fresh. The rules (from the brief and Rhys):
 * - Only a planned session gets a mark. Off-plan sessions (`off-plan.ts`) never do, and neither does
 *   a session past the week's planned number, or a second one on a day already counted.
 * - "Session 01" is the first planned session they've ever done.
 * - "Week done" is the session that makes this week's planned number, and only that one. The week
 *   counts planned sessions only, capped at planned; rest days never count against it.
 */
export interface FinishMarksInput {
  /** London dates with a finished session BEFORE this one (this session left out) */
  trainedDays: string[];
  /** planned sessions a week */
  planned: number;
  startedOn: string | null;
  today: string;
  /** an off-plan session: it earns nothing, so it gets no marks */
  offPlan?: boolean;
}

export interface WeekMarker {
  /** the London date of a planned session done this week */
  day: string;
  /** "Mon", "Tue"... */
  label: string;
}

export interface FinishMarks {
  /** this session counts as one of the week's planned sessions: it gets "Session complete" */
  counts: boolean;
  /** the client's first ever planned session: "Session 01" */
  first: boolean;
  /** this session makes the week's planned number: "Week done" */
  weekDone: boolean;
  /** this week's planned sessions done, this one included, oldest first (never more than planned) */
  week: WeekMarker[];
  planned: number;
}

const DAY = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
const dayLabel = (iso: string) => DAY[(new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7]!;

const NONE = (planned: number): FinishMarks => ({ counts: false, first: false, weekDone: false, week: [], planned });

export function finishMarks(i: FinishMarksInput): FinishMarks {
  if (i.offPlan || i.planned <= 0) return NONE(Math.max(0, i.planned));
  // a second session on a day that's already counted adds nothing
  if (i.trainedDays.includes(i.today)) return NONE(i.planned);
  const before = countedSessionDays(i.trainedDays, i.planned, i.startedOn, i.today);
  const after = countedSessionDays([...i.trainedDays, i.today], i.planned, i.startedOn, i.today);
  const counts = after.includes(i.today) && !before.includes(i.today);
  if (!counts) return NONE(i.planned);
  const mon = mondayOf(i.today);
  const week = after.filter((d) => mondayOf(d) === mon).map((day) => ({ day, label: dayLabel(day) }));
  return {
    counts: true,
    first: before.length === 0,
    weekDone: week.length === i.planned,
    week,
    planned: i.planned,
  };
}

/** "Session 01", "Session 12": the count of planned sessions done, this one included. */
export const sessionNumber = (n: number) => `Session ${String(Math.max(1, n)).padStart(2, "0")}`;
