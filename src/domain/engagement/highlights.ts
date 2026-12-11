import { estimateOneRepMax, fmtKg } from "../training/records";
import type { LoggedSet } from "../training/types";
import { newGoalStep } from "./motivation";
import { daysBetween, isSessionMilestone, strengthSinceStart, type Goal, type LiftHistory, type LiftPoint } from "./progress";

/**
 * What today showed. A short list of true, good things about the session that's just finished,
 * so even a rough day ends on something real.
 *
 * Rules (from the brief and Rhys):
 * - Every line comes from logged sets. Nothing is made up, and nothing is "great job" filler.
 * - Never for extra volume, extra sessions or bodyweight. Doing more than planned isn't a win.
 * - Projections only toward a target Rhys set, only from a rising trend over 6+ weeks, with the rate
 *   capped so it never promises more than steady progress. Worded as "at this rate", never a promise.
 * - Technique sets (rest-pause, clusters, drops) and warm-ups are ignored, as for records.
 * - There's always at least one line. The last resort is showing up, which is true by definition.
 */

export type HighlightKind =
  | "goal_hit" | "goal_step" | "milestone" | "beat_last" | "projection" | "since_start" | "held" | "near_best" | "all_sets" | "short_day" | "week" | "turned_up";

export interface Highlight { kind: HighlightKind; title: string; detail: string; exerciseId?: string }

export interface ExerciseToday {
  /** the exercise actually done (after any swap) */
  id: string;
  name: string;
  /** today's completed sets on it */
  sets: LoggedSet[];
  /** last session's working sets in order, if it's been done before */
  last: { loadKg: number; reps: number }[] | null;
  /** how many working sets were planned today (after any time fit) */
  plannedWorking: number;
  /** load means nothing for it (pull-ups, dips): compare reps only */
  repsOnly?: boolean;
}

export interface HighlightInput {
  today: string;
  exercises: ExerciseToday[];
  /** dated history of main lifts, before today */
  lifts: Record<string, LiftHistory>;
  /** targets Rhys set */
  goals: Goal[];
  /** current roadmap phase, to say "by week 14" */
  phase?: { title: string; startsOn: string; weeks: number } | null;
  /** client chose a shorter version today */
  shortOnTime?: { minutes: number } | null;
  /** planned training days this week and how many are done, today included */
  week?: { planned: number; done: number } | null;
  /** exercises that set a record today: they get the PR section, so no "beat last time" for them */
  prExerciseIds?: string[];
  /** which session this is, counting every finished one, for the fixed 10, 25, 50 … milestones */
  sessionNumber?: number;
  /** when they started with Rhys */
  startedOn?: string | null;
}

const SKIP = new Set(["warmup", "restpause", "cluster", "drop"]);
const working = (xs: LoggedSet[]) => xs.filter((s) => s.completedAt && !SKIP.has(s.type) && (s.reps ?? 0) > 0);
const e1 = (load: number, reps: number) => estimateOneRepMax(load, reps);
const setText = (load: number, reps: number, repsOnly?: boolean) => (repsOnly || load <= 0 ? `${reps} reps` : `${fmtKg(load)} × ${reps}`);
const MAX_RATE_PER_WEEK = 0.01; // never project faster than 1% on the estimated max a week
const MAX = 4;

export function sessionHighlights(input: HighlightInput): Highlight[] {
  const out: Highlight[] = [];
  const prs = new Set(input.prExerciseIds ?? []);
  const todayBest = new Map<string, LiftPoint>();

  for (const ex of input.exercises) {
    const w = working(ex.sets);
    const best = w.filter((s) => (s.reps ?? 0) <= 12).reduce<LoggedSet | null>((a, s) => (!a || e1(s.loadKg ?? 0, s.reps!) > e1(a.loadKg ?? 0, a.reps!) ? s : a), null);
    if (best && (best.loadKg ?? 0) > 0) todayBest.set(ex.id, { date: input.today, loadKg: best.loadKg!, reps: best.reps! });
  }

  // Rhys's targets hit today
  for (const g of input.goals) {
    const p = g.exerciseId ? todayBest.get(g.exerciseId) : undefined;
    if (!p || !g.targetKg) continue;
    const before = input.lifts[g.exerciseId!]?.points ?? [];
    const hitBefore = before.some((x) => x.loadKg >= g.targetKg! && x.reps >= (g.reps ?? 1));
    if (!hitBefore && p.loadKg >= g.targetKg && p.reps >= (g.reps ?? 1)) {
      out.push({ kind: "goal_hit", exerciseId: g.exerciseId, title: `You hit Rhys's target: ${g.label}`, detail: `${setText(p.loadKg, p.reps)} today. Rhys will set the next one.` });
    }
  }

  // a fixed step on the way to one of Rhys's targets, passed for the first time today
  for (const g of input.goals) {
    if (!g.exerciseId || !g.targetKg || out.some((h) => h.exerciseId === g.exerciseId)) continue;
    const p = todayBest.get(g.exerciseId);
    if (!p) continue;
    const step = newGoalStep(input.lifts[g.exerciseId]?.points ?? [], p, g.targetKg, g.reps ?? 1);
    if (step) out.push({ kind: "goal_step", exerciseId: g.exerciseId, title: `${step.label} to ${g.label}`, detail: `${setText(p.loadKg, p.reps)} today is as strong as ${setText(step.loadKg, step.reps)}.` });
  }

  // the 10th, 25th, 50th … session
  if (input.sessionNumber && isSessionMilestone(input.sessionNumber)) {
    const n = input.sessionNumber;
    out.push({ kind: "milestone", title: `Session ${n} with RDH`, detail: `That's ${n} sessions logged${input.startedOn ? ` since ${monthYear(input.startedOn)}` : ""}. Each one counted.` });
  }

  // beat or held last time, set by set
  const held: Highlight[] = [];
  for (const ex of input.exercises) {
    if (!ex.last?.length || prs.has(ex.id)) continue;
    const now = working(ex.sets);
    let better = 0, same = 0, compared = 0;
    let example: { now: LoggedSet; was: { loadKg: number; reps: number } } | null = null;
    now.forEach((s, i) => {
      const was = ex.last![i];
      if (!was) return;
      compared++;
      const load = ex.repsOnly ? 0 : s.loadKg ?? 0, wl = ex.repsOnly ? 0 : was.loadKg;
      const r = s.reps ?? 0;
      if ((load > wl && r >= was.reps) || (load >= wl && r > was.reps)) { better++; example ??= { now: s, was }; }
      else if (load === wl && r === was.reps) same++;
    });
    if (better > 0 && example) {
      const e = example as { now: LoggedSet; was: { loadKg: number; reps: number } };
      out.push({
        kind: "beat_last", exerciseId: ex.id,
        title: `${ex.name}: beat last time on ${better === compared ? `every set` : `${better} of ${compared} sets`}`,
        detail: `${setText(e.now.loadKg ?? 0, e.now.reps ?? 0, ex.repsOnly)}, last time ${setText(e.was.loadKg, e.was.reps, ex.repsOnly)}.`,
      });
    } else if (compared > 0 && same + better === compared) {
      held.push({ kind: "held", exerciseId: ex.id, title: `${ex.name}: matched last time`, detail: "Holding the numbers is how they stick. Next time, one more rep." });
    }
  }
  const beats = out.filter((h) => h.kind === "beat_last");
  if (beats.length > 2) out.splice(out.indexOf(beats[2]!), beats.length - 2);

  // on course for a target, from the trend
  for (const g of input.goals) {
    if (!g.exerciseId || !g.targetKg || out.some((h) => h.kind === "goal_hit" && h.exerciseId === g.exerciseId)) continue;
    const p = todayBest.get(g.exerciseId);
    const h = input.lifts[g.exerciseId];
    if (!p || !h) continue;
    const proj = projectToTarget([...h.points, p], g.targetKg, g.reps ?? 1, input.today);
    if (!proj) continue;
    const when = whenText(proj.date, input.today, input.phase);
    out.push({ kind: "projection", exerciseId: g.exerciseId, title: `On course for ${setText(g.targetKg, g.reps ?? 1)}`, detail: `At the rate you're going, ${when}. Keep turning up and it comes.` });
  }

  // since they started
  const changes = input.exercises
    .map((ex) => {
      const h = input.lifts[ex.id];
      const p = todayBest.get(ex.id);
      return h && p ? strengthSinceStart({ ...h, points: [...h.points, p] }, input.today) : null;
    })
    .filter((c): c is NonNullable<typeof c> => !!c && c.changePct >= 5)
    .sort((a, b) => b.changePct - a.changePct);
  if (changes[0]) {
    const c = changes[0];
    out.push({ kind: "since_start", exerciseId: c.exerciseId, title: `${c.name} is up ${c.changePct}% since you started`, detail: `${setText(c.then.loadKg, c.then.reps)} in ${monthYear(c.then.date)}. ${setText(c.now.loadKg, c.now.reps)} now.` });
  }

  out.push(...held.slice(0, 1));

  // a rough day: closest to their best
  if (!out.some((h) => h.kind === "beat_last" || h.kind === "held" || h.kind === "goal_hit")) {
    const near = input.exercises
      .map((ex) => {
        const p = todayBest.get(ex.id);
        const pts = input.lifts[ex.id]?.points.filter((x) => x.reps <= 12) ?? [];
        // a lift that set a record today (or beat its best) is a PR, never "close to your best"
        if (!p || !pts.length || prs.has(ex.id)) return null;
        const best = Math.max(...pts.map((x) => e1(x.loadKg, x.reps)));
        return { ex, p, pct: e1(p.loadKg, p.reps) / best };
      })
      .filter((x): x is NonNullable<typeof x> => !!x && x.pct >= 0.9 && x.pct < 1)
      .sort((a, b) => b.pct - a.pct)[0];
    if (near) {
      out.push({ kind: "near_best", exerciseId: near.ex.id, title: `${near.ex.name}: ${Math.round(near.pct * 100)}% of your best`, detail: `${setText(near.p.loadKg, near.p.reps)}. Not every day's a PR day, and you were still right up there.` });
    }
  }

  const plan = input.exercises.reduce((a, ex) => a + ex.plannedWorking, 0);
  const done = input.exercises.reduce((a, ex) => a + working(ex.sets).length, 0);
  if (plan > 0 && done >= plan) out.push({ kind: "all_sets", title: "Every planned set done", detail: `${plan} of ${plan}. That's the job.` });

  if (input.shortOnTime) {
    out.push({ kind: "short_day", title: `${input.shortOnTime.minutes} minutes and you still trained`, detail: "The main work stayed in. A short session beats a skipped one every time." });
  }

  if (input.week && input.week.planned > 0) {
    const w = input.week;
    out.push(w.done >= w.planned
      ? { kind: "week", title: "Week done", detail: `All ${w.planned} planned sessions in. Rest days count too, so enjoy them.` }
      : { kind: "week", title: `Session ${w.done} of ${w.planned} this week`, detail: w.planned - w.done === 1 ? "One to go." : `${w.planned - w.done} to go.` });
  }

  const picked = out.slice(0, MAX);
  if (picked.length < 2) picked.push({ kind: "turned_up", title: "You turned up", detail: "That's the bit that does the work, whatever the numbers said today." });
  return picked;
}

/**
 * When the trend reaches a target. Least squares on estimated max over the last 9 months, needs 3+
 * sets spanning 6+ weeks and a rising trend. The rate is capped at 1% a week. Null if it's more
 * than a year away, already hit, or the trend isn't rising.
 */
export function projectToTarget(points: LiftPoint[], targetKg: number, reps: number, today: string): { date: string; weeks: number } | null {
  const pts = points.filter((p) => p.reps > 0 && p.reps <= 12 && p.loadKg > 0 && daysBetween(p.date, today) <= 273 && daysBetween(p.date, today) >= 0);
  if (pts.length < 3) return null;
  const xs = pts.map((p) => daysBetween(pts[0]!.date, p.date));
  if (Math.max(...xs) - Math.min(...xs) < 42) return null;
  const ys = pts.map((p) => e1(p.loadKg, p.reps));
  const n = xs.length, mx = xs.reduce((a, b) => a + b) / n, my = ys.reduce((a, b) => a + b) / n;
  const sxx = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  const slopeDay = xs.reduce((a, x, i) => a + (x - mx) * (ys[i]! - my), 0) / sxx;
  if (!(slopeDay > 0)) return null;
  const now = Math.max(...ys.slice(-2));
  const goal = e1(targetKg, reps);
  if (now >= goal) return null;
  const perWeek = Math.min(slopeDay * 7, now * MAX_RATE_PER_WEEK);
  const weeks = Math.ceil((goal - now) / perWeek);
  if (weeks > 52) return null;
  return { date: addDays(today, weeks * 7), weeks };
}

function whenText(date: string, today: string, phase?: HighlightInput["phase"]) {
  if (phase) {
    const wk = Math.floor(daysBetween(phase.startsOn, date) / 7) + 1;
    if (wk >= 1 && wk <= phase.weeks) return `that's around week ${wk} of ${phase.title} (${dayMonth(date)})`;
  }
  const weeks = Math.round(daysBetween(today, date) / 7);
  return weeks <= 1 ? "that's about a week away" : `that's around ${dayMonth(date)}, about ${weeks} weeks away`;
}

const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const dayMonth = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const monthYear = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
