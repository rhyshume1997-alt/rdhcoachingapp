import { estimateOneRepMax } from "../training/records";

/**
 * "Since you started": progress a client can see building up.
 *
 * Rules (from the brief): progress means doing the plan and getting stronger. Nothing here counts
 * extra sessions, extra volume or a lower bodyweight as a win, rest days are never a gap, and there
 * are no random rewards. Milestones are fixed and known in advance.
 */

export interface LiftPoint { date: string; loadKg: number; reps: number }
export interface LiftHistory { exerciseId: string; name: string; points: LiftPoint[] }

export interface StrengthChange {
  exerciseId: string;
  name: string;
  fromKg: number;
  toKg: number;
  changeKg: number;
  changePct: number;
  since: string;
  /** the actual sets behind the numbers, so it reads "100 × 8 then, 140 × 8 now" */
  then: LiftPoint;
  now: LiftPoint;
}

/** Best estimated max in the first two weeks vs the best in the last four weeks. Sets over 12 reps are ignored. */
export function strengthSinceStart(h: LiftHistory, today: string): StrengthChange | null {
  const pts = h.points.filter((p) => p.reps > 0 && p.reps <= 12 && p.loadKg > 0).sort((a, b) => a.date.localeCompare(b.date));
  if (pts.length < 2) return null;
  const first = pts[0]!.date;
  const e = (p: LiftPoint) => estimateOneRepMax(p.loadKg, p.reps);
  const early = pts.filter((p) => daysBetween(first, p.date) <= 14);
  const recent = pts.filter((p) => daysBetween(p.date, today) <= 28);
  if (!recent.length) return null;
  const best = (xs: LiftPoint[]) => xs.reduce((a, b) => (e(b) > e(a) ? b : a));
  const then = best(early), now = best(recent);
  const from = e(then), to = e(now);
  return {
    exerciseId: h.exerciseId, name: h.name, since: first, then, now,
    fromKg: round1(from), toKg: round1(to), changeKg: round1(to - from), changePct: Math.round(((to - from) / from) * 100),
  };
}

export interface Milestone { label: string; target: number; current: number; unit: string }

const SESSIONS = [10, 25, 50, 100, 150, 200, 300, 400, 500];

/** The next sessions milestone. Sessions done, not sessions beyond the plan. */
export function nextSessionMilestone(done: number): Milestone {
  const target = SESSIONS.find((m) => m > done) ?? Math.ceil((done + 1) / 100) * 100;
  return { label: `${target} sessions with RDH`, target, current: done, unit: "sessions" };
}

/** Is this session number one of the fixed milestones (10, 25, 50 … then every 100)? */
export function isSessionMilestone(n: number): boolean {
  return SESSIONS.includes(n) || (n > SESSIONS.at(-1)! && n % 100 === 0);
}

/** A target Rhys sets for a client, e.g. "Hack squat 150kg for 6". */
export interface Goal { id: string; label: string; exerciseId?: string; targetKg?: number; reps?: number; note?: string }

/** How close a lift goal is, from the best recent set (as an estimated max, so reps count too). */
export function goalProgress(g: Goal, h: LiftHistory | undefined): { pct: number; best?: LiftPoint; toGoKg?: number; hit: boolean } {
  if (!g.targetKg || !h || !h.points.length) return { pct: 0, hit: false };
  const target = estimateOneRepMax(g.targetKg, g.reps ?? 1);
  const best = [...h.points].filter((p) => p.reps <= 12).sort((a, b) => estimateOneRepMax(b.loadKg, b.reps) - estimateOneRepMax(a.loadKg, a.reps))[0];
  if (!best) return { pct: 0, hit: false };
  const now = estimateOneRepMax(best.loadKg, best.reps);
  const hit = best.loadKg >= g.targetKg && best.reps >= (g.reps ?? 1);
  return { pct: hit ? 1 : Math.min(0.99, now / target), best, toGoKg: hit ? 0 : Math.max(0, round1(g.targetKg - best.loadKg)), hit };
}

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
}

export function weeksBetween(a: string, b: string): number {
  return Math.floor(daysBetween(a, b) / 7);
}

const round1 = (n: number) => Math.round(n * 10) / 10;
