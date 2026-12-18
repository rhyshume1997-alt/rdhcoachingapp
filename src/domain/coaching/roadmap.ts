import { estimateOneRepMax } from "../training/records";
import { daysBetween, type LiftHistory } from "../engagement/progress";

/**
 * A client's roadmap: the phases Rhys has planned, and for the current one, the things that
 * decide whether it's working ("aims"), each marked on track, close or off track.
 *
 * Rules:
 * - Doing more than planned never counts as "ahead": sessions are capped at what was planned.
 * - Weight dropping faster than planned is flagged, never praised.
 * - Judged on the last two finished weeks, so one bad day doesn't turn anything red, and nothing
 *   is judged in the first two weeks of a phase.
 * - Rhys can hide the weight aim from a client (some people shouldn't be shown it).
 */

export type PhaseKind = "fat_loss" | "diet_break" | "maintenance" | "growth" | "prep" | "recovery";
export const PHASE_LABEL: Record<PhaseKind, string> = {
  fat_loss: "Fat loss", diet_break: "Diet break", maintenance: "Maintenance", growth: "Growth", prep: "Prep", recovery: "Recovery",
};

export type Aim =
  | { id: string; kind: "sessions" }
  | { id: string; kind: "nutrition"; daysPerWeek: number }
  | { id: string; kind: "steps"; perDay: number }
  | { id: string; kind: "weight"; minPctPerWeek: number; maxPctPerWeek: number }
  | { id: string; kind: "checkins" }
  | { id: string; kind: "lift"; exerciseId: string; name: string; targetKg: number; reps: number };
export type AimKind = Aim["kind"];

export interface Phase { id: string; title: string; kind: PhaseKind; startsOn: string; weeks: number; goal: string; aims: Aim[] }
export interface Roadmap { phases: Phase[]; showWeight: boolean }

/** Starting weight-rate ranges per phase kind (% of bodyweight per week). Rhys can change them. */
export const WEIGHT_RANGE: Record<PhaseKind, [number, number]> = {
  fat_loss: [-1, -0.5], diet_break: [-0.2, 0.3], maintenance: [-0.25, 0.25], growth: [0.1, 0.3], prep: [-1, -0.4], recovery: [-0.25, 0.25],
};

/** One finished week, as the app saw it. */
export interface WeekData {
  weekStart: string;
  sessionsPlanned: number;
  sessionsDone: number;
  /** days within Rhys's tolerance of the day's targets */
  nutritionDays: number;
  stepsAvg: number | null;
  weightAvg: number | null;
  /** null when no check-in was due that week */
  checkinIn: boolean | null;
}

export type AimStatus = "on" | "close" | "off" | "early";
export const STATUS_LABEL: Record<AimStatus, string> = { on: "On track", close: "Close", off: "Off track", early: "Too early to tell" };

export interface AimResult { aim: Aim; label: string; status: AimStatus; headline: string; detail: string }

export const endsOn = (p: Phase) => addDays(p.startsOn, p.weeks * 7);

export function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export interface Position { phase: Phase | null; index: number; week: number; state: "before" | "in" | "after" }

/** Where today falls on the roadmap. Week is 1-based. */
export function position(r: Roadmap, today: string): Position {
  const sorted = [...r.phases].sort((a, b) => a.startsOn.localeCompare(b.startsOn));
  const i = sorted.findIndex((p) => today >= p.startsOn && today < endsOn(p));
  if (i >= 0) return { phase: sorted[i]!, index: i, week: Math.floor(daysBetween(sorted[i]!.startsOn, today) / 7) + 1, state: "in" };
  if (!sorted.length || today < sorted[0]!.startsOn) return { phase: sorted[0] ?? null, index: 0, week: 0, state: "before" };
  return { phase: sorted.at(-1)!, index: sorted.length - 1, week: 0, state: "after" };
}

export function phaseState(p: Phase, today: string): "done" | "now" | "next" {
  if (today >= endsOn(p)) return "done";
  return today >= p.startsOn ? "now" : "next";
}

const fmt = (n: number) => n.toLocaleString("en-GB");
const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/**
 * How one aim is going. `weeks` are the phase's finished weeks, oldest first.
 */
export function assessAim(aim: Aim, weeks: WeekData[], ctx: { phase: Phase; today: string; lifts?: Record<string, LiftHistory> }): AimResult {
  const last2 = weeks.slice(-2);
  const early = weeks.length < 2;
  const res = (label: string, status: AimStatus, headline: string, detail: string): AimResult => ({ aim, label, status, headline, detail });

  switch (aim.kind) {
    case "sessions": {
      const label = "Sessions";
      if (early) return res(label, "early", "First couple of weeks", "Get them done and it'll show here.");
      const planned = last2.reduce((a, w) => a + w.sessionsPlanned, 0);
      const done = last2.reduce((a, w) => a + Math.min(w.sessionsDone, w.sessionsPlanned), 0); // extra never counts
      const ratio = planned ? done / planned : 1;
      const headline = `${done} of ${planned} planned sessions, last 2 weeks`;
      if (ratio >= 0.9) return res(label, "on", headline, "Keep the same training schedule this week.");
      if (ratio >= 0.75) return res(label, "close", headline, "Missed one. Don't make it up, just get the next one done.");
      return res(label, "off", headline, "A few missed lately. Message Rhys and the plan can fit round your week.");
    }
    case "nutrition": {
      const label = "Food";
      if (early) return res(label, "early", `Aim: ${aim.daysPerWeek} days a week on your numbers`, "Log it and it'll show here.");
      const a = avg(last2.map((w) => w.nutritionDays));
      const headline = `${fmtDays(a)} days a week on your numbers (aim ${aim.daysPerWeek})`;
      if (a >= aim.daysPerWeek) return res(label, "on", headline, "Spot on. Keep it boring.");
      if (a >= aim.daysPerWeek - 1) return res(label, "close", headline, "One more day a week gets you there.");
      return res(label, "off", headline, "Tell Rhys what's getting in the way. The plan can change.");
    }
    case "steps": {
      const label = "Steps";
      const xs = last2.map((w) => w.stepsAvg).filter((x): x is number => x != null);
      if (early || !xs.length) return res(label, "early", `Aim: ${fmt(aim.perDay)} a day`, "Tick Steps on Today and it shows here.");
      const a = Math.round(avg(xs));
      const headline = `${fmt(a)} a day (aim ${fmt(aim.perDay)})`;
      if (a >= aim.perDay * 0.95) return res(label, "on", headline, "Nailed on.");
      if (a >= aim.perDay * 0.8) return res(label, "close", headline, `About ${fmt(roundTo(aim.perDay - a, 100))} short a day. A 15 minute walk covers it.`);
      return res(label, "off", headline, "Well under. A walk after each meal is the easiest fix.");
    }
    case "weight": {
      const label = "Weight trend";
      const xs = weeks.slice(-3).map((w) => w.weightAvg).filter((x): x is number => x != null);
      const range = `${signed(aim.minPctPerWeek)} to ${signed(aim.maxPctPerWeek)}% a week`;
      if (weeks.length < 3 || xs.length < 3) return res(label, "early", `Aim: ${range}`, "Needs three weeks of weigh-ins to read properly.");
      const rate = ((xs.at(-1)! - xs[0]!) / xs[0]! / (xs.length - 1)) * 100;
      const kg = (xs.at(-1)! - xs[0]!) / (xs.length - 1);
      const headline = `${kg >= 0 ? "+" : "−"}${Math.abs(kg).toFixed(1)}kg a week (aim ${range})`;
      const slack = 0.15;
      if (rate >= aim.minPctPerWeek && rate <= aim.maxPctPerWeek) return res(label, "on", headline, "Moving at the speed Rhys planned.");
      if (rate < aim.minPctPerWeek) {
        // going down faster than planned is never a win
        const s: AimStatus = rate >= aim.minPctPerWeek - slack ? "close" : "off";
        return res(label, s, headline, aim.maxPctPerWeek > 0 ? "Not going up yet. Rhys will look at food with your check-in." : "Coming down faster than planned. Tell Rhys, food might need to go up.");
      }
      const s: AimStatus = rate <= aim.maxPctPerWeek + slack ? "close" : "off";
      return res(label, s, headline, aim.maxPctPerWeek > 0 ? "Going up a bit quicker than planned. Rhys will look at it with your check-in." : "Slower than planned. Rhys will look at it with your check-in.");
    }
    case "checkins": {
      const label = "Check-ins";
      const due = weeks.slice(-4).filter((w) => w.checkinIn !== null);
      if (!due.length) return res(label, "early", "None due yet", "It shows here once your first one's due.");
      const missed = due.filter((w) => !w.checkinIn).length;
      const headline = `${due.length - missed} of ${due.length} in, last ${due.length} weeks`;
      if (missed === 0) return res(label, "on", headline, "All in. That's how Rhys can actually help.");
      if (missed === 1) return res(label, "close", headline, "Missed one. Even a rough one is better than none.");
      return res(label, "off", headline, "A few missing. Send even a quick one so Rhys can see the week.");
    }
    case "lift": {
      const label = aim.name;
      const target = `${aim.targetKg}kg × ${aim.reps}`;
      const h = ctx.lifts?.[aim.exerciseId];
      const pts = (h?.points ?? []).filter((p) => p.reps <= 12);
      const e = (p: { loadKg: number; reps: number }) => estimateOneRepMax(p.loadKg, p.reps);
      const before = pts.filter((p) => p.date < addDays(ctx.phase.startsOn, 14));
      const recent = pts.filter((p) => daysBetween(p.date, ctx.today) <= 28);
      if (early || !before.length || !recent.length) return res(label, "early", `Aim: ${target} by week ${ctx.phase.weeks}`, "Needs a couple of weeks of sessions first.");
      const startP = before.reduce((a, b) => (e(b) > e(a) ? b : a));
      const nowP = recent.reduce((a, b) => (e(b) > e(a) ? b : a));
      const start = e(startP), now = e(nowP), goal = estimateOneRepMax(aim.targetKg, aim.reps);
      const headline = `${nowP.loadKg}kg × ${nowP.reps} now, aim ${target} by week ${ctx.phase.weeks}`;
      if (nowP.loadKg >= aim.targetKg && nowP.reps >= aim.reps) return res(label, "on", headline, "Done it. Rhys will set the next one.");
      const progress = goal > start ? (now - start) / (goal - start) : 1;
      const expected = Math.min(1, weeks.length / ctx.phase.weeks);
      if (progress >= expected - 0.1) return res(label, "on", headline, "On pace.");
      if (progress >= expected - 0.25) return res(label, "close", headline, "A bit behind the pace. Sleep and food first, then the weights.");
      return res(label, "off", headline, "Behind where Rhys hoped. Worth a chat at your check-in.");
    }
  }
}

export function assessPhase(p: Phase, weeks: WeekData[], ctx: { today: string; lifts?: Record<string, LiftHistory>; showWeight: boolean; forClient: boolean }): AimResult[] {
  return p.aims
    .filter((a) => !(ctx.forClient && a.kind === "weight" && !ctx.showWeight))
    .map((a) => assessAim(a, weeks, { phase: p, today: ctx.today, lifts: ctx.lifts }));
}

export type Overall = "on" | "mostly" | "look" | "early";
export const OVERALL_LABEL: Record<Overall, string> = { on: "On track", mostly: "Mostly on track", look: "Needs a look", early: "Too early to tell" };

export function overall(rs: AimResult[]): Overall {
  const judged = rs.filter((r) => r.status !== "early");
  if (!judged.length) return "early";
  if (judged.some((r) => r.status === "off")) return "look";
  if (judged.some((r) => r.status === "close")) return "mostly";
  return "on";
}

export function defaultAims(kind: PhaseKind): Aim[] {
  const [min, max] = WEIGHT_RANGE[kind];
  return [
    { id: "aim_sessions", kind: "sessions" },
    { id: "aim_food", kind: "nutrition", daysPerWeek: 5 },
    { id: "aim_steps", kind: "steps", perDay: 10000 },
    { id: "aim_weight", kind: "weight", minPctPerWeek: min, maxPctPerWeek: max },
    { id: "aim_checkins", kind: "checkins" },
  ];
}

export function roadmapProblems(r: Roadmap): string[] {
  const out: string[] = [];
  const sorted = [...r.phases].sort((a, b) => a.startsOn.localeCompare(b.startsOn));
  sorted.forEach((p, i) => {
    if (!p.title.trim()) out.push("Every phase needs a name.");
    if (!(p.weeks >= 1 && p.weeks <= 52)) out.push(`${p.title || "A phase"} needs to be 1 to 52 weeks.`);
    const next = sorted[i + 1];
    if (next && endsOn(p) > next.startsOn) out.push(`${p.title} runs into ${next.title}.`);
    for (const a of p.aims) if (a.kind === "weight" && a.minPctPerWeek > a.maxPctPerWeek) out.push(`${p.title}: the weight range is the wrong way round.`);
  });
  return [...new Set(out)];
}

const fmtDays = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : "0");
const roundTo = (n: number, step: number) => Math.round(n / step) * step;
