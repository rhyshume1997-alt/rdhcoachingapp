import type { ExerciseRef } from "../training/types";
import { addDays, mondayOf, type DatedSet, type RecordEvent } from "./motivation";
import type { Goal } from "./progress";

/**
 * Points, levels and badges. The game side of doing the plan, worked out fresh from the client's
 * own logs every time. Nothing is stored, so a total can't drift from what actually happened.
 *
 * Rules (from the brief and Rhys):
 * - Fixed amounts, shown in advance (POINT_RULES). No random rewards, no chests, no spins.
 * - Sessions earn points only up to the planned number each week. Training extra earns nothing.
 * - Nothing resets. A quiet week or a rest day never takes points, a level or a badge away.
 * - Nothing for volume, extra sessions or bodyweight. No comparing clients.
 * - Badges are a fixed list known in advance, each from real logs, each saying how to get it.
 */

export const POINTS = { session: 10, checkin: 20, habit: 2 } as const;

/** What earns points, in the client's words. Shown on Progress so nobody has to guess. */
export const POINT_RULES: { what: string; points: number; note?: string }[] = [
  { what: "A planned session done", points: POINTS.session, note: "Up to your planned sessions each week. Extra ones don't add any." },
  { what: "A check-in sent", points: POINTS.checkin },
  { what: "A daily habit ticked", points: POINTS.habit },
];

export interface HabitDay {
  date: string;
  /** habits due that day on the published plan */
  due: number;
  /** distinct habits ticked that day */
  done: number;
}

/** Everything points and badges are worked out from. All from the client's own rows. */
export interface GameFacts {
  today: string;
  startedOn: string | null;
  planned: number;
  /** distinct London dates with a finished session */
  trainedDays: string[];
  /** London dates check-ins were sent, one per check-in */
  checkins: string[];
  habits: HabitDay[];
  records: RecordEvent[];
  /** completed working sets */
  sets: DatedSet[];
  refs: Record<string, ExerciseRef>;
  /** lift goals Rhys set or agreed */
  goals: Goal[];
}

export type PointKind = "session" | "checkin" | "habit";
export interface PointEvent { date: string; kind: PointKind; points: number }

/** The days that count as planned sessions: per Monday-to-Sunday week, the first `planned` days trained. */
export function countedSessionDays(trainedDays: Iterable<string>, planned: number, startedOn: string | null, today: string): string[] {
  if (planned <= 0) return [];
  const days = [...new Set(trainedDays)].filter((d) => d <= today && (!startedOn || d >= startedOn)).sort();
  const perWeek = new Map<string, number>();
  const out: string[] = [];
  for (const d of days) {
    const w = mondayOf(d);
    const n = perWeek.get(w) ?? 0;
    if (n >= planned) continue; // extra sessions never count
    perWeek.set(w, n + 1);
    out.push(d);
  }
  return out;
}

/** Every point earned, oldest first. */
export function pointEvents(f: GameFacts): PointEvent[] {
  const out: PointEvent[] = [];
  for (const d of countedSessionDays(f.trainedDays, f.planned, f.startedOn, f.today)) out.push({ date: d, kind: "session", points: POINTS.session });
  for (const d of f.checkins) if (d <= f.today) out.push({ date: d, kind: "checkin", points: POINTS.checkin });
  for (const h of f.habits) if (h.date <= f.today && h.done > 0) out.push({ date: h.date, kind: "habit", points: POINTS.habit * h.done });
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export const totalPoints = (events: PointEvent[]) => events.reduce((a, e) => a + e.points, 0);

/* ---------------- levels ---------------- */

/** Plain names. Past the last one, the name stays the same and only the number goes up. */
export const LEVEL_NAMES = [
  "Starting out", "Turning up", "Finding your feet", "Getting going", "Building", "Steady",
  "Consistent", "Reliable", "Dialled in", "Locked in", "Seasoned", "Solid", "Old hand", "In it for good",
] as const;

/** Points needed to reach a level. Level 1 is 0; each level needs 50 more than the one before. */
export const levelStart = (n: number) => 25 * n * (n - 1);
export const levelName = (n: number) => LEVEL_NAMES[Math.min(n, LEVEL_NAMES.length) - 1]!;

export interface Level {
  level: number;
  name: string;
  /** total points */
  points: number;
  /** points where this level started and the next one starts */
  from: number;
  to: number;
  /** 0 to 1 through this level */
  progress: number;
}

export function levelOf(points: number): Level {
  const p = Math.max(0, Math.floor(points));
  let n = 1;
  while (levelStart(n + 1) <= p) n++;
  const from = levelStart(n), to = levelStart(n + 1);
  return { level: n, name: levelName(n), points: p, from, to, progress: (p - from) / (to - from) };
}

/* ---------------- badges ---------------- */

export type BadgeGroup = "Training" | "Records" | "Check-ins" | "Habits" | "Time";

export interface BadgeDef {
  id: string;
  title: string;
  how: string;
  group: BadgeGroup;
  /** for counted badges: how many it takes */
  need?: number;
  /** the short mark on the badge itself */
  mark: string;
}

/** The whole cabinet, known in advance. Order is the order they're shown. */
export const BADGES: BadgeDef[] = [
  { id: "session-1", title: "First session", how: "Log your first session.", group: "Training", mark: "1", need: 1 },
  { id: "session-10", title: "10 sessions", how: "Get 10 planned sessions done.", group: "Training", mark: "10", need: 10 },
  { id: "session-50", title: "50 sessions", how: "Get 50 planned sessions done.", group: "Training", mark: "50", need: 50 },
  { id: "session-100", title: "100 sessions", how: "Get 100 planned sessions done.", group: "Training", mark: "100", need: 100 },
  { id: "plan-1", title: "Week on plan", how: "Get all your planned sessions done in one week.", group: "Training", mark: "1W", need: 1 },
  { id: "plan-4", title: "4 weeks on plan", how: "Have 4 weeks with every planned session done. They don't need to be in a row.", group: "Training", mark: "4W", need: 4 },
  { id: "plan-12", title: "12 weeks on plan", how: "Have 12 weeks with every planned session done.", group: "Training", mark: "12W", need: 12 },
  { id: "pr-1", title: "First PR", how: "Beat one of your own bests.", group: "Records", mark: "PR", need: 1 },
  { id: "pr-10", title: "10 PRs", how: "Set 10 personal records.", group: "Records", mark: "10", need: 10 },
  { id: "pr-25", title: "25 PRs", how: "Set 25 personal records.", group: "Records", mark: "25", need: 25 },
  { id: "lift-100", title: "First 100kg lift", how: "Lift 100kg on any loaded exercise, for any reps.", group: "Records", mark: "100" },
  { id: "goal-1", title: "Goal reached", how: "Hit a lift goal you and Rhys agreed.", group: "Records", mark: "Goal" },
  { id: "checkin-1", title: "First check-in", how: "Send Rhys your first check-in.", group: "Check-ins", mark: "1", need: 1 },
  { id: "checkin-10", title: "10 check-ins", how: "Send 10 check-ins.", group: "Check-ins", mark: "10", need: 10 },
  { id: "checkin-25", title: "25 check-ins", how: "Send 25 check-ins.", group: "Check-ins", mark: "25", need: 25 },
  { id: "checkin-50", title: "50 check-ins", how: "Send 50 check-ins.", group: "Check-ins", mark: "50", need: 50 },
  { id: "habits-day", title: "Every habit, one day", how: "Tick every habit on one day.", group: "Habits", mark: "Day" },
  ...[3, 7, 14, 30, 60, 100].map((need): BadgeDef => ({
    id: "days-" + need, title: need + " habit days", mark: need + "D", group: "Habits", need,
    how: "Complete at least one planned habit on " + need + " different days. They can be any days.",
  })),
  { id: "habits-week", title: "Full habit week", how: "Tick every habit, every day, Monday to Sunday.", group: "Habits", mark: "Week" },
  { id: "months-3", title: "3 months with Rhys", how: "Three months since you started.", group: "Time", mark: "3M" },
  { id: "months-6", title: "6 months with Rhys", how: "Six months since you started.", group: "Time", mark: "6M" },
  { id: "months-12", title: "A year with Rhys", how: "A year since you started.", group: "Time", mark: "1Y" },
];

export interface Badge extends BadgeDef {
  /** the day it was earned, or null while it's locked */
  earnedOn: string | null;
  /** how far along a counted badge is, while it's locked */
  have?: number;
}

/** The n-th date (1-based) from a list of dated events, or null if there aren't that many. */
const nth = (dates: string[], n: number) => [...dates].sort()[n - 1] ?? null;

function addMonths(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(d, last));
  return t.toISOString().slice(0, 10);
}

/** The day each week went on plan: the day its last planned session was done. */
export function onPlanDays(f: Pick<GameFacts, "trainedDays" | "planned" | "startedOn" | "today">): string[] {
  const counted = countedSessionDays(f.trainedDays, f.planned, f.startedOn, f.today);
  const perWeek = new Map<string, string[]>();
  for (const d of counted) perWeek.set(mondayOf(d), [...(perWeek.get(mondayOf(d)) ?? []), d]);
  return [...perWeek.values()].filter((ds) => ds.length >= f.planned).map((ds) => ds[f.planned - 1]!);
}

const fullDay = (h: HabitDay) => h.due > 0 && h.done >= h.due;

/** Sundays of Monday-to-Sunday weeks where every habit due was ticked every day. */
export function fullHabitWeeks(habits: HabitDay[], today: string): string[] {
  const byDate = new Map(habits.map((h) => [h.date, h]));
  const mondays = [...new Set(habits.filter((h) => h.due > 0).map((h) => mondayOf(h.date)))].sort();
  const out: string[] = [];
  for (const mon of mondays) {
    const days = Array.from({ length: 7 }, (_, i) => addDays(mon, i));
    if (days[6]! > today) continue;
    const any = days.some((d) => (byDate.get(d)?.due ?? 0) > 0);
    if (any && days.every((d) => { const h = byDate.get(d); return !h || h.due === 0 || h.done >= h.due; })) out.push(days[6]!);
  }
  return out;
}

/** The first day a set reached each agreed lift goal (load and reps both). */
export function goalHitDays(goals: Goal[], sets: DatedSet[]): string[] {
  const out: string[] = [];
  for (const g of goals) {
    if (!g.exerciseId || !g.targetKg) continue;
    const hit = sets.filter((s) => s.completedAt && s.exerciseId === g.exerciseId && s.type !== "warmup" && (s.loadKg ?? 0) >= g.targetKg! && (s.reps ?? 0) >= (g.reps ?? 1)).map((s) => s.date).sort()[0];
    if (hit) out.push(hit);
  }
  return out.sort();
}

const TECHNIQUE = new Set(["warmup", "restpause", "cluster", "drop"]);
// the number on these isn't weight lifted (bodyweight moves, or how much a machine helps)
const NOT_LOADED = new Set(["bodyweight", "assisted"]);

export function badges(f: GameFacts): Badge[] {
  const sessions = countedSessionDays(f.trainedDays, f.planned, f.startedOn, f.today);
  const plan = onPlanDays(f);
  const prs = f.records.map((r) => r.date).filter((d) => d <= f.today);
  const checkins = f.checkins.filter((d) => d <= f.today);
  const activeDays = [...new Set(f.habits.filter(h => h.date <= f.today && h.due > 0 && h.done > 0).map(h => h.date))];
  const habitDays = f.habits.filter((h) => h.date <= f.today && fullDay(h)).map((h) => h.date);
  const habitWeeks = fullHabitWeeks(f.habits, f.today);
  const heavy = f.sets.filter((s) => s.completedAt && !TECHNIQUE.has(s.type) && (s.loadKg ?? 0) >= 100 && (s.reps ?? 0) >= 1 && !NOT_LOADED.has(f.refs[s.exerciseId]?.loading ?? "bodyweight")).map((s) => s.date).sort()[0] ?? null;
  const goals = goalHitDays(f.goals, f.sets);
  const start = f.startedOn ?? [...f.trainedDays].sort()[0] ?? null;
  const month = (n: number) => { if (!start) return null; const d = addMonths(start, n); return d <= f.today ? d : null; };

  const counted = (b: BadgeDef, dates: string[]): Badge => ({ ...b, earnedOn: nth(dates, b.need!), have: Math.min(dates.length, b.need!) });
  return BADGES.map((b): Badge => {
    switch (b.id.split("-")[0]) {
      case "session": return counted(b, sessions);
      case "plan": return counted(b, plan);
      case "pr": return counted(b, prs);
      case "checkin": return counted(b, checkins);
      case "lift": return { ...b, earnedOn: heavy };
      case "goal": return { ...b, earnedOn: goals[0] ?? null };
      case "days": return counted(b, activeDays);
      case "habits": return { ...b, earnedOn: (b.id === "habits-day" ? habitDays.sort()[0] : habitWeeks[0]) ?? null };
      case "months": return { ...b, earnedOn: month(Number(b.id.split("-")[1])) };
      default: return { ...b, earnedOn: null };
    }
  });
}

/** Only surface goals already under way. No prompts to chase weight or extra sets. */
export function milestones(badges: Badge[]) {
  const tracks = ["days", "session", "plan", "checkin"];
  return tracks.flatMap(track => {
    const b = badges.find(b => b.id.startsWith(track + "-") && !b.earnedOn && b.need && b.have);
    return b && b.need && b.have ? [{ ...b, track, need: b.need, have: b.have }] : [];
  }).sort((a,b) => b.have / b.need - a.have / a.need);
}

/* ---------------- the finish screen ---------------- */

export interface SessionGame {
  /** points this session earned: 0 once the week's planned sessions are done */
  earned: number;
  before: Level;
  after: Level;
  levelUp: boolean;
  /** badges this session unlocked */
  unlocked: Badge[];
  /** true when it earned nothing because the planned sessions were already done this week */
  beyondPlan: boolean;
}

/**
 * What this session did to points, level and badges. `before` is everything up to but not including
 * this session; the session adds its day, its sets and its records.
 */
export function sessionGame(before: GameFacts, session: { sets: DatedSet[]; records: RecordEvent[] }): SessionGame {
  const after: GameFacts = {
    ...before,
    trainedDays: [...before.trainedDays, before.today],
    sets: [...before.sets, ...session.sets],
    records: [...before.records, ...session.records],
  };
  const p0 = totalPoints(pointEvents(before)), p1 = totalPoints(pointEvents(after));
  const had = new Set(badges(before).filter((b) => b.earnedOn).map((b) => b.id));
  const l0 = levelOf(p0), l1 = levelOf(p1);
  const alreadyToday = before.trainedDays.includes(before.today);
  return {
    earned: p1 - p0,
    before: l0,
    after: l1,
    levelUp: l1.level > l0.level,
    unlocked: badges(after).filter((b) => b.earnedOn && !had.has(b.id)),
    beyondPlan: p1 === p0 && !alreadyToday && before.planned > 0,
  };
}

/** What ticking (or unticking) one habit does to the level, worked out in the tap. */
export function habitTick(points: number, on: boolean): { points: number; before: Level; after: Level; levelUp: boolean } {
  const next = Math.max(0, points + (on ? POINTS.habit : -POINTS.habit));
  const before = levelOf(points), after = levelOf(next);
  return { points: next, before, after, levelUp: after.level > before.level };
}
