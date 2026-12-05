import { estimateOneRepMax } from "../training/records";
import type { LiftPoint } from "./progress";

/**
 * Goals, mapped out. A client says what they want; this works out a sensible route from their own
 * logged sets, and Rhys agrees it. It only ever says true things: rates come from their trend,
 * capped at 1% a week, and a date that's too soon is called a stretch, not promised.
 * Bodyweight goals are Rhys's, on the roadmap, never here.
 */

export type GoalKind = "lift" | "consistency" | "event" | "other";

export interface ClientGoal {
  id: string;
  clientId: string;
  kind: GoalKind;
  title: string;
  why?: string;
  exerciseId?: string;
  targetKg?: number;
  reps?: number;
  perWeek?: number;
  by?: string;
  /** "rhys" = set by Rhys; "proposed" = the client's, waiting for Rhys; "agreed" = Rhys said yes */
  status: "rhys" | "proposed" | "agreed";
  /** Rhys's reply when agreeing or tweaking it */
  rhysNote?: string;
  createdAt: string;
}

const DAY_MS = 86_400_000;
const weeksBetween = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / (7 * DAY_MS);
const addWeeks = (iso: string, w: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + Math.round(w * 7) * DAY_MS).toISOString().slice(0, 10);
const roundTo = (n: number, step: number) => Math.round(n / step) * step;

export const MAX_RATE = 0.01;
export const DEFAULT_RATE = 0.005;
export const MIN_RATE = 0.0025;

export interface LiftMap {
  startE1rm: number;
  nowE1rm: number;
  targetE1rm: number;
  /** share of the way from where they started to the target, 0–1 */
  journey: number;
  /** weekly rate used, as a fraction (0.006 = 0.6% a week) */
  rate: number;
  rateFrom: "trend" | "default";
  weeksNeeded: number;
  realisticBy: string;
  /** when the client's own date is sooner than realistic */
  stretch: boolean;
  hit: boolean;
  /** a checkpoint every 4 weeks, as a set at the target reps (nearest 2.5kg) */
  milestones: { date: string; loadKg: number; reps: number }[];
}

/** Rising trend in estimated max over the last 6 months, as a weekly fraction, or null if there isn't one. */
export function weeklyTrend(points: LiftPoint[], today: string): number | null {
  const recent = points.filter((p) => p.reps <= 12 && weeksBetween(p.date, today) <= 26 && p.date <= today);
  if (recent.length < 3) return null;
  const xs = recent.map((p) => weeksBetween(recent[0]!.date, p.date));
  const ys = recent.map((p) => estimateOneRepMax(p.loadKg, p.reps));
  const n = xs.length, mx = xs.reduce((a, b) => a + b) / n, my = ys.reduce((a, b) => a + b) / n;
  const sxx = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  if (sxx === 0) return null;
  const slope = xs.reduce((a, x, i) => a + (x - mx) * (ys[i]! - my), 0) / sxx;
  return slope > 0 ? slope / my : null;
}

export function mapLiftGoal(points: LiftPoint[], targetKg: number, reps: number, today: string, by?: string): LiftMap | null {
  const sorted = [...points].filter((p) => p.date <= today).sort((a, b) => a.date.localeCompare(b.date));
  if (!sorted.length) return null;
  const e = (p: LiftPoint) => estimateOneRepMax(p.loadKg, p.reps);
  const startE1rm = e(sorted[0]!);
  const best = sorted.filter((p) => weeksBetween(p.date, today) <= 6).sort((a, b) => e(b) - e(a))[0] ?? sorted.at(-1)!;
  const nowE1rm = e(best);
  const targetE1rm = estimateOneRepMax(targetKg, reps);
  const hit = best.loadKg >= targetKg && best.reps >= reps;
  const trend = weeklyTrend(sorted, today);
  const rate = trend ? Math.min(MAX_RATE, Math.max(MIN_RATE, trend)) : DEFAULT_RATE;
  const weeksNeeded = hit || nowE1rm >= targetE1rm ? 0 : Math.ceil(Math.log(targetE1rm / nowE1rm) / Math.log(1 + rate));
  const realisticBy = addWeeks(today, weeksNeeded);
  const span = targetE1rm - startE1rm;
  const journey = hit ? 1 : span <= 0 ? 1 : Math.max(0, Math.min(0.99, (nowE1rm - startE1rm) / span));
  const milestones: LiftMap["milestones"] = [];
  for (let w = 4; w < weeksNeeded; w += 4) {
    const loadKg = roundTo(estimateLoad(nowE1rm * (1 + rate) ** w, reps), 2.5);
    if (loadKg > (milestones.at(-1)?.loadKg ?? estimateLoad(nowE1rm, reps)) && loadKg < targetKg) milestones.push({ date: addWeeks(today, w), loadKg, reps });
  }
  if (!hit) milestones.push({ date: realisticBy, loadKg: targetKg, reps });
  return { startE1rm, nowE1rm, targetE1rm, journey, rate, rateFrom: trend ? "trend" : "default", weeksNeeded, realisticBy, stretch: !!by && !hit && by < realisticBy, hit, milestones };
}

/** The load that gives this estimated max at these reps (inverse of Epley, as used everywhere else). */
function estimateLoad(e1rm: number, reps: number): number {
  return reps <= 1 ? e1rm : e1rm / (1 + reps / 30);
}

/** Consistency goals never go above what Rhys has planned: extra sessions don't speed anything up. */
export function mapConsistencyGoal(perWeek: number, plannedPerWeek: number): { ok: boolean; text: string; perWeek: number } {
  if (perWeek > plannedPerWeek) return { ok: false, perWeek: plannedPerWeek, text: `Rhys has planned ${plannedPerWeek} a week. More than that doesn't speed things up, so the goal is ${plannedPerWeek}.` };
  return { ok: true, perWeek, text: `${perWeek} of your planned sessions a week. Rest days never count against it.` };
}

export interface PhaseSpan { title: string; startsOn: string; weeks: number }

/** An event goal: how long there is, and which of Rhys's phases sit between now and then. */
export function mapEventGoal(by: string, today: string, phases: PhaseSpan[]): { weeks: number; phases: { title: string; from: string; to: string }[]; tooSoon: boolean } {
  const weeks = Math.max(0, Math.floor(weeksBetween(today, by)));
  const crossing = phases
    .map((p) => ({ title: p.title, from: p.startsOn, to: addWeeks(p.startsOn, p.weeks) }))
    .filter((p) => p.to >= today && p.from <= by);
  return { weeks, phases: crossing, tooSoon: weeks < 4 };
}

/**
 * Everyday things that weigh about as much as the gain, so a number means something.
 * Only for strength gains on a lift (never volume, never bodyweight).
 */
const THINGS: [number, string][] = [
  [2, "a four-pint bottle of milk"],
  [5, "five bags of sugar"],
  [10, "a full cabin bag"],
  [20, "a checked-in suitcase"],
  [25, "a bag of cement"],
  [30, "a Labrador"],
];
export function liftAnalogy(kgUp: number): string | null {
  if (kgUp < 2) return null;
  const [kg, thing] = [...THINGS].reverse().find(([k]) => kgUp >= k)!;
  return `You've added ${kgUp >= kg * 1.15 ? "more than" : "about"} ${thing} to the bar since you started.`;
}

export function goalProblems(g: Pick<ClientGoal, "kind" | "title" | "targetKg" | "reps" | "perWeek" | "by" | "exerciseId">, today: string): string[] {
  const out: string[] = [];
  if (!g.title.trim()) out.push("Give it a name, in your own words.");
  if (g.title.length > 60) out.push("Keep the name short.");
  if (g.kind === "lift") {
    if (!g.exerciseId) out.push("Pick the lift.");
    if (!g.targetKg || g.targetKg <= 0 || g.targetKg > 500) out.push("Put in the weight you're aiming for.");
    if (!g.reps || g.reps < 1 || g.reps > 20) out.push("Reps between 1 and 20.");
  }
  if (g.kind === "consistency" && (!g.perWeek || g.perWeek < 1 || g.perWeek > 7)) out.push("Pick how many a week.");
  if (g.kind === "event" && !g.by) out.push("When is it?");
  if (g.by && g.by <= today) out.push("Pick a date in the future.");
  if (/(\d\s*(kg|lbs?|st)\b|\b(stone|weigh|weight|body ?fat|lose|lost|drop)\b)/i.test(g.title) && g.kind !== "lift") out.push("Weight goals are set with Rhys on your roadmap, so leave the number out here.");
  return out;
}
