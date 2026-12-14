import type { HabitDef, Question } from "./plans";
import { addDays } from "./roadmap";
import { weekdayOf } from "./plans";
import { dayOnNumbers, type DayMacros, type MacroTarget } from "./roadmap-weeks";
import { numberChange } from "./checkin-review";

/**
 * Rhys's check-in review: the pure parts. Worked out from logs every time and never stored.
 * - The week is the 7 days up to and including the day they sent the check-in (London), the same
 *   week "Their last 4 weeks" counts back from.
 * - Sessions are capped at what Rhys planned, so extra never counts.
 * - Bodyweight is a plain average for Rhys. Nothing here praises or judges it.
 */

/* ------------------------------ this week against last week ------------------------------ */

export interface AnswerRow {
  id: string;
  label: string;
  kind: Question["kind"];
  unit?: string;
  now: unknown;
  then: unknown;
  /** "+0.4", "−1", "same" for two number answers; otherwise null */
  change: string | null;
}

/**
 * Each question on this week's form (as it was asked, Rhys's changes for them included) beside
 * last week's answer to the same question, matched by question id. A question this client isn't
 * asked any more doesn't come back.
 */
export function answerRows(
  now: { questions: Question[]; answers: Record<string, unknown> | null },
  then: { questions: Question[]; answers: Record<string, unknown> | null } | null,
): AnswerRow[] {
  const a = now.answers ?? {}, b = then?.answers ?? {};
  return now.questions.map((q) => ({
    id: q.id, label: q.label, kind: q.kind, unit: q.unit,
    now: a[q.id], then: then ? b[q.id] : undefined,
    change: q.kind === "number" && then ? numberChange(a[q.id], b[q.id]) : null,
  }));
}

/* ------------------------------ the week's numbers ------------------------------ */

export interface WeekFacts {
  /** the last day of the week: the day they sent the check-in (London) */
  end: string;
  startedOn: string | null;
  plannedPerWeek: number;
  /** one entry per finished session, London date */
  sessionDates: string[];
  /** the habits this client has (their tier's, with Rhys's changes for them) */
  habits: HabitDef[];
  habitDone: { day: string; key: string }[];
  /** numbers written against a habit (a weigh-in, steps) */
  habitValues: { day: string; key: string; value: number }[];
  food: DayMacros[];
  targets: { training: MacroTarget; rest: MacroTarget } | null;
  /** steps the phone sent, by date; a steps habit fills days without one */
  steps: Record<string, number>;
}

export interface WeekNumbers {
  from: string; to: string;
  /** days of the week since they started (7 for a whole week) */
  days: number;
  /** from a weigh-in habit in kg; null when they have none */
  weighIn: { avgKg: number | null; logged: number; prevAvgKg: number | null } | null;
  /** null when nothing's planned or the week began before they did */
  sessions: { done: number; planned: number } | null;
  habits: { done: number; due: number } | null;
  /** days on their food numbers; null with no food targets */
  food: { on: number; logged: number } | null;
  /** null when they have no steps habit */
  steps: { avg: number | null; logged: number } | null;
}

const started = (f: { startedOn: string | null }, d: string) => !f.startedOn || d >= f.startedOn;
const daysOf = (from: string) => Array.from({ length: 7 }, (_, i) => addDays(from, i));
const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
const oneDp = (n: number | null) => (n == null ? null : Math.round(n * 10) / 10);

/** The weigh-in habit: a "log" habit in kg. */
export const weighInHabit = (habits: HabitDef[]) => habits.find((h) => h.kind === "log" && h.unit?.trim().toLowerCase() === "kg") ?? null;
/** A steps habit: a target habit about steps (the same test as the roadmap). */
export const stepsHabit = (habits: HabitDef[]) => habits.find((h) => h.kind === "target" && /step/i.test(`${h.unit ?? ""} ${h.label}`)) ?? null;

function avgWeight(f: WeekFacts, key: string, from: string): { avg: number | null; logged: number } {
  const days = new Set(daysOf(from).filter((d) => started(f, d)));
  // one number a day: the last one written that day
  const byDay = new Map<string, number>();
  for (const v of f.habitValues) if (v.key === key && days.has(v.day) && v.value > 0) byDay.set(v.day, v.value);
  const xs = [...byDay.values()];
  return { avg: oneDp(mean(xs)), logged: xs.length };
}

export function weekNumbers(f: WeekFacts): WeekNumbers {
  const from = addDays(f.end, -6);
  const days = daysOf(from).filter((d) => started(f, d));
  const inWeek = new Set(days);

  const wh = weighInHabit(f.habits);
  const weighIn = wh ? (() => {
    const now = avgWeight(f, wh.id, from);
    return { avgKg: now.avg, logged: now.logged, prevAvgKg: avgWeight(f, wh.id, addDays(from, -7)).avg };
  })() : null;

  const sessions = f.plannedPerWeek > 0 && days.length === 7
    ? { done: Math.min(f.plannedPerWeek, f.sessionDates.filter((d) => inWeek.has(d)).length), planned: f.plannedPerWeek }
    : null;

  let due = 0, done = 0;
  const ticked = new Set(f.habitDone.map((h) => `${h.day}|${h.key}`));
  for (const d of days) {
    const wd = weekdayOf(d);
    for (const h of f.habits) {
      if (h.days.length && !h.days.includes(wd)) continue;
      due++;
      if (ticked.has(`${d}|${h.id}`)) done++;
    }
  }
  const habits = due ? { done, due } : null;

  const trained = new Set(f.sessionDates);
  const foodDays = f.food.filter((m) => inWeek.has(m.day));
  const food = f.targets
    ? {
      on: foodDays.filter((m) => dayOnNumbers(m, trained.has(m.day) ? f.targets!.training : f.targets!.rest)).length,
      logged: foodDays.filter((m) => m.proteinG != null || m.carbsG != null || m.fatG != null).length,
    }
    : null;

  const sh = stepsHabit(f.habits);
  const steps = sh ? (() => {
    const byDay = new Map<string, number>();
    for (const d of days) if (f.steps[d] != null) byDay.set(d, f.steps[d]!);
    for (const v of f.habitValues) if (v.key === sh.id && inWeek.has(v.day) && !byDay.has(v.day)) byDay.set(v.day, v.value);
    const xs = [...byDay.values()];
    const m = mean(xs);
    return { avg: m == null ? null : Math.round(m), logged: xs.length };
  })() : null;

  return { from, to: f.end, days: days.length, weighIn, sessions, habits, food, steps };
}

/* ------------------------------ saved replies ------------------------------ */

export interface Snippet { id: string; title: string; body: string }
export const MAX_SNIPPETS = 50;
export const SNIPPET_TITLE_MAX = 60;
export const SNIPPET_BODY_MAX = 4000;

export function snippetProblem(title: string, body: string): string | null {
  if (!title.trim()) return "Give it a short name.";
  if (title.trim().length > SNIPPET_TITLE_MAX) return `Keep the name under ${SNIPPET_TITLE_MAX} characters.`;
  if (!body.trim()) return "There's nothing to save yet.";
  if (body.trim().length > SNIPPET_BODY_MAX) return "That's a long one. Keep it under 4,000 characters.";
  return null;
}

/**
 * Puts a saved reply where the cursor is (replacing anything selected), with a space either side
 * if it would otherwise run into a word. Returns the new text and where the cursor goes.
 */
export function insertAt(text: string, start: number, end: number, insert: string): { text: string; cursor: number } {
  const s = Math.max(0, Math.min(start, text.length)), e = Math.max(s, Math.min(end, text.length));
  const before = text.slice(0, s), after = text.slice(e);
  const pre = before && !/\s$/.test(before) ? " " : "";
  const post = after && !/^\s/.test(after) ? " " : "";
  const out = `${before}${pre}${insert}${post}${after}`;
  return { text: out, cursor: (before + pre + insert).length };
}
