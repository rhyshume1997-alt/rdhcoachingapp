/**
 * Which days a client can fill their habits in for. Today and the two days before it (London dates).
 * Older days are read-only. The server checks it and Postgres repeats it (`habit_editable()`).
 *
 * "Complete for the day" is a note that they're finished with that day. Nothing here, or anywhere else,
 * counts a day from it: consistency, roadmap status, moving up and at risk are all worked out from the
 * ticks in `habit_log`.
 */

export const HABIT_DAYS_BACK = 2;

const plusDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** The days a client can edit, oldest first: the day before yesterday, yesterday, today. */
export const habitEditableDays = (today: string): string[] =>
  Array.from({ length: HABIT_DAYS_BACK + 1 }, (_, i) => plusDays(today, i - HABIT_DAYS_BACK));

export const canEditHabitDay = (today: string, day: string) => habitEditableDays(today).includes(day);

/**
 * Where the screen goes after "Complete for the day": the next day along, up to today. Finishing today
 * stays on today. The days aren't forced in any order and nobody is sent back to fill older ones in.
 */
export function nextHabitDay(today: string, day: string): string {
  const next = plusDays(day, 1);
  return next <= today ? next : day;
}

export interface HabitEntryIn { habitKey: string; done: boolean; value: number | null }
