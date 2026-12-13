import "server-only";
import {
  assessPhase, overall, PHASE_LABEL, position, roadmapProblems,
  type Aim, type AimResult, type Overall, type Phase, type PhaseKind, type Roadmap,
} from "@/domain/coaching/roadmap";
import { phaseWeeks, type RoadmapFacts } from "@/domain/coaching/roadmap-weeks";
import { roadmapMap, type RoadmapMap } from "@/domain/coaching/roadmap-map";
import { EMPTY_PLAN, MAX_POINT, MAX_POINTS, planProblems, readRoadmapSheet, type RoadmapPlan, type RoadmapSpan, type SpanKind } from "@/domain/coaching/roadmap-plan";
import type { CheckinTemplate } from "@/domain/coaching/plans";
import type { LiftHistory } from "@/domain/engagement/progress";
import { all, asUser, one, type Tx, type Who } from "../db";
import { isUuid, uuid } from "../crypto";
import { londonDate } from "../env";
import { loadTargets } from "./coach";
import { habitsFor } from "./questions";

/**
 * Roadmaps, live. Rhys plans the phases and what "on track" means; the status is worked out from
 * the client's logs every time it's shown, never stored. RLS hides the weight aim from a client
 * when Rhys has switched it off, so it never reaches their phone.
 */

const KINDS = Object.keys(PHASE_LABEL) as PhaseKind[];
const AIM_ORDER = ["sessions", "nutrition", "steps", "weight", "checkins", "lift"];

async function readRoadmap(c: Tx, clientId: string): Promise<Roadmap | null> {
  const phases = await all<{ id: string; title: string; kind: PhaseKind; goal: string | null; starts_on: string; weeks: number }>(c,
    "select id, title, kind::text kind, goal, to_char(starts_on, 'YYYY-MM-DD') starts_on, weeks from roadmap_phase where client_id = $1 order by starts_on", [clientId]);
  if (!phases.length) return null;
  const aims = await all<{ id: string; phase_id: string; kind: Aim["kind"]; days_per_week: number | null; steps_per_day: number | null; min_pct: number | null; max_pct: number | null; exercise_id: string | null; name: string | null; target_kg: number | null; target_reps: number | null }>(c, `
    select a.id, a.phase_id, a.kind::text kind, a.days_per_week, a.steps_per_day, a.min_pct_per_week::float8 min_pct, a.max_pct_per_week::float8 max_pct,
           a.exercise_id, e.name, a.target_kg::float8 target_kg, a.target_reps
      from roadmap_aim a left join exercise e on e.id = a.exercise_id where a.client_id = $1`, [clientId]);
  aims.sort((a, b) => AIM_ORDER.indexOf(a.kind) - AIM_ORDER.indexOf(b.kind) || (a.name ?? "").localeCompare(b.name ?? ""));
  const toAim = (a: (typeof aims)[number]): Aim => {
    switch (a.kind) {
      case "nutrition": return { id: a.id, kind: "nutrition", daysPerWeek: a.days_per_week ?? 5 };
      case "steps": return { id: a.id, kind: "steps", perDay: a.steps_per_day ?? 10000 };
      case "weight": return { id: a.id, kind: "weight", minPctPerWeek: a.min_pct ?? 0, maxPctPerWeek: a.max_pct ?? 0 };
      case "lift": return { id: a.id, kind: "lift", exerciseId: a.exercise_id!, name: a.name ?? "A lift", targetKg: a.target_kg ?? 0, reps: a.target_reps ?? 0 };
      default: return { id: a.id, kind: a.kind } as Aim;
    }
  };
  const show = await one<{ show: boolean }>(c, "select show_weight_aim show from client where id = $1", [clientId]);
  return {
    showWeight: show?.show ?? true,
    phases: phases.map((p) => ({ id: p.id, title: p.title, kind: p.kind, startsOn: p.starts_on, weeks: p.weeks, goal: p.goal ?? "", aims: aims.filter((a) => a.phase_id === p.id).map(toAim) })),
  };
}

/** Rhys's weekly goals and targets, and his month, quarter and year goals. RLS drops the targets for a client Rhys hides the weight from. */
async function readPlan(c: Tx, clientId: string): Promise<RoadmapPlan> {
  const weeks = await all<{ weekStart: string; targetKg: number | null; points: string[] | null }>(c, `
    select to_char(d, 'YYYY-MM-DD') "weekStart", t.target_kg::float8 "targetKg", w.points
      from (select week_start d from roadmap_week where client_id = $1 union select week_start from roadmap_week_target where client_id = $1) x
      left join roadmap_week w on w.client_id = $1 and w.week_start = x.d
      left join roadmap_week_target t on t.client_id = $1 and t.week_start = x.d
     order by x.d`, [clientId]);
  const spans = await all<RoadmapSpan>(c, `
    select id, kind, to_char(starts_on, 'YYYY-MM-DD') "startsOn", weeks, title, points from roadmap_span where client_id = $1 order by starts_on, kind`, [clientId]);
  if (!weeks.length && !spans.length) return EMPTY_PLAN;
  return { weeks: weeks.map((w) => ({ weekStart: w.weekStart, targetKg: w.targetKg, points: w.points ?? [] })), spans };
}

/** The London day they first signed in, or null if they haven't yet. Nothing before it is judged. */
async function joinedOn(c: Tx, clientId: string): Promise<{ joined: boolean; on: string | null }> {
  const r = await one<{ joined: boolean; on: string | null }>(c, `
    select cl.user_id is not null joined,
           to_char((coalesce((select min(i.used_at) from client_invite i where i.client_id = cl.id), u.created_at) at time zone 'Europe/London')::date, 'YYYY-MM-DD') "on"
      from client cl left join app_user u on u.id = cl.user_id where cl.id = $1`, [clientId]);
  return r ?? { joined: true, on: null };
}

/** Everything the week builder needs, for one client, from the phase start to today. */
async function facts(who: Who, c: Tx, clientId: string, from: string, today: string): Promise<RoadmapFacts> {
  const targets = (await loadTargets(who, clientId, c))?.targets ?? null;
  const workouts = await one<{ n: number }>(c, `
    select count(*)::int n from workout_template t join programme_version v on v.id = t.programme_version_id and v.status = 'published'
      join programme p on p.id = v.programme_id and p.active where p.client_id = $1`, [clientId]);
  const plannedPerWeek = targets?.training.daysPerWeek || Math.min(workouts?.n ?? 0, 7);

  const sessionDates = (await all<{ d: string }>(c, `
    select to_char((started_at at time zone 'Europe/London')::date, 'YYYY-MM-DD') d from workout_session
     where client_id = $1 and status = 'finished' and started_at >= $2::date - 1 and started_at < $3::date + 1`, [clientId, from, today])).map((r) => r.d);
  const food = await all<{ day: string; proteinG: number | null; carbsG: number | null; fatG: number | null }>(c, `
    select to_char(day, 'YYYY-MM-DD') "day", protein_g "proteinG", carbs_g "carbsG", fat_g "fatG" from nutrition_log where client_id = $1 and day >= $2 and day < $3`, [clientId, from, today]);

  const steps: Record<string, number> = {};
  const weight: Record<string, number> = {};
  for (const r of await all<{ d: string; w: number | null; s: number | null }>(c,
    "select to_char(day, 'YYYY-MM-DD') d, weight_kg::float8 w, steps s from body_metric where client_id = $1 and day >= $2 and day < $3", [clientId, from, today])) {
    if (r.w != null) weight[r.d] = r.w;
    if (r.s != null) steps[r.d] = r.s;
  }
  // a steps habit Rhys set up counts too, on days the phone didn't send a number
  const habits = await habitsFor(c, clientId);
  const stepKeys = (habits?.body ?? []).filter((h) => h.kind === "target" && /step/i.test(`${h.unit ?? ""} ${h.label}`)).map((h) => h.id);
  if (stepKeys.length) {
    for (const r of await all<{ d: string; v: number }>(c,
      "select to_char(day, 'YYYY-MM-DD') d, max(value)::float8 v from habit_log where client_id = $1 and habit_key = any($2) and value is not null and day >= $3 and day < $4 group by day",
      [clientId, stepKeys, from, today])) steps[r.d] ??= r.v;
  }

  const tpl = await one<{ body: CheckinTemplate }>(c, "select v.body from checkin_template_version v join client cl on cl.tier_id = v.tier_id where cl.id = $1 and v.status = 'published'", [clientId]);
  const checkins = (await all<{ due_on: string; answers: Record<string, unknown> | null; body: CheckinTemplate }>(c, `
    select to_char(ci.due_on, 'YYYY-MM-DD') due_on, ci.answers, v.body from checkin ci join checkin_template_version v on v.id = ci.template_version_id
     where ci.client_id = $1 and ci.status = 'submitted' and ci.due_on >= $2 and ci.due_on < $3`, [clientId, from, today])).map((r) => {
    const qs = r.body.sections.flatMap((s) => s.questions);
    const num = (src: string) => {
      const q = qs.find((x) => x.prefillFrom === src);
      const v = q ? Number(r.answers?.[q.id]) : NaN;
      return Number.isFinite(v) && v > 0 ? v : null;
    };
    return { dueOn: r.due_on, weightKg: num("weight_avg"), steps: num("steps_avg") };
  });

  return { plannedPerWeek, sessionDates, food, targets, steps, weight, checkins, checkinDueDay: tpl?.body.dueDay ?? null };
}

async function lifts(c: Tx, clientId: string, aims: Aim[]): Promise<Record<string, LiftHistory>> {
  const ids = aims.flatMap((a) => (a.kind === "lift" ? [a.exerciseId] : []));
  if (!ids.length) return {};
  const rows = (await all<{ exercise_id: string; d: string; load: number; reps: number }>(c, `
    select l.exercise_id, to_char((s.started_at at time zone 'Europe/London')::date, 'YYYY-MM-DD') d, l.load_kg::float8 load, l.reps
      from logged_set l join workout_session s on s.id = l.session_id
     where l.client_id = $1 and l.exercise_id = any($2) and s.status = 'finished' and l.completed_at is not null and l.reps between 1 and 12 and l.load_kg > 0
       and l.type not in ('warmup', 'restpause', 'cluster')
     order by s.started_at desc limit 5000`, [clientId, ids])).reverse(); // the newest 5000, oldest first
  const out: Record<string, LiftHistory> = {};
  for (const a of aims) if (a.kind === "lift") out[a.exerciseId] = { exerciseId: a.exerciseId, name: a.name, points: rows.filter((r) => r.exercise_id === a.exerciseId).map((r) => ({ date: r.d, loadKg: r.load, reps: r.reps })) };
  return out;
}

export interface RoadmapStatus { roadmap: Roadmap | null; today: string; current: Phase | null; week: number; results: AimResult[]; overall: Overall; map?: RoadmapMap | null; plan: RoadmapPlan; joined: boolean }

/** The whole roadmap as a path, every started phase's finished weeks built from logs. */
async function mapOf(who: Who, c: Tx, clientId: string, r: Roadmap, today: string): Promise<RoadmapMap> {
  const started = r.phases.filter((p) => p.startsOn <= today).sort((a, b) => a.startsOn.localeCompare(b.startsOn));
  const weeks: Record<string, ReturnType<typeof phaseWeeks>> = {};
  if (started.length) {
    const f = await facts(who, c, clientId, started[0]!.startsOn, today);
    for (const p of started) weeks[p.id] = phaseWeeks(p, today, f);
  }
  return roadmapMap(r, today, weeks);
}

async function status(who: Who, c: Tx, clientId: string, forClient: boolean): Promise<RoadmapStatus> {
  const today = londonDate();
  const roadmap = await readRoadmap(c, clientId);
  const plan = await readPlan(c, clientId);
  const j = await joinedOn(c, clientId);
  if (!roadmap) return { roadmap: null, today, current: null, week: 0, results: [], overall: "early", plan, joined: j.joined };
  const pos = position(roadmap, today);
  const current = pos.state === "in" ? pos.phase : null;
  const map = forClient ? await mapOf(who, c, clientId, roadmap, today) : null;
  if (!current) return { roadmap, today, current: null, week: 0, results: [], overall: "early", map, plan, joined: j.joined };
  // nothing from before they joined counts: judge the phase as if it started the day they did (or not at all yet)
  const from = !j.joined ? today : j.on && j.on > current.startsOn ? j.on : current.startsOn;
  const judged: Phase = from === current.startsOn ? current : { ...current, startsOn: from, weeks: Math.max(1, current.weeks - Math.floor((Date.parse(from) - Date.parse(current.startsOn)) / 604_800_000)) };
  const weeks = phaseWeeks(judged, today, await facts(who, c, clientId, judged.startsOn, today));
  const results = assessPhase(judged, weeks, { today, lifts: await lifts(c, clientId, current.aims), showWeight: roadmap.showWeight, forClient });
  return { roadmap, today, current, week: pos.week, results, overall: overall(results), map, plan, joined: j.joined };
}

/** The client's own roadmap. RLS has already dropped the weight aim if Rhys hid it. */
export async function myRoadmap(who: Who & { clientId: string }): Promise<RoadmapStatus> {
  return asUser(who, (c) => status(who, c, who.clientId, true));
}

/** Rhys's view of a client's roadmap, weight aim included. */
export async function clientRoadmap(coach: Who, clientId: string): Promise<(RoadmapStatus & { lifts: { id: string; name: string }[] }) | null> {
  if (!isUuid(clientId)) return null;
  return asUser(coach, async (c) => {
    if (!(await one(c, "select 1 from client where id = $1", [clientId]))) return null;
    // lifts they've actually done come first in the picker
    const done = await all<{ id: string; name: string }>(c, `
      select e.id, e.name from exercise e where e.archived_at is null
       order by exists (select 1 from logged_set l where l.client_id = $1 and l.exercise_id = e.id) desc, e.name`, [clientId]);
    return { ...(await status(coach, c, clientId, false)), lifts: done };
  });
}

/* ------------------------------ saving ------------------------------ */

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : NaN);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Checks the shape of what the editor sent. Returns the roadmap, or what's wrong with it. */
export function cleanRoadmap(input: unknown): { ok: true; roadmap: Roadmap } | { ok: false; error: string } {
  const r = input as { phases?: unknown; showWeight?: unknown } | null;
  if (!r || !Array.isArray(r.phases) || r.phases.length > 30) return { ok: false, error: "That roadmap didn't come through. Reload and try again." };
  const phases: Phase[] = [];
  for (const raw of r.phases as Record<string, unknown>[]) {
    const kind = raw?.kind as PhaseKind;
    const startsOn = String(raw?.startsOn ?? "");
    const weeks = num(raw?.weeks);
    if (!KINDS.includes(kind)) return { ok: false, error: "Pick a type for every phase." };
    if (!DATE.test(startsOn) || Number.isNaN(Date.parse(startsOn))) return { ok: false, error: "Every phase needs a start date." };
    if (!Number.isInteger(weeks)) return { ok: false, error: "Weeks need to be a whole number." };
    if (!Array.isArray(raw.aims) || raw.aims.length > 12) return { ok: false, error: "Too many aims on one phase." };
    const aims: Aim[] = [];
    const seen = new Set<string>();
    for (const a of raw.aims as Record<string, unknown>[]) {
      const k = a?.kind as Aim["kind"];
      if (k !== "lift") { if (seen.has(k)) return { ok: false, error: "Each aim only once per phase (lifts can repeat)." }; seen.add(k); }
      const id = "x";
      if (k === "sessions" || k === "checkins") aims.push({ id, kind: k });
      else if (k === "nutrition") {
        const d = num(a.daysPerWeek);
        if (!Number.isInteger(d) || d < 1 || d > 7) return { ok: false, error: "Food days need to be 1 to 7 a week." };
        aims.push({ id, kind: k, daysPerWeek: d });
      } else if (k === "steps") {
        const s = num(a.perDay);
        if (!Number.isInteger(s) || s < 500 || s > 50000) return { ok: false, error: "Steps need to be 500 to 50,000 a day." };
        aims.push({ id, kind: k, perDay: s });
      } else if (k === "weight") {
        const lo = num(a.minPctPerWeek), hi = num(a.maxPctPerWeek);
        if (!(lo >= -2 && hi <= 2 && lo <= hi)) return { ok: false, error: "Weight change needs to be between −2% and +2% a week, lowest first." };
        aims.push({ id, kind: k, minPctPerWeek: Math.round(lo * 100) / 100, maxPctPerWeek: Math.round(hi * 100) / 100 });
      } else if (k === "lift") {
        const kg = num(a.targetKg), reps = num(a.reps);
        if (!isUuid(a.exerciseId)) return { ok: false, error: "Pick the lift." };
        if (!(kg > 0 && kg <= 600) || !Number.isInteger(reps) || reps < 1 || reps > 30) return { ok: false, error: "A lift target needs a weight and 1 to 30 reps." };
        aims.push({ id, kind: k, exerciseId: a.exerciseId as string, name: "", targetKg: Math.round(kg * 4) / 4, reps });
      } else return { ok: false, error: "Unknown aim." };
    }
    phases.push({ id: "x", title: String(raw.title ?? "").trim().slice(0, 60), kind, startsOn, weeks, goal: String(raw.goal ?? "").trim().slice(0, 140), aims });
  }
  const roadmap: Roadmap = { phases, showWeight: r.showWeight !== false };
  const problems = roadmapProblems(roadmap);
  return problems.length ? { ok: false, error: problems.join(" ") } : { ok: true, roadmap };
}

/** Replaces a client's roadmap with what Rhys saved. */
export async function saveRoadmap(coach: Who, clientId: string, input: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isUuid(clientId)) return { ok: false, error: "Unknown client." };
  const clean = cleanRoadmap(input);
  if (!clean.ok) return clean;
  const r = clean.roadmap;
  return asUser(coach, async (c) => {
    if (!(await one(c, "select 1 from client where id = $1 and status <> 'archived'", [clientId]))) return { ok: false as const, error: "Unknown client." };
    const liftIds = [...new Set(r.phases.flatMap((p) => p.aims.flatMap((a) => (a.kind === "lift" ? [a.exerciseId] : []))))];
    if (liftIds.length) {
      const found = await one<{ n: number }>(c, "select count(*)::int n from exercise where id = any($1)", [liftIds]);
      if (found?.n !== liftIds.length) return { ok: false as const, error: "One of those lifts isn't in your library." };
    }
    await writeRoadmap(c, clientId, r);
    return { ok: true as const };
  });
}

async function writeRoadmap(c: Tx, clientId: string, r: Roadmap) {
    await c.query("delete from roadmap_aim where client_id = $1", [clientId]);
    await c.query("delete from roadmap_phase where client_id = $1", [clientId]);
    for (const p of r.phases) {
      const pid = uuid();
      await c.query("insert into roadmap_phase (id, client_id, title, kind, goal, starts_on, weeks) values ($1,$2,$3,$4,$5,$6,$7)",
        [pid, clientId, p.title, p.kind, p.goal || null, p.startsOn, p.weeks]);
      for (const a of p.aims) {
        await c.query(`insert into roadmap_aim (id, phase_id, client_id, kind, days_per_week, steps_per_day, min_pct_per_week, max_pct_per_week, exercise_id, target_kg, target_reps)
                       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`, [
          uuid(), pid, clientId, a.kind,
          a.kind === "nutrition" ? a.daysPerWeek : null, a.kind === "steps" ? a.perDay : null,
          a.kind === "weight" ? a.minPctPerWeek : null, a.kind === "weight" ? a.maxPctPerWeek : null,
          a.kind === "lift" ? a.exerciseId : null, a.kind === "lift" ? a.targetKg : null, a.kind === "lift" ? a.reps : null,
        ]);
      }
    }
    await c.query("update client set show_weight_aim = $2 where id = $1", [clientId, r.showWeight]);
}

/* ------------------------------ weekly goals, month, quarter and year ------------------------------ */

const KINDS_SPAN: SpanKind[] = ["month", "quarter", "year"];
const points = (v: unknown): string[] | null => {
  if (!Array.isArray(v) || v.length > MAX_POINTS) return null;
  const out = v.map((x) => String(x ?? "").trim().slice(0, MAX_POINT)).filter(Boolean);
  return out;
};

/** Checks the shape of the weekly plan the editor or a sheet sent. */
export function cleanPlan(input: unknown): { ok: true; plan: RoadmapPlan } | { ok: false; error: string } {
  const r = input as { weeks?: unknown; spans?: unknown } | null;
  if (!r || !Array.isArray(r.weeks) || !Array.isArray(r.spans) || r.weeks.length > 260 || r.spans.length > 120) return { ok: false, error: "That didn't come through. Reload and try again." };
  const plan: RoadmapPlan = { weeks: [], spans: [] };
  for (const w of r.weeks as Record<string, unknown>[]) {
    const weekStart = String(w?.weekStart ?? "");
    const pts = points(w?.points);
    const kg = w?.targetKg == null || w.targetKg === "" ? null : num(w.targetKg);
    if (!DATE.test(weekStart) || Number.isNaN(Date.parse(weekStart))) return { ok: false, error: "A week is missing its date." };
    if (!pts) return { ok: false, error: `Up to ${MAX_POINTS} goals a week.` };
    if (kg != null && !(kg >= 25 && kg <= 350)) return { ok: false, error: "Target weights need to be 25 to 350kg." };
    plan.weeks.push({ weekStart, targetKg: kg == null ? null : Math.round(kg * 100) / 100, points: pts });
  }
  for (const s of r.spans as Record<string, unknown>[]) {
    const kind = s?.kind as SpanKind;
    const startsOn = String(s?.startsOn ?? "");
    const weeks = num(s?.weeks);
    const pts = points(s?.points);
    if (!KINDS_SPAN.includes(kind)) return { ok: false, error: "Each block is a month, a quarter or the year." };
    if (!DATE.test(startsOn) || Number.isNaN(Date.parse(startsOn))) return { ok: false, error: "Each block needs a start week." };
    if (!Number.isInteger(weeks) || weeks < 1 || weeks > 60) return { ok: false, error: "Each block needs 1 to 60 weeks." };
    if (!pts) return { ok: false, error: `Up to ${MAX_POINTS} goals in each block.` };
    plan.spans.push({ id: "x", kind, startsOn, weeks, title: String(s?.title ?? "").trim().slice(0, 60), points: pts });
  }
  const problems = planProblems(plan);
  return problems.length ? { ok: false, error: problems.join(" ") } : { ok: true, plan };
}

async function writePlan(c: Tx, clientId: string, plan: RoadmapPlan) {
  await c.query("delete from roadmap_week where client_id = $1", [clientId]);
  await c.query("delete from roadmap_week_target where client_id = $1", [clientId]);
  await c.query("delete from roadmap_span where client_id = $1", [clientId]);
  for (const w of plan.weeks) {
    if (w.points.length) await c.query("insert into roadmap_week (client_id, week_start, points) values ($1, $2, $3)", [clientId, w.weekStart, w.points]);
    if (w.targetKg != null) await c.query("insert into roadmap_week_target (client_id, week_start, target_kg) values ($1, $2, $3)", [clientId, w.weekStart, w.targetKg]);
  }
  for (const s of plan.spans) {
    if (!s.points.length) continue;
    await c.query("insert into roadmap_span (id, client_id, kind, starts_on, weeks, title, points) values ($1,$2,$3,$4,$5,$6,$7)", [uuid(), clientId, s.kind, s.startsOn, s.weeks, s.title, s.points]);
  }
}

/** Replaces a client's weekly goals, targets and month, quarter and year goals. */
export async function saveRoadmapPlan(coach: Who, clientId: string, input: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isUuid(clientId)) return { ok: false, error: "Unknown client." };
  const clean = cleanPlan(input);
  if (!clean.ok) return clean;
  return asUser(coach, async (c) => {
    if (!(await one(c, "select 1 from client where id = $1 and status <> 'archived'", [clientId]))) return { ok: false as const, error: "Unknown client." };
    await writePlan(c, clientId, clean.plan);
    return { ok: true as const };
  });
}

/** What a roadmap sheet would bring in, before anything's saved. */
export function previewRoadmapSheet(csv: string) {
  if (csv.length > 2_000_000) return { ok: false as const, error: "That file's too big for a roadmap." };
  const r = readRoadmapSheet(csv);
  const problems = [...r.problems, ...roadmapProblems(r.roadmap)];
  const plan = cleanPlan(r.plan);
  if (!plan.ok) problems.push(plan.error);
  return { ok: true as const, roadmap: r.roadmap, plan: r.plan, problems: [...new Set(problems)], rows: r.rows };
}

/** Brings in a roadmap sheet: its phases replace the roadmap and its weeks the plan, all in one go. Keeps Rhys's weight setting. */
export async function importRoadmapSheet(coach: Who, clientId: string, csv: string): Promise<{ ok: true; phases: number; weeks: number } | { ok: false; error: string }> {
  if (!isUuid(clientId)) return { ok: false, error: "Unknown client." };
  const p = previewRoadmapSheet(csv);
  if (!p.ok) return p;
  if (p.problems.length) return { ok: false, error: p.problems.join(" ") };
  if (!p.roadmap.phases.length) return { ok: false, error: "No weeks in it." };
  const clean = cleanRoadmap(p.roadmap);
  if (!clean.ok) return clean;
  return asUser(coach, async (c) => {
    const cl = await one<{ show: boolean }>(c, "select show_weight_aim show from client where id = $1 and status <> 'archived'", [clientId]);
    if (!cl) return { ok: false as const, error: "Unknown client." };
    await writeRoadmap(c, clientId, { ...clean.roadmap, showWeight: cl.show });
    await writePlan(c, clientId, p.plan);
    return { ok: true as const, phases: clean.roadmap.phases.length, weeks: p.plan.weeks.length };
  });
}
