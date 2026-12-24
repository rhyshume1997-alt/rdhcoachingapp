import { weekdayOf, type CheckinTemplate, type HabitDef } from "./plans";
import { addDays } from "./roadmap";
import { estimateOneRepMax } from "../training/records";
import { fmtDate } from "../../lib/dates";

/**
 * What Rhys sees beside a check-in: their last four weeks, worked out from logs every time and
 * never stored. Only what's in the logs is said:
 * - sessions are capped at what Rhys planned each week, so extra never counts and rest days never
 *   count against anyone;
 * - lifts compare the best working set of the exercise actually done (a swap is logged against the
 *   performed exercise), never warm-ups or technique sets;
 * - patterns need at least three data points and never say one thing caused another;
 * - bodyweight is charted for Rhys but never turned into a pattern, praise or otherwise.
 */

export const WINDOW_WEEKS = 4;
export const CHART_POINTS = 12;

/** Set types that count for "lifts gone up". Warm-ups and technique sets never do. */
const LIFT_TYPES = new Set(["working", "straight", "top", "backoff", "amrap"]);
export const countsForLifts = (type: string) => LIFT_TYPES.has(type);

export interface ReviewSet { exerciseId: string; name: string; type: string; loadKg: number | null; reps: number | null; day: string }
export interface ReviewCheckin { id: string; dueOn: string; sentOn: string | null; answers: Record<string, unknown> | null; template: CheckinTemplate }

export interface ReviewFacts {
  /** the last day counted: the day they sent this check-in (London) */
  end: string;
  /** the check-in being reviewed */
  dueOn: string;
  startedOn: string | null;
  plannedPerWeek: number;
  /** 1 = Monday ... 7 = Sunday, the days they picked; may be empty */
  trainingDays: number[];
  /** one entry per finished session, London date */
  sessionDates: string[];
  habits: HabitDef[];
  /** ticked habits only */
  habitDone: { day: string; key: string }[];
  checkinDueDay: number | null;
  /** submitted check-ins up to and including this one, any order */
  checkins: ReviewCheckin[];
  /** completed sets from the last eight weeks; exerciseId is the exercise actually done */
  sets: ReviewSet[];
  sleep: { day: string; hours: number }[];
}

export interface SetQuote { loadKg: number; reps: number; day: string }
export interface Riser { exerciseId: string; name: string; now: SetQuote; was: SetQuote; pct: number }
export interface ChartPoint { d: string; v: number }
export interface Chart {
  id: string; label: string; unit: string;
  /** a 1–10 scale answer */
  scale: boolean;
  /** a bodyweight number: charted, never a pattern */
  weight: boolean;
  points: ChartPoint[];
}

export interface Review {
  from: string; to: string;
  /** full weeks since they started, up to 4: a week only counts once it is a whole one */
  fullWeeks: number;
  sessions: { done: number; planned: number } | null;
  habits: { done: number; due: number } | null;
  checkins: { onTime: number; due: number } | null;
  lifts: { up: number; of: number; risers: Riser[] };
  charts: Chart[];
  patterns: string[];
}

/** What Rhys attached to a reply, frozen as it was when he sent it. */
export interface ReplyExtras {
  voice?: {id:string; key:string; type:string};
  numbers?: { from: string; to: string; sessions: Review["sessions"]; habits: Review["habits"]; checkins: Review["checkins"]; lifts: Review["lifts"] };
  charts?: Chart[];
  photos?: { slot: string; items: { mediaId: string; dueOn: string }[] };
  /** a Loom video Rhys sent with the reply: the embed URL only (see loom.ts) */
  loom?: string;
}

const between = (d: string, from: string, to: string) => d >= from && d <= to;
const started = (f: { startedOn: string | null }, d: string) => !f.startedOn || d >= f.startedOn;

/** Weeks counted back from `end`, newest first, skipping any that began before they started. */
function weeksBack(f: { end: string; startedOn: string | null }, n: number): { from: string; to: string }[] {
  const out: { from: string; to: string }[] = [];
  for (let i = 0; i < n; i++) {
    const to = addDays(f.end, -7 * i);
    const from = addDays(to, -6);
    if (!started(f, from)) break;
    out.push({ from, to });
  }
  return out;
}

/** Sessions done of planned, each week capped at planned. */
export function sessionAdherence(f: Pick<ReviewFacts, "end" | "startedOn" | "plannedPerWeek" | "sessionDates">): { done: number; planned: number } | null {
  if (!(f.plannedPerWeek > 0)) return null;
  const weeks = weeksBack(f, WINDOW_WEEKS);
  if (!weeks.length) return null;
  let done = 0;
  for (const w of weeks) done += Math.min(f.plannedPerWeek, f.sessionDates.filter((d) => between(d, w.from, w.to)).length);
  return { done, planned: f.plannedPerWeek * weeks.length };
}

function habitCount(f: Pick<ReviewFacts, "habits" | "habitDone" | "startedOn">, from: string, to: string): { done: number; due: number } | null {
  if (!f.habits.length) return null;
  const ticked = new Set(f.habitDone.map((h) => `${h.day}|${h.key}`));
  let done = 0, due = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) {
    if (!started(f, d)) continue;
    const wd = weekdayOf(d);
    for (const h of f.habits) {
      if (h.days.length && !h.days.includes(wd)) continue;
      due++;
      if (ticked.has(`${d}|${h.id}`)) done++;
    }
  }
  return due ? { done, due } : null;
}

export function habitAdherence(f: Pick<ReviewFacts, "end" | "habits" | "habitDone" | "startedOn">) {
  return habitCount(f, addDays(f.end, -(WINDOW_WEEKS * 7 - 1)), f.end);
}

/** Check-ins due in the window (and this one), sent on or before the day they were due. */
export function checkinsOnTime(f: Pick<ReviewFacts, "end" | "dueOn" | "startedOn" | "checkinDueDay" | "checkins">): { onTime: number; due: number } | null {
  if (f.checkinDueDay == null) return null;
  const from = addDays(f.end, -(WINDOW_WEEKS * 7 - 1));
  const dues = new Set<string>([f.dueOn]);
  for (let d = from; d <= f.end; d = addDays(d, 1)) if (weekdayOf(d) === f.checkinDueDay && started(f, d) && d <= f.dueOn) dues.add(d);
  for (const c of f.checkins) if (between(c.dueOn, from, f.dueOn)) dues.add(c.dueOn);
  let onTime = 0;
  for (const d of dues) {
    const c = f.checkins.find((x) => x.dueOn === d);
    if (c?.sentOn && c.sentOn <= d) onTime++;
  }
  return { onTime, due: dues.size };
}

function bestSets(sets: ReviewSet[], from: string, to: string): Map<string, SetQuote & { e1rm: number; name: string }> {
  const best = new Map<string, SetQuote & { e1rm: number; name: string }>();
  for (const s of sets) {
    if (!between(s.day, from, to) || !countsForLifts(s.type)) continue;
    if (!(s.loadKg! > 0) || !(s.reps! >= 1) || s.reps! > 12) continue;
    const e = estimateOneRepMax(s.loadKg!, s.reps!);
    const b = best.get(s.exerciseId);
    if (!b || e > b.e1rm) best.set(s.exerciseId, { loadKg: s.loadKg!, reps: s.reps!, day: s.day, e1rm: e, name: s.name });
  }
  return best;
}

/**
 * Of the exercises trained in both the last four weeks and the four before, how many have a
 * better best working set (by estimated 1RM). The top three risers quote the real sets.
 */
export function liftChange(sets: ReviewSet[], end: string): Review["lifts"] {
  const from = addDays(end, -(WINDOW_WEEKS * 7 - 1));
  const now = bestSets(sets, from, end);
  const before = bestSets(sets, addDays(from, -WINDOW_WEEKS * 7), addDays(from, -1));
  let up = 0, of = 0;
  const risers: Riser[] = [];
  for (const [id, n] of now) {
    const b = before.get(id);
    if (!b) continue;
    of++;
    if (n.e1rm > b.e1rm + 1e-9) {
      up++;
      risers.push({ exerciseId: id, name: n.name, now: { loadKg: n.loadKg, reps: n.reps, day: n.day }, was: { loadKg: b.loadKg, reps: b.reps, day: b.day }, pct: Math.round(((n.e1rm - b.e1rm) / b.e1rm) * 1000) / 10 });
    }
  }
  risers.sort((a, b) => b.pct - a.pct || a.name.localeCompare(b.name));
  return { up, of, risers: risers.slice(0, 3) };
}

const isWeight = (q: { unit?: string; prefillFrom?: string; label: string }) =>
  q.prefillFrom === "weight_avg" || /^(kg|kgs|lb|lbs|st|stone)$/i.test((q.unit ?? "").trim()) || /\b(body ?weight|weigh)/i.test(q.label);

const num = (v: unknown): number | null => {
  if (v == null || v === "" || typeof v === "boolean") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** Every number or scale answer over time, matched by question id across form versions. */
export function checkinCharts(checkins: ReviewCheckin[]): Chart[] {
  const sorted = [...checkins].sort((a, b) => a.dueOn.localeCompare(b.dueOn)).slice(-CHART_POINTS);
  const byId = new Map<string, Chart>();
  // the newest form decides the order and the wording
  for (const c of [...sorted].reverse()) {
    for (const q of c.template.sections.flatMap((s) => s.questions)) {
      if ((q.kind !== "number" && q.kind !== "scale") || byId.has(q.id)) continue;
      byId.set(q.id, { id: q.id, label: q.label, unit: q.kind === "scale" ? "" : (q.unit ?? "").trim(), scale: q.kind === "scale", weight: q.kind === "number" && isWeight(q), points: [] });
    }
  }
  for (const c of sorted) for (const ch of byId.values()) {
    const v = num(c.answers?.[ch.id]);
    if (v != null) ch.points.push({ d: c.dueOn, v });
  }
  return [...byId.values()].filter((c) => c.points.length >= 2);
}

/** Logged sleep and habit ticks, a point a week, up to twelve weeks. */
export function logCharts(f: Pick<ReviewFacts, "end" | "startedOn" | "sleep" | "habits" | "habitDone">): Chart[] {
  const weeks = weeksBack(f, CHART_POINTS).reverse();
  const out: Chart[] = [];
  const sleep: ChartPoint[] = [];
  for (const w of weeks) {
    const hs = f.sleep.filter((s) => between(s.day, w.from, w.to)).map((s) => s.hours);
    if (hs.length) sleep.push({ d: w.to, v: Math.round((hs.reduce((a, b) => a + b, 0) / hs.length) * 10) / 10 });
  }
  if (sleep.length >= 2) out.push({ id: "log:sleep", label: "Sleep they logged", unit: "h", scale: false, weight: false, points: sleep });
  const habits: ChartPoint[] = [];
  for (const w of weeks) {
    const h = habitCount(f, w.from, w.to);
    if (h) habits.push({ d: w.to, v: Math.round((h.done / h.due) * 100) });
  }
  if (habits.length >= 2) out.push({ id: "log:habits", label: "Habits ticked", unit: "%", scale: false, weight: false, points: habits });
  return out;
}

const lower = (s: string) => (s.length > 1 && s[1] === s[1]!.toLowerCase() ? s[0]!.toLowerCase() + s.slice(1) : s);
const show = (v: number, unit: string) => `${Number.isInteger(v) ? v.toLocaleString("en-GB") : v.toFixed(1)}${unit === "%" ? "%" : unit === "h" ? "h" : ""}`;

/**
 * Plain one-liners, only when the data shows them in at least three points. Nothing about
 * bodyweight, and nothing that says one thing caused another.
 */
export function findPatterns(charts: Chart[], f: Pick<ReviewFacts, "end" | "startedOn" | "trainingDays" | "sessionDates" | "sleep">): string[] {
  const out: string[] = [];
  const usable = charts.filter((c) => !c.weight && c.points.length >= 3);

  // a change since the first point that held for at least two later points
  for (const c of usable) {
    const first = c.points[0]!, last = c.points[c.points.length - 1]!;
    const delta = last.v - first.v;
    const big = c.scale ? Math.abs(delta) >= 2 : c.unit === "%" ? Math.abs(delta) >= 15 : first.v !== 0 && Math.abs(delta / first.v) >= 0.1;
    if (!big) continue;
    const held = c.points.slice(1).filter((p) => (delta > 0 ? p.v > first.v : p.v < first.v)).length;
    if (held < 2) continue;
    const dir = delta > 0 ? "up" : "down";
    const amount = c.scale ? `${Math.abs(Math.round(delta * 10) / 10)} point${Math.abs(delta) === 1 ? "" : "s"}`
      : c.unit === "%" ? `${Math.abs(Math.round(delta))} points` : `${Math.abs(Math.round((delta / first.v) * 100))}%`;
    out.push(`${c.label}: ${dir} ${amount}, from ${show(first.v, c.unit)} on ${fmtDate(first.d)} to ${show(last.v, c.unit)} on ${fmtDate(last.d)}, over ${c.points.length} ${c.id.startsWith("log:") ? "weeks of logs" : "check-ins"}. What's changed?`);
  }

  // two answers that moved the same way over the same last three check-ins
  const fromCheckins = usable.filter((c) => !c.id.startsWith("log:"));
  const dirOf = (c: Chart) => {
    const p = c.points.slice(-3);
    if (p[0]!.v < p[1]!.v && p[1]!.v < p[2]!.v) return "gone up";
    if (p[0]!.v > p[1]!.v && p[1]!.v > p[2]!.v) return "dropped";
    return null;
  };
  const sameDays = (a: Chart, b: Chart) => a.points.slice(-3).map((p) => p.d).join() === b.points.slice(-3).map((p) => p.d).join();
  pair: for (let i = 0; i < fromCheckins.length; i++) {
    for (let j = i + 1; j < fromCheckins.length; j++) {
      const a = fromCheckins[i]!, b = fromCheckins[j]!;
      const d = dirOf(a);
      if (d && d === dirOf(b) && sameDays(a, b)) { const run = (x: Chart) => x.points.slice(-3).map((p) => show(p.v, x.unit)).join(", ");
        out.push(`${a.label} (${run(a)}) and ${lower(b.label)} (${run(b)}) have both ${d} over the last 3 check-ins, ${fmtDate(a.points.at(-3)!.d)} to ${fmtDate(a.points.at(-1)!.d)}. Have they noticed?`); break pair; }
    }
  }

  // sleep before the training days they picked but didn't train
  if (f.trainingDays.length && f.sleep.length) {
    const from = addDays(f.end, -(WINDOW_WEEKS * 7 - 1));
    const trained = new Set(f.sessionDates);
    const sleep = new Map(f.sleep.map((s) => [s.day, s.hours]));
    // the nights before days they did train too, or there's nothing to compare with
    let missed = 0, short = 0, went = 0, wentShort = 0;
    for (let d = from; d < f.end; d = addDays(d, 1)) {
      if (!started(f, d) || !f.trainingDays.includes(weekdayOf(d)) || !sleep.has(d)) continue;
      if (trained.has(d)) { went++; if (sleep.get(d)! < 6) wentShort++; continue; }
      missed++;
      if (sleep.get(d)! < 6) short++;
    }
    if (missed >= 3 && short >= 3 && went >= 3 && short / missed > wentShort / went) {
      out.push(`Sleep was under 6h the night before ${short} of the ${missed} training days they missed and ${wentShort} of the ${went} they trained, ${fmtDate(from)} to ${fmtDate(f.end)}. How were those days?`);
    }
  }
  return out.slice(0, 3);
}

export function buildReview(f: ReviewFacts): Review {
  const charts = [...checkinCharts(f.checkins), ...logCharts(f)];
  return {
    from: addDays(f.end, -(WINDOW_WEEKS * 7 - 1)), to: f.end, fullWeeks: weeksBack(f, WINDOW_WEEKS).length,
    sessions: sessionAdherence(f),
    habits: habitAdherence(f),
    checkins: checkinsOnTime(f),
    lifts: liftChange(f.sets, f.end),
    charts,
    patterns: findPatterns(charts, f),
  };
}

export const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 100) : 0);
/** The set as it was logged: 46.25kg stays 46.25kg. */
export const quote = (s: SetQuote) => `${Math.round(s.loadKg * 100) / 100}kg × ${s.reps}`;

/** The one-line summary Rhys can attach, in words the client reads. */
export function numbersLine(n: NonNullable<ReplyExtras["numbers"]>): string[] {
  const out: string[] = [];
  if (n.sessions) out.push(`Sessions: ${n.sessions.done} of ${n.sessions.planned} planned`);
  if (n.habits) out.push(`Habits ticked: ${pct(n.habits.done, n.habits.due)}%`);
  if (n.checkins) out.push(`Check-ins on time: ${n.checkins.onTime} of ${n.checkins.due}`);
  if (n.lifts.of) out.push(`Lifts gone up: ${n.lifts.up} of ${n.lifts.of}`);
  return out;
}
