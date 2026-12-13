import { addDays, endsOn, PHASE_LABEL, type Aim, type Phase, type PhaseKind, type Roadmap } from "./roadmap";
import { parseCsv } from "../training/exercise-csv";
import { readDate, readKg } from "./client-import";
import { mapLiftGoal, type ClientGoal } from "../engagement/goals";
import type { LiftHistory } from "../engagement/progress";

/**
 * What sits under a roadmap's phases, the way Rhys plans it in his sheets: a few goals for each
 * week, a target weight for the week, and goals for the month, the quarter and the year.
 *
 * Rules:
 * - Target weights are only ever shown when Rhys shows the client the weight aim (Postgres keeps
 *   them in their own table and drops them for the client otherwise).
 * - Everything here is Rhys's words. Nothing is worked out or judged from it; the on-track status
 *   still comes from logs only (roadmap.ts).
 */

export const MAX_POINTS = 8;
export const MAX_POINT = 200;
export type SpanKind = "month" | "quarter" | "year";
export const SPAN_LABEL: Record<SpanKind, string> = { month: "This month", quarter: "This quarter", year: "The year" };

export interface RoadmapWeek { weekStart: string; targetKg: number | null; points: string[] }
export interface RoadmapSpan { id: string; kind: SpanKind; startsOn: string; weeks: number; title: string; points: string[] }
export interface RoadmapPlan { weeks: RoadmapWeek[]; spans: RoadmapSpan[] }
export const EMPTY_PLAN: RoadmapPlan = { weeks: [], spans: [] };

/** "• Weigh in daily • Hit your steps" or one per line → ["Weigh in daily", "Hit your steps"]. */
export function splitPoints(text: string): string[] {
  return text.split(/•|\r?\n/).map((s) => s.trim().replace(/^[-*]\s+/, "").trim()).filter(Boolean)
    .slice(0, MAX_POINTS).map((s) => s.slice(0, MAX_POINT));
}

/** Every week of the roadmap, Monday-or-whatever-day it starts on, in order. */
export function roadmapWeekStarts(r: Roadmap): { weekStart: string; phase: Phase; weekNo: number }[] {
  const out: { weekStart: string; phase: Phase; weekNo: number }[] = [];
  for (const p of [...r.phases].sort((a, b) => a.startsOn.localeCompare(b.startsOn))) {
    for (let w = 0; w < p.weeks; w++) out.push({ weekStart: addDays(p.startsOn, w * 7), phase: p, weekNo: w + 1 });
  }
  return out;
}

export function spanEnds(s: Pick<RoadmapSpan, "startsOn" | "weeks">): string { return addDays(s.startsOn, s.weeks * 7); }

/** What applies today: this week's goals and target, and the month, quarter and year it sits in. */
export function planNow(plan: RoadmapPlan, today: string): { week: RoadmapWeek | null; spans: RoadmapSpan[] } {
  const week = plan.weeks.find((w) => today >= w.weekStart && today < addDays(w.weekStart, 7)) ?? null;
  const order: SpanKind[] = ["month", "quarter", "year"];
  const spans = order.flatMap((k) => plan.spans.filter((s) => s.kind === k && today >= s.startsOn && today < spanEnds(s)).slice(0, 1));
  return { week, spans };
}

export function planProblems(plan: RoadmapPlan): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const w of plan.weeks) {
    if (seen.has(w.weekStart)) out.push("A week is in twice.");
    seen.add(w.weekStart);
    if (w.targetKg != null && !(w.targetKg >= 25 && w.targetKg <= 350)) out.push("Target weights need to be 25 to 350kg.");
    if (w.points.length > MAX_POINTS) out.push(`Up to ${MAX_POINTS} goals a week.`);
  }
  for (const s of plan.spans) {
    if (!(s.weeks >= 1 && s.weeks <= 60)) out.push("Month, quarter and year goals need 1 to 60 weeks.");
    if (s.points.length > MAX_POINTS) out.push(`Up to ${MAX_POINTS} goals in each block.`);
  }
  return [...new Set(out)];
}

/* ------------------------------ Rhys's roadmap sheet ------------------------------ */

export interface SheetImport { roadmap: Roadmap; plan: RoadmapPlan; problems: string[]; rows: number }

const COLS = {
  month: /^month$/i, week: /^week\s*beginning$/i, phase: /^phase$/i, goal: /^phase\s*goal$/i, rate: /^ro[gl]\s*\/\s*ro[gl]$|^rate/i,
  target: /^target\s*(body)?\s*weight$/i, weekly: /^weekly\s*goals?$/i, monthly: /^monthly\s*goals?$/i, quarterly: /^quarterly\s*goals?$/i, yearly: /^yearly\s*goals?$/i,
} as const;

const sentence = (s: string) => { const t = s.trim().toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); };
const round05 = (n: number) => Math.round(n * 20) / 20;

/** The sheet's phase name and goal column → the app's kind of phase. */
export function phaseKindOf(name: string, goal: string): PhaseKind {
  const n = name.toLowerCase(), g = goal.toLowerCase();
  if (/prep|peak/.test(n)) return "prep";
  if (/break/.test(n)) return "diet_break";
  if (/recover|health/.test(n)) return "recovery";
  if (/deficit|loss|cut/.test(g) || /fat loss|cut/.test(n)) return "fat_loss";
  if (/surplus|gain|build/.test(g) || /growth|build|bulk|muscle/.test(n)) return "growth";
  return "maintenance";
}

const GOAL_WORDS: Record<PhaseKind, string> = {
  fat_loss: "In a deficit, steady and planned", diet_break: "A planned break at maintenance", maintenance: "At maintenance",
  growth: "In a small surplus", prep: "The last push, planned week by week", recovery: "Recovery first",
};

/**
 * Reads one of Rhys's roadmap sheets (downloaded as CSV): a row per week with the phase, the rate of
 * loss or gain in kg a week, the target weight and goals for the week, month, quarter and year.
 * Merged cells only fill their first row, so a month, quarter or year runs until the next filled cell.
 */
export function readRoadmapSheet(csv: string): SheetImport {
  const grid = parseCsv(csv);
  const problems: string[] = [];
  const hi = grid.findIndex((r) => r.some((c) => COLS.week.test(c.trim())));
  if (hi < 0) return { roadmap: { phases: [], showWeight: true }, plan: EMPTY_PLAN, problems: ["Couldn't find a \"Week Beginning\" column."], rows: 0 };
  const head = grid[hi]!.map((c) => c.trim());
  const col = (re: RegExp) => head.findIndex((h) => re.test(h));
  const ix = Object.fromEntries(Object.entries(COLS).map(([k, re]) => [k, col(re)])) as Record<keyof typeof COLS, number>;
  const cell = (r: string[], k: keyof typeof COLS) => (ix[k] >= 0 ? (r[ix[k]] ?? "").trim() : "");

  type Row = { weekStart: string; phase: string; goal: string; rate: number | null; target: number | null; r: string[] };
  const rows: Row[] = [];
  for (const r of grid.slice(hi + 1)) {
    const raw = cell(r, "week");
    if (!raw) continue;
    const weekStart = readDate(raw);
    if (!weekStart) { problems.push(`"${raw.slice(0, 20)}" isn't a date the app can read.`); continue; }
    const rate = cell(r, "rate") ? Number(cell(r, "rate").replace(",", ".")) : null;
    rows.push({ weekStart, phase: cell(r, "phase"), goal: cell(r, "goal"), rate: rate != null && Number.isFinite(rate) ? Math.abs(rate) : null, target: readKg(cell(r, "target")), r });
  }
  if (!rows.length) return { roadmap: { phases: [], showWeight: true }, plan: EMPTY_PLAN, problems: [...problems, "No weeks in it."], rows: 0 };
  rows.forEach((w, i) => { if (i && w.weekStart !== addDays(rows[i - 1]!.weekStart, 7)) problems.push(`The week of ${w.weekStart} isn't 7 days after the one before.`); });
  if (rows.length > 156) problems.push("That's more than three years of weeks.");

  // phases: runs of weeks with the same phase, goal and rate
  const phases: Phase[] = [];
  let run: Row[] = [];
  const close = () => {
    if (!run.length) return;
    const first = run[0]!, last = run.at(-1)!;
    const kind = phaseKindOf(first.phase, first.goal);
    const ref = first.target ?? last.target;
    const dir = kind === "fat_loss" || kind === "prep" ? -1 : kind === "growth" ? 1 : Math.sign((last.target ?? 0) - (first.target ?? 0));
    const pct = first.rate && ref ? (first.rate / ref) * 100 : 0;
    const weight: Aim = !pct || !dir
      ? { id: "x", kind: "weight", minPctPerWeek: -0.25, maxPctPerWeek: 0.25 }
      : dir < 0
        ? { id: "x", kind: "weight", minPctPerWeek: Math.max(-2, round05(-(pct + 0.25))), maxPctPerWeek: Math.min(0, round05(-(pct - 0.25))) }
        : { id: "x", kind: "weight", minPctPerWeek: Math.max(0, round05(pct - 0.25)), maxPctPerWeek: Math.min(2, round05(pct + 0.25)) };
    phases.push({
      id: "x", title: (first.phase ? sentence(first.phase) : PHASE_LABEL[kind]).slice(0, 60), kind, startsOn: first.weekStart, weeks: run.length,
      goal: GOAL_WORDS[kind], aims: [{ id: "x", kind: "sessions" }, weight, { id: "x", kind: "checkins" }],
    });
    run = [];
  };
  for (const w of rows) {
    const prev = run.at(-1);
    if (prev && (prev.phase !== w.phase || prev.goal !== w.goal || prev.rate !== w.rate)) close();
    run.push(w);
  }
  close();
  for (const p of phases) if (p.weeks > 52) problems.push(`${p.title} is longer than 52 weeks. Split it in the sheet first.`);

  const weeks: RoadmapWeek[] = rows.map((w) => ({ weekStart: w.weekStart, targetKg: w.target, points: splitPoints(cell(w.r, "weekly")) }));

  const spans: RoadmapSpan[] = [];
  const spanOf = (kind: SpanKind, k: "monthly" | "quarterly" | "yearly") => {
    let n = 0;
    rows.forEach((w, i) => {
      const text = cell(w.r, k);
      if (!text) return;
      let end = rows.length;
      for (let j = i + 1; j < rows.length; j++) if (cell(rows[j]!.r, k)) { end = j; break; }
      n++;
      const title = kind === "month" ? (cell(w.r, "month") || `Month ${n}`) : kind === "quarter" ? `Quarter ${n}` : "The year";
      spans.push({ id: "x", kind, startsOn: w.weekStart, weeks: Math.min(60, end - i), title: title.slice(0, 60), points: splitPoints(text) });
    });
  };
  spanOf("month", "monthly"); spanOf("quarter", "quarterly"); spanOf("year", "yearly");
  return { roadmap: { phases, showWeight: true }, plan: { weeks, spans }, problems: [...new Set(problems)], rows: rows.length };
}

/* ------------------------------ goals, on the roadmap ------------------------------ */

export interface GoalOnRoadmap { id: string; title: string; line: string; phase: string | null; waiting: boolean }

const fmtDay = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const phaseAt = (r: Roadmap | null, day: string) => r?.phases.find((p) => day >= p.startsOn && day < endsOn(p))?.title ?? null;

/**
 * The client's goals next to the roadmap: which phase each one lands in. Lift dates come from their
 * own logged sets ("at this rate", capped like everywhere else); nothing's promised.
 */
export function goalsOnRoadmap(goals: ClientGoal[], lifts: Record<string, LiftHistory>, r: Roadmap | null, today: string): GoalOnRoadmap[] {
  return goals.map((g) => {
    const waiting = g.status === "proposed";
    if (g.kind === "lift" && g.exerciseId && g.targetKg && g.reps) {
      const m = mapLiftGoal(lifts[g.exerciseId]?.points ?? [], g.targetKg, g.reps, today, g.by);
      if (!m) return { id: g.id, title: g.title, line: `${g.targetKg}kg × ${g.reps}. Log it a few times and it maps out here.`, phase: null, waiting };
      if (m.hit) return { id: g.id, title: g.title, line: `Done: ${g.targetKg}kg × ${g.reps}.`, phase: null, waiting };
      const ph = phaseAt(r, m.realisticBy);
      return { id: g.id, title: g.title, line: `At this rate, around ${fmtDay(m.realisticBy)}${ph ? `, in ${ph}` : ""}.`, phase: ph, waiting };
    }
    if (g.kind === "consistency" && g.perWeek) return { id: g.id, title: g.title, line: `${g.perWeek} planned sessions a week, every phase.`, phase: null, waiting };
    if (g.by) {
      const ph = phaseAt(r, g.by);
      return { id: g.id, title: g.title, line: `By ${fmtDay(g.by)}${ph ? `, in ${ph}` : ""}.`, phase: ph, waiting };
    }
    return { id: g.id, title: g.title, line: g.why ?? "", phase: null, waiting };
  });
}
