import type { CoachAutomationId } from "./automations";

/**
 * What Rhys reads when a client does something: one sentence with their name and what's saved.
 *
 * The sentence is the title of the push and the line in Activity, so the two never disagree. The
 * line under it is a small detail that's safe on a lock screen: a count of ticks, a workout's name,
 * a day. Never a weight, a load, a calorie, an answer or anything they typed.
 */

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const at = (iso: string) => Date.parse(`${iso}T12:00:00Z`);
const dayName = (iso: string) => DAYS[(new Date(at(iso)).getUTCDay() + 6) % 7]!;
/** "Sunday 20 December" */
export const longDay = (iso: string) => `${dayName(iso)} ${new Date(at(iso)).getUTCDate()} ${new Date(at(iso)).toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" })}`;

/** "today", "yesterday", then the weekday, then the date once it's a week back. */
export function dayWord(day: string, today: string): string {
  const back = Math.round((at(today) - at(day)) / 86_400_000);
  return back === 0 ? "today" : back === 1 ? "yesterday" : back > 1 && back < 7 ? dayName(day) : longDay(day);
}

/** What one save changed on one habit day, read back from the rows in the same transaction. */
export interface HabitChange {
  day: string;
  /** ticks and targets that are different now */
  ticks: number;
  /** weigh-ins and other write-it-down habits whose number is different now */
  measures: number;
  done: number;
  due: number;
  /** every habit due that day was already done before this save */
  wasAll: boolean;
}

export type HabitAlert = "habits" | "habits_done" | "habits_edit" | "measure";

/** Which alert a save is, from what's stored. Null when nothing changed, or everything was cleared. */
export function habitAlert(c: HabitChange): HabitAlert | null {
  if (!c.ticks && !c.measures) return null;
  if (c.due > 0 && c.done === c.due) return c.wasAll ? "habits_edit" : "habits_done";
  if (c.wasAll) return "habits_edit";
  if (!c.ticks) return "measure";
  return c.done > 0 ? "habits" : null;
}

export type Activity =
  | { kind: HabitAlert; habits: HabitChange }
  | { kind: "food" }
  | { kind: "food_done" | "daily" | "cardio"; day: string }
  | { kind: "swap" }
  /** they wrote about pain or a setback. In the app only, never on a lock screen, and never what they wrote */
  | { kind: "flag_session" | "flag_checkin" }
  | { kind: "checkin"; dueOn: string }
  /** the lift's name and how many lifts had one. Never the load */
  | { kind: "pr"; lift: string; count: number }
  /** the workout's name from the programme, and the day it was finished */
  | { kind: "session_done"; workout: string | null; day: string };
export type ActivityKind = Activity["kind"];

/** Which switch in Reminders decides whether it buzzes. Off still leaves it in Activity. */
export const ALERT_SWITCH: Record<ActivityKind, CoachAutomationId | null> = {
  flag_session: null, flag_checkin: null,
  habits: "coach_habits", habits_done: "coach_habits", habits_edit: "coach_habits", measure: "coach_measure",
  food: "coach_food", food_done: "coach_food", swap: "coach_food", daily: "coach_daily", cardio: "coach_cardio",
  checkin: "coach_checkin", pr: "coach_pr", session_done: "coach_session_done",
};

export const TITLE_MAX = 60;
/** Name first, then what they did. A long name is what gets shortened, never the action. */
function sentence(name: string, did: string): string {
  const n = name.trim().replace(/\s+/g, " ") || "Someone";
  const room = TITLE_MAX - did.length - 1;
  return `${n.length > room ? `${n.slice(0, room - 1).trimEnd()}…` : n} ${did}`;
}

export function activityWords(name: string, a: Activity, today: string): { title: string; body: string } {
  switch (a.kind) {
    case "habits": return { title: sentence(name, a.habits.day === today ? "logged their daily habits." : `logged their habits for ${dayWord(a.habits.day, today)}.`), body: `${a.habits.done} of ${a.habits.due} ticked so far.` };
    case "habits_done": return { title: sentence(name, `completed all their habits for ${dayWord(a.habits.day, today)}.`), body: `${a.habits.done} of ${a.habits.due} ticked.` };
    case "habits_edit": return { title: sentence(name, `updated their habits for ${dayWord(a.habits.day, today)}.`), body: `Now ${a.habits.done} of ${a.habits.due} ticked.` };
    case "measure": return { title: sentence(name, "logged a measurement."), body: a.habits.day === today ? "It's on their page." : `For ${dayWord(a.habits.day, today)}.` };
    case "food": return { title: sentence(name, "logged food."), body: "It's in their food history." };
    case "food_done": return { title: sentence(name, `completed their food diary for ${dayWord(a.day, today)}.`), body: "It's in their food history." };
    case "swap": return { title: sentence(name, "swapped a food in their meal plan."), body: "It's on their meal plan." };
    case "flag_session": return { title: sentence(name, "may have mentioned pain or a setback."), body: "It's in a workout note. No automatic message went." };
    case "flag_checkin": return { title: sentence(name, "may have mentioned pain or a setback."), body: "It's in their check-in. Automatic messages wait until you've reviewed it." };
    case "daily": return { title: sentence(name, "answered their daily questions."), body: a.day === today ? "Their answers are on their page." : `For ${dayWord(a.day, today)}.` };
    case "cardio": return { title: sentence(name, "logged cardio."), body: a.day === today ? "It's on their page." : `For ${dayWord(a.day, today)}.` };
    case "checkin": return { title: sentence(name, "submitted a check-in."), body: `Due ${longDay(a.dueOn)}.` };
    case "pr": return { title: sentence(name, a.count > 1 ? `hit ${a.count} new PBs.` : "hit a new PB."), body: a.count > 1 ? `${a.lift} and ${a.count - 1} more.` : a.lift };
    case "session_done": {
      const when = a.day === today ? "" : `Finished ${dayWord(a.day, today)}.`;
      return { title: sentence(name, "completed a workout."), body: [a.workout ? `${a.workout}.` : "", when].filter(Boolean).join(" ") || "It's on their page." };
    }
  }
}

/** With private previews on, the lock screen says something's in and nothing else. */
export const PRIVATE_PREVIEW = { title: "RDH Coaching", body: "Something new from a client. Open the app to see it." };
