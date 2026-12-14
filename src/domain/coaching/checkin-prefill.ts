/**
 * The weekly check-in, with what the app already knows filled in.
 *
 * "From your logs this week" is worked out from the client's own rows over the last 7 days
 * (today included): their weigh-ins, steps, finished sessions against planned, and habit ticks.
 * Number questions the logs can answer start with that number in the box; the client can change
 * it, and only 3+ days of data fill anything. Choice and scale questions can copy last week's
 * answer in one tap. Text and photos are never copied.
 *
 * Nothing here praises or judges. A weigh-in is the client's own: it's shown back to them on their
 * own form and nowhere else. Sessions are capped at planned: doing more never shows as more.
 */
import { weekdayOf, type HabitDef, type PrefillSource, type Question } from "./plans";

/** The days "this week" covers: the last 7, today included. */
export const WEEK_DAYS = 7;
/** Fewer days than this and a number isn't filled in (one weigh-in isn't an average). */
export const MIN_DAYS = 3;

export interface HabitDay { day: string; key: string; done: boolean; value: number | null }
export interface BodyDay { day: string; weightKg: number | null; steps: number | null }

export interface WeekFacts {
  /** London date, YYYY-MM-DD */
  today: string;
  /** when they started; nothing before it counts */
  startOn?: string | null;
  /** their habits now (habitsFor) */
  habits: HabitDef[];
  /** their habit_log rows for the window */
  logs: HabitDay[];
  /** body_metric rows (imported weights, older data): used for a day with no habit number */
  body?: BodyDay[];
  /** London dates of finished sessions in the window, one per session */
  sessionDates: string[];
  plannedPerWeek: number;
}

export interface WeekLogs {
  from: string;
  to: string;
  weighIn: { avgKg: number; days: number } | null;
  steps: { avg: number; days: number } | null;
  /** done is capped at planned. Null when nothing's planned. */
  sessions: { done: number; planned: number } | null;
  /** due habit-days ticked. Today only counts what's ticked so far (the day isn't over). */
  habits: { ticked: number; due: number } | null;
}

const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const round1 = (n: number) => Math.round(n * 10) / 10;
const ok = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

/** The weigh-in habit: a "log" habit in kg. */
export function weighInHabit(hs: HabitDef[]): HabitDef | undefined {
  return hs.find((h) => h.kind === "log" && /^kgs?$/i.test((h.unit ?? "").trim()));
}

/** The steps habit: a number habit counted in steps (or called steps with no other unit). */
export function stepsHabit(hs: HabitDef[]): HabitDef | undefined {
  return hs.find((h) => h.kind !== "tick" && (/\bsteps?\b/i.test(h.unit ?? "") || (!(h.unit ?? "").trim() && /\bsteps?\b/i.test(h.label))));
}

/** One number a day: the habit's if they wrote one, else body_metric's. */
function perDay(from: string, to: string, habit: HabitDef | undefined, logs: HabitDay[], body: BodyDay[], pick: (b: BodyDay) => number | null, valid: (n: number) => boolean) {
  const days = new Map<string, number>();
  for (const b of body) { const v = pick(b); if (b.day >= from && b.day <= to && ok(v) && valid(v)) days.set(b.day, v); }
  if (habit) for (const l of logs) if (l.key === habit.id && l.day >= from && l.day <= to && ok(l.value) && valid(l.value)) days.set(l.day, l.value);
  return [...days.values()];
}

export function weekFromLogs(f: WeekFacts): WeekLogs {
  const to = f.today;
  const from = addDays(to, -(WEEK_DAYS - 1));
  const body = f.body ?? [];
  const kg = perDay(from, to, weighInHabit(f.habits), f.logs, body, (b) => b.weightKg, (n) => n >= 20 && n <= 400);
  const st = perDay(from, to, stepsHabit(f.habits), f.logs, body, (b) => b.steps, (n) => n >= 0 && n <= 200_000);
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

  const planned = Math.min(7, Math.max(0, Math.floor(ok(f.plannedPerWeek) ? f.plannedPerWeek : 0)));
  const done = f.sessionDates.filter((d) => d >= from && d <= to).length;

  // habit-days: from the later of the window's start and the day they started
  const start = f.startOn && f.startOn > from ? f.startOn : from;
  const ticks = new Set(f.logs.filter((l) => l.done).map((l) => `${l.day}|${l.key}`));
  let ticked = 0, due = 0;
  for (let d = start; d <= to; d = addDays(d, 1)) {
    for (const h of f.habits) {
      if (h.days.length && !h.days.includes(weekdayOf(d))) continue;
      const t = ticks.has(`${d}|${h.id}`);
      if (d === to && !t) continue;
      due++;
      if (t) ticked++;
    }
  }

  return {
    from, to,
    weighIn: kg.length ? { avgKg: round1(mean(kg)), days: kg.length } : null,
    steps: st.length ? { avg: Math.round(mean(st)), days: st.length } : null,
    sessions: planned ? { done: Math.min(planned, done), planned } : null,
    habits: due ? { ticked, due } : null,
  };
}

const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;
const thousands = (n: number) => n.toLocaleString("en-GB");

export interface WeekLine { id: "weighIn" | "steps" | "sessions" | "habits"; label: string; value: string; note?: string }

/** The strip at the top of the form, in plain words. No praise, nothing to beat. */
export function weekLines(w: WeekLogs): WeekLine[] {
  const out: WeekLine[] = [];
  if (w.weighIn) out.push({ id: "weighIn", label: "Average weigh-in", value: `${w.weighIn.avgKg.toFixed(1)} kg`, note: days(w.weighIn.days) });
  if (w.steps) out.push({ id: "steps", label: "Average steps", value: thousands(w.steps.avg), note: days(w.steps.days) });
  if (w.sessions) out.push({ id: "sessions", label: "Sessions", value: `${w.sessions.done} of ${w.sessions.planned}`, note: "planned" });
  if (w.habits) out.push({ id: "habits", label: "Habits ticked", value: `${w.habits.ticked} of ${w.habits.due}` });
  return out;
}

/* ------------------------------ which questions the logs can answer ------------------------------ */

// lifts, goals and targets aren't this week's average, even with "weight" or "steps" in them
const NOT_AN_AVERAGE = /\b(lift|lifted|lifting|squat|bench|deadlift|press|row|set|sets|reps?|pb|pr|1rm|e1rm|goal|target|aim|start|starting)\b/i;

export function weightQuestion(q: Question): boolean {
  if (q.kind !== "number") return false;
  if (q.prefillFrom) return q.prefillFrom === "weight_avg";
  return /^kgs?$/i.test((q.unit ?? "").trim()) && /\bweigh/i.test(q.label) && !NOT_AN_AVERAGE.test(q.label);
}

export function stepsQuestion(q: Question): boolean {
  if (q.kind !== "number") return false;
  if (q.prefillFrom) return q.prefillFrom === "steps_avg";
  const unit = (q.unit ?? "").trim();
  return /\bsteps?\b/i.test(q.label) && (!unit || /\bsteps?\b/i.test(unit)) && !NOT_AN_AVERAGE.test(q.label);
}

export interface Fill { value: number; days: number | null }

/**
 * The numbers to start the boxes with, by question id: the average weigh-in for a kg weight
 * question, average steps for a steps one. Only with 3+ days of data.
 */
export function prefillFromLogs(questions: Question[], w: WeekLogs): Record<string, Fill> {
  const out: Record<string, Fill> = {};
  for (const q of questions) {
    if (weightQuestion(q) && w.weighIn && w.weighIn.days >= MIN_DAYS) out[q.id] = { value: w.weighIn.avgKg, days: w.weighIn.days };
    else if (stepsQuestion(q) && w.steps && w.steps.days >= MIN_DAYS) out[q.id] = { value: w.steps.avg, days: w.steps.days };
  }
  return out;
}

/** The demo's older shape: numbers by source, no day counts. Only questions Rhys pointed at a source. */
export function prefillFromKnown(questions: Question[], known: Partial<Record<PrefillSource, number | null>>): Record<string, Fill> {
  const out: Record<string, Fill> = {};
  for (const q of questions) {
    const v = q.kind === "number" && q.prefillFrom ? known[q.prefillFrom] : null;
    if (ok(v)) out[q.id] = { value: v, days: null };
  }
  return out;
}

/* ------------------------------ same as last week ------------------------------ */

const empty = (v: unknown) => v == null || (typeof v === "string" && v.trim() === "");

/**
 * Last week's answer to a choice or scale question, if it still fits the question as it's asked
 * now (a choice that's still an option, a scale of 1 to 10). Never text or numbers.
 */
export function lastWeekAnswer(q: Question, prev: unknown): string | number | null {
  if (q.kind === "scale") return typeof prev === "number" && Number.isInteger(prev) && prev >= 1 && prev <= 10 ? prev : null;
  if (q.kind === "choice") return typeof prev === "string" && (q.options ?? []).some((o) => o.trim() && o === prev) ? prev : null;
  return null;
}

/** "Fill the rest from last week": last week's answers for the choice and scale questions still empty. */
export function fillRestFromLastWeek(questions: Question[], answers: Record<string, unknown>, last: Record<string, unknown> | null | undefined): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  if (!last) return out;
  for (const q of questions) {
    if (!empty(answers[q.id])) continue;
    const v = lastWeekAnswer(q, last[q.id]);
    if (v != null) out[q.id] = v;
  }
  return out;
}

/* ------------------------------ starting the boxes ------------------------------ */

/**
 * What to change in a draft so its number boxes show this week's logs, never over the client's own
 * typing. `offered` is what was put in before (by question id). A box gets a number when:
 *  - it's empty and nothing was offered for it yet (a box they cleared stays clear), or
 *  - it still holds the number offered last time, untouched, and the week has moved on since.
 * Returns the answers to write and the new offered record.
 */
export function startBoxes(answers: Record<string, unknown>, fills: Record<string, Fill>, offered: Record<string, number>): { set: Record<string, number>; offered: Record<string, number> } {
  const set: Record<string, number> = {};
  const next: Record<string, number> = { ...offered };
  for (const [id, f] of Object.entries(fills)) {
    const cur = answers[id];
    if (empty(cur)) {
      if (id in offered) continue;
      set[id] = f.value;
      next[id] = f.value;
    } else if (cur === f.value) {
      next[id] = f.value;
    } else if (id in offered && cur === offered[id]) {
      set[id] = f.value;
      next[id] = f.value;
    }
  }
  return { set, offered: next };
}
