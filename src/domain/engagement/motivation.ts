import { applyToBests, bestsFromHistory, detectRecords, estimateOneRepMax, headlineRecord, type PersonalRecord } from "../training/records";
import type { ExerciseRef, LoggedSet } from "../training/types";
import type { LiftPoint } from "./progress";

/**
 * Small moments that make doing the plan feel good. Every number here comes from logged data.
 *
 * Rules (from the brief and Rhys):
 * - Sessions count against what Rhys planned, capped at planned. Extra sessions never fill anything up.
 * - Nothing resets. A week that wasn't on plan just doesn't add one. Rest days never count against anyone.
 * - Records only from completed working sets (no warm-ups, no technique sets), as everywhere else.
 * - No volume, no bodyweight, no comparing clients, no random rewards.
 */

const DAY_MS = 86_400_000;
export const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
/** 1 = Monday … 7 = Sunday */
const weekday = (iso: string) => ((new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
export const mondayOf = (iso: string) => addDays(iso, 1 - weekday(iso));

/** Planned sessions a week: Rhys's training days if set, otherwise one per workout. Never more than 7. */
export function plannedPerWeek(trainingDaysPerWeek: number | null | undefined, workouts: number): number {
  return Math.max(0, Math.min(7, trainingDaysPerWeek || workouts));
}

export interface WeekFill { planned: number; done: number; complete: boolean }

/** This week's planned sessions done, counted as days trained and capped at planned. */
export function weekFill(trainedDays: Iterable<string>, today: string, planned: number): WeekFill {
  const mon = mondayOf(today), sun = addDays(mon, 6);
  const days = new Set([...trainedDays].filter((d) => d >= mon && d <= sun));
  const done = Math.min(planned, days.size);
  return { planned, done, complete: planned > 0 && done >= planned };
}

/**
 * Weeks on plan since they started: each finished week where they trained on at least the planned
 * number of days, plus this week once it's done. It only ever counts up. A quiet week adds nothing
 * and takes nothing away, so there's no streak to lose.
 */
export function weeksOnPlan(trainedDays: Iterable<string>, startedOn: string | null, today: string, planned: number): number {
  if (planned <= 0) return 0;
  const days = [...new Set(trainedDays)].filter((d) => d <= today).sort();
  const first = startedOn ?? days[0];
  if (!first) return 0;
  const perWeek = new Map<string, number>();
  for (const d of days) if (d >= first) perWeek.set(mondayOf(d), (perWeek.get(mondayOf(d)) ?? 0) + 1);
  let n = 0;
  for (const [, count] of perWeek) if (count >= planned) n++;
  return n;
}

export interface DatedSet extends LoggedSet {
  /** the day it was done (Europe/London), YYYY-MM-DD */
  date: string;
}

export interface RecordEvent { exerciseId: string; name: string; date: string; record: PersonalRecord }

/**
 * Personal records, replayed from the full history in order. One per exercise per day (the best one),
 * so set-by-set progress inside a session counts once. A first ever set is never a record.
 */
export function recordEvents(sets: DatedSet[], refs: Record<string, ExerciseRef>): RecordEvent[] {
  const byEx = new Map<string, DatedSet[]>();
  for (const s of sets) if (s.completedAt) byEx.set(s.exerciseId, [...(byEx.get(s.exerciseId) ?? []), s]);
  const out: RecordEvent[] = [];
  for (const [id, xs] of byEx) {
    const ref = refs[id];
    if (!ref) continue;
    xs.sort((a, b) => a.date.localeCompare(b.date) || (a.completedAt ?? "").localeCompare(b.completedAt ?? "") || a.setIndex - b.setIndex);
    let bests = bestsFromHistory([], ref);
    // each set is judged against the bests before that day, so "was" means before this session
    let dayStart = bests, day = "";
    const dayBest = new Map<string, PersonalRecord>();
    for (const s of xs) {
      if (s.date !== day) { day = s.date; dayStart = bests; }
      const r = headlineRecord(detectRecords(s, ref, dayStart));
      if (r) {
        const prev = dayBest.get(s.date);
        if (!prev || rank(r) > rank(prev) || (rank(r) === rank(prev) && r.value >= prev.value)) dayBest.set(s.date, r);
      }
      bests = applyToBests(bests, s, ref);
    }
    for (const [date, record] of dayBest) out.push({ exerciseId: id, name: ref.name, date, record });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name));
}
const rank = (r: PersonalRecord) => (r.kind === "heaviest" ? 3 : r.kind === "e1rm" ? 2 : 1);

export interface RecentRecords {
  /** records in the window, one per exercise per day */
  count: number;
  /** the latest record on each exercise, newest first */
  latest: RecordEvent[];
}

/** Records in the last `days` days (today included). */
export function recentRecords(events: RecordEvent[], today: string, days = 28, max = 8): RecentRecords {
  const from = addDays(today, -(days - 1));
  const inWindow = events.filter((e) => e.date >= from && e.date <= today);
  const seen = new Set<string>();
  const latest = inWindow.filter((e) => (seen.has(e.exerciseId) ? false : (seen.add(e.exerciseId), true))).slice(0, max);
  return { count: inWindow.length, latest };
}

export function pbMessage(name:string,r:PersonalRecord,total:number) {
  const intro=total>1?`${total} PBs today. `:"";
  const lift=name.length>58?name.slice(0,57)+"…":name;
  const set=r.loadKg>0?`${r.loadKg} kg for ${r.reps} ${r.reps===1?"rep":"reps"}`:`${r.reps} reps`;
  const change=r.previous!=null && r.kind==="heaviest" ? `That's up from ${r.previous} kg.` :
    r.previous!=null && r.kind==="reps_at_load" ? `Your previous best was ${r.previous} reps.` : "Your strongest set yet.";
  return `${intro}${lift} PB! ${set}. ${change} Love seeing that progress.`;
}

export function recordText(r: PersonalRecord): string {
  const kg = (n: number) => `${n}kg`;
  if (r.kind === "heaviest") return `${kg(r.loadKg)} × ${r.reps}, heaviest yet (was ${kg(r.previous ?? 0)})`;
  if (r.kind === "e1rm") return `${kg(r.loadKg)} × ${r.reps}, strongest set yet`;
  return r.loadKg > 0 ? `${r.reps} reps at ${kg(r.loadKg)} (was ${r.previous})` : `${r.reps} reps (was ${r.previous})`;
}

export interface WeekRecapInput {
  today: string;
  startedOn: string | null;
  planned: number;
  trainedDays: Iterable<string>;
  records: RecordEvent[];
  /** days where every habit due that day was ticked */
  habitDays: Iterable<string>;
  /** due dates of check-ins they sent */
  checkinsSent: Iterable<string>;
}

export interface WeekRecap { from: string; to: string; title: string; lines: { k: string; v: string }[] }

/**
 * Last week in real numbers, shown Monday to Wednesday. Only things that happened: a line for
 * something they didn't do is left out rather than shown as a zero. Sessions are capped at planned.
 */
export function weekRecap(i: WeekRecapInput): WeekRecap | null {
  if (weekday(i.today) > 3 || i.planned <= 0) return null;
  const from = addDays(mondayOf(i.today), -7), to = addDays(from, 6);
  if (i.startedOn && i.startedOn > from) return null;
  const inWeek = (d: string) => d >= from && d <= to;
  const trained = new Set([...i.trainedDays].filter(inWeek)).size;
  const done = Math.min(i.planned, trained);
  const prs = i.records.filter((r) => inWeek(r.date)).length;
  const habits = new Set([...i.habitDays].filter(inWeek)).size;
  const sent = [...i.checkinsSent].some(inWeek);
  if (!trained && !prs && !habits && !sent) return null;
  const lines: WeekRecap["lines"] = [{ k: done >= i.planned ? "All planned sessions done" : "Planned sessions", v: `${done} of ${i.planned}` }];
  if (prs) lines.push({ k: prs === 1 ? "Personal record" : "Personal records", v: String(prs) });
  if (habits) lines.push({ k: "Days with every habit ticked", v: String(habits) });
  if (sent) lines.push({ k: "Check-in", v: "Sent" });
  return { from, to, title: done >= i.planned ? "Last week: done" : "Last week", lines };
}

export interface GoalStep {
  /** share of the way from their first set to the target */
  pct: 25 | 50 | 75;
  label: string;
  /** shown as a set at the goal's reps, to the nearest 2.5kg */
  loadKg: number;
  reps: number;
  /** the first real set as strong as the step, if there's been one */
  passed: LiftPoint | null;
}

const STEP_LABEL = { 25: "A quarter of the way", 50: "Halfway", 75: "Three-quarters" } as const;
const e1 = (p: LiftPoint) => estimateOneRepMax(p.loadKg, p.reps);
const loadFor = (e1rm: number, reps: number) => (reps <= 1 ? e1rm : e1rm / (1 + reps / 30));

/**
 * Fixed steps on the way to a lift goal: a quarter, half and three-quarters of the way from their
 * first logged set to the target. They don't move as the route changes, so they can be ticked off.
 * A step is passed by a real set as strong (estimated max) as the step's set.
 */
export function goalSteps(points: LiftPoint[], targetKg: number, reps: number): GoalStep[] {
  const pts = points.filter((p) => p.loadKg > 0 && p.reps >= 1 && p.reps <= 12).sort((a, b) => a.date.localeCompare(b.date));
  if (!pts.length || targetKg <= 0) return [];
  const start = e1(pts[0]!), goal = estimateOneRepMax(targetKg, reps);
  if (goal <= start) return [];
  const out: GoalStep[] = [];
  for (const pct of [25, 50, 75] as const) {
    const loadKg = Math.round(loadFor(start + (goal - start) * (pct / 100), reps) / 2.5) * 2.5;
    const need = estimateOneRepMax(loadKg, reps);
    if (need <= start || loadKg >= targetKg || out.some((s) => s.loadKg >= loadKg)) continue;
    const passed = pts.slice(1).find((p) => e1(p) >= need) ?? null;
    out.push({ pct, label: STEP_LABEL[pct], loadKg, reps, passed });
  }
  return out;
}

/** The furthest step passed by `today`'s set that no earlier set had passed. */
export function newGoalStep(before: LiftPoint[], today: LiftPoint, targetKg: number, reps: number): GoalStep | null {
  if (today.reps > 12 || today.loadKg <= 0) return null;
  const earlier = before.filter((p) => p.loadKg > 0 && p.reps >= 1 && p.reps <= 12);
  const fresh = goalSteps([...earlier, today], targetKg, reps).filter((s) => {
    const need = estimateOneRepMax(s.loadKg, s.reps);
    return e1(today) >= need && !earlier.some((p) => e1(p) >= need);
  });
  return fresh.at(-1) ?? null;
}
