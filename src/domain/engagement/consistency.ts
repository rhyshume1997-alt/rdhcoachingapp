/**
 * Consistency is measured against the plan, not against "more".
 *
 * - A prescribed rest day is on plan by definition. It never breaks a streak.
 * - An unscheduled day is neutral. It neither extends nor breaks a streak.
 * - A prescribed training day counts once the session is completed.
 * - Today is never counted as missed while it is still today.
 * - Extra unprescribed sessions earn nothing. We do not reward excess training.
 */

export type PlannedDay = "training" | "rest" | "unscheduled";

export interface DayRecord {
  date: string; // YYYY-MM-DD
  planned: PlannedDay;
  completedSession: boolean;
}

export type DayOutcome = "on_plan" | "missed" | "neutral" | "pending";

export function outcome(day: DayRecord, today: string): DayOutcome {
  if (day.planned === "unscheduled") return "neutral";
  if (day.planned === "rest") return day.date > today ? "pending" : "on_plan";
  if (day.completedSession) return "on_plan";
  return day.date >= today ? "pending" : "missed";
}

/**
 * Consecutive on plan prescribed days, counting back from today. Neutral and pending days
 * are skipped, not counted. A missed prescribed session ends the run.
 */
export function onPlanStreak(days: DayRecord[], today: string): number {
  const sorted = [...days].filter((d) => d.date <= today).sort((a, b) => (a.date < b.date ? 1 : -1));
  let streak = 0;
  for (const d of sorted) {
    const o = outcome(d, today);
    if (o === "missed") break;
    if (o === "on_plan") streak++;
  }
  return streak;
}

export interface WeekAdherence {
  prescribedSessions: number;
  completedPrescribed: number;
  /** 0..1, null when nothing was prescribed */
  ratio: number | null;
}

export function weekAdherence(days: DayRecord[], today: string): WeekAdherence {
  const due = days.filter((d) => d.planned === "training" && d.date <= today);
  const done = due.filter((d) => d.completedSession).length;
  // a session due today but not yet done is not counted against the client
  const pendingToday = due.filter((d) => d.date === today && !d.completedSession).length;
  const prescribed = due.length - pendingToday;
  return {
    prescribedSessions: prescribed,
    completedPrescribed: done,
    ratio: prescribed > 0 ? Math.min(1, done / prescribed) : null,
  };
}
