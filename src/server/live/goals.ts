import "server-only";
import { addDays, cardioProblems, KIND_LABEL, EFFORT_LABEL, weekOf, type CardioEntry, type CardioKind, type Effort } from "@/domain/engagement/cardio";
import { goalProblems, mapConsistencyGoal, type ClientGoal, type GoalKind, type PhaseSpan } from "@/domain/engagement/goals";
import type { Goal, LiftHistory } from "@/domain/engagement/progress";
import { all, asUser, one, type Tx, type Who } from "../db";
import { isUuid, uuid } from "../crypto";
import { londonDate } from "../env";
import { loadTargets } from "./coach";

/**
 * Extra cardio and goals, live. Cardio counts toward Rhys's number only up to it, and a lot more
 * than planned is flagged to Rhys only. Clients propose goals; only Rhys can agree one (RLS has no
 * update policy for clients). Weight goals are refused here and by a check in Postgres.
 */

type Me = Who & { clientId: string };
type Result = { ok: true } | { ok: false; error: string };

const CARDIO_KINDS = Object.keys(KIND_LABEL) as CardioKind[];
const EFFORTS = Object.keys(EFFORT_LABEL) as Effort[];
const GOAL_KINDS: GoalKind[] = ["lift", "consistency", "event", "other"];

export interface CardioRow { id: string; client_id: string; day: string; kind: CardioKind; minutes: number; km: number | null; effort: Effort | null; rpe: number | null; label: string | null; note: string | null }
export const CARDIO_SQL = `select id, client_id, to_char(day, 'YYYY-MM-DD') "day", kind, minutes, distance_km::float8 km, effort, rpe, label, note from cardio_entry`;
export const toEntry = (r: CardioRow): CardioEntry => ({
  id: r.id, clientId: r.client_id, date: r.day, kind: r.kind, minutes: r.minutes, distanceKm: r.km ?? undefined,
  ...(r.effort ? { effort: r.effort } : {}), ...(r.rpe ? { rpe: r.rpe } : {}), ...(r.label ? { label: r.label } : {}), note: r.note ?? undefined,
});

interface GoalRow { id: string; client_id: string; kind: GoalKind; set_by: "coach" | "client"; status: "proposed" | "agreed"; label: string; why: string | null; exercise_id: string | null; target_kg: number | null; reps: number | null; per_week: number | null; by_date: string | null; rhys_note: string | null; set_at: string }
const GOAL_SQL = `select id, client_id, kind, set_by, status, label, why, exercise_id, target_kg::float8 target_kg, reps, per_week,
  to_char(by_date, 'YYYY-MM-DD') by_date, rhys_note, to_char((set_at at time zone 'Europe/London')::date, 'YYYY-MM-DD') set_at from client_goal`;
const toGoal = (r: GoalRow): ClientGoal => ({
  id: r.id, clientId: r.client_id, kind: r.kind, title: r.label, why: r.why ?? undefined, exerciseId: r.exercise_id ?? undefined,
  targetKg: r.target_kg ?? undefined, reps: r.reps ?? undefined, perWeek: r.per_week ?? undefined, by: r.by_date ?? undefined,
  status: r.set_by === "coach" ? "rhys" : r.status, rhysNote: r.rhys_note ?? undefined, createdAt: r.set_at,
});

/* ------------------------------ cardio ------------------------------ */

export interface MyCardio { today: string; target: number; entries: CardioEntry[] }

/** This week's extra cardio (and the last 8 days, for the picker) and Rhys's number. */
export async function myCardio(who: Me): Promise<MyCardio> {
  const today = londonDate();
  return asUser(who, async (c) => {
    const from = [weekOf(today), addDays(today, -7)].sort()[0]!;
    const entries = (await all<CardioRow>(c, `${CARDIO_SQL} where client_id = $1 and day >= $2 order by day desc, created_at desc`, [who.clientId, from])).map(toEntry);
    const t = await one<{ m: number }>(c, "select minutes_per_week m from cardio_target where client_id = $1", [who.clientId]);
    return { today, target: t?.m ?? 0, entries };
  });
}

/** Cardio, or anything else off plan (a class, sport, a gym session). Effort is optional: the words or a 1-10. */
export interface CardioInput { date: string; kind: string; minutes: number; distanceKm?: number | null; effort?: string | null; rpe?: number | null; label?: string | null; note?: string | null }

export async function logCardio(who: Me, input: CardioInput): Promise<Result & { id?: string }> {
  const today = londonDate();
  const minutes = Math.round(Number(input.minutes));
  const distanceKm = input.distanceKm == null || input.distanceKm === ("" as unknown) ? undefined : Math.round(Number(input.distanceKm) * 100) / 100;
  const date = String(input.date);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, error: "Pick a day." };
  if (!CARDIO_KINDS.includes(input.kind as CardioKind)) return { ok: false, error: "Pick what you did." };
  if (input.effort != null && !EFFORTS.includes(input.effort as Effort)) return { ok: false, error: "Pick how hard it was." };
  const rpe = input.rpe == null || input.rpe === ("" as unknown) ? null : Number(input.rpe);
  if (rpe != null && (!Number.isInteger(rpe) || rpe < 1 || rpe > 10)) return { ok: false, error: "Effort is 1 to 10." };
  const label = input.kind === "class" || input.kind === "sport" ? String(input.label ?? "").trim().slice(0, 40) || null : null;
  if (distanceKm !== undefined && !Number.isFinite(distanceKm)) return { ok: false, error: "Check the distance." };
  const probs = cardioProblems({ minutes, distanceKm, date }, today);
  if (probs.length) return { ok: false, error: probs[0]! };
  const note = String(input.note ?? "").trim().slice(0, 120) || null;
  const id = uuid();
  await asUser(who, (c) => c.query(
    "insert into cardio_entry (id, client_id, day, kind, minutes, distance_km, effort, rpe, label, note) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)",
    [id, who.clientId, date, input.kind, minutes, distanceKm ?? null, input.effort ?? null, rpe, label, note]));
  // the id lets the client's Undo take this one entry off again (removeCardio, same RLS)
  return { ok: true, id };
}

export async function removeCardio(who: Me, id: string): Promise<Result> {
  if (!isUuid(id)) return { ok: false, error: "That's already gone." };
  const n = await asUser(who, async (c) => (await c.query("delete from cardio_entry where id = $1 and client_id = $2", [id, who.clientId])).rowCount ?? 0);
  return n ? { ok: true } : { ok: false, error: "That's already gone." };
}

/* ------------------------------ goals ------------------------------ */

export async function plannedPerWeek(who: Who, c: Tx, clientId: string): Promise<number> {
  const targets = (await loadTargets(who, clientId, c))?.targets ?? null;
  const workouts = await one<{ n: number }>(c, `
    select count(*)::int n from workout_template t join programme_version v on v.id = t.programme_version_id and v.status = 'published'
      join programme p on p.id = v.programme_id and p.active where p.client_id = $1`, [clientId]);
  return targets?.training.daysPerWeek || Math.min(workouts?.n ?? 0, 7);
}

/** Best working sets the client has logged, per lift. Warm-ups and technique sets never count. */
async function liftHistories(c: Tx, clientId: string): Promise<Record<string, LiftHistory>> {
  const rows = (await all<{ exercise_id: string; name: string; d: string; load: number; reps: number }>(c, `
    select l.exercise_id, e.name, to_char((s.started_at at time zone 'Europe/London')::date, 'YYYY-MM-DD') d, max(l.load_kg)::float8 load, l.reps
      from logged_set l join workout_session s on s.id = l.session_id join exercise e on e.id = l.exercise_id
     where l.client_id = $1 and s.status = 'finished' and l.completed_at is not null and l.reps between 1 and 12 and l.load_kg > 0
       and l.type not in ('warmup', 'restpause', 'cluster')
     group by l.exercise_id, e.name, d, l.reps
     order by d desc limit 8000`, [clientId])).reverse(); // the newest 8000, oldest first
  const out: Record<string, LiftHistory> = {};
  for (const r of rows) (out[r.exercise_id] ??= { exerciseId: r.exercise_id, name: r.name, points: [] }).points.push({ date: r.d, loadKg: r.load, reps: r.reps });
  return out;
}

/** Lift goals that count on the finish screen: Rhys's own and the ones Rhys agreed. */
export async function agreedLiftGoals(c: Tx, clientId: string): Promise<Goal[]> {
  const rows = (await all<GoalRow>(c, `${GOAL_SQL} where client_id = $1 and archived_at is null and kind = 'lift' order by set_at`, [clientId])).map(toGoal);
  return rows.filter((g) => g.status !== "proposed" && g.exerciseId && g.targetKg).map((g) => ({ id: g.id, label: g.title, exerciseId: g.exerciseId, targetKg: g.targetKg, reps: g.reps }));
}

export interface MyGoals {
  today: string;
  rhys: ClientGoal[];
  mine: ClientGoal[];
  lifts: Record<string, LiftHistory>;
  plannedPerWeek: number;
  phases: PhaseSpan[];
}

export async function myGoals(who: Me): Promise<MyGoals> {
  const today = londonDate();
  return asUser(who, async (c) => {
    const goals = (await all<GoalRow>(c, `${GOAL_SQL} where client_id = $1 and archived_at is null order by set_at`, [who.clientId])).map(toGoal);
    const lifts = await liftHistories(c, who.clientId);
    // a goal Rhys set on a lift they haven't logged yet still needs its name
    const missing = goals.filter((g) => g.exerciseId && !lifts[g.exerciseId]).map((g) => g.exerciseId!);
    if (missing.length) for (const e of await all<{ id: string; name: string }>(c, "select id, name from exercise where id = any($1)", [missing])) lifts[e.id] = { exerciseId: e.id, name: e.name, points: [] };
    const phases = await all<PhaseSpan>(c, `select title, to_char(starts_on, 'YYYY-MM-DD') "startsOn", weeks from roadmap_phase where client_id = $1 order by starts_on`, [who.clientId]);
    return { today, rhys: goals.filter((g) => g.status === "rhys"), mine: goals.filter((g) => g.status !== "rhys"), lifts, plannedPerWeek: await plannedPerWeek(who, c, who.clientId), phases };
  });
}

export interface GoalInput { kind: string; title: string; why?: string | null; exerciseId?: string | null; targetKg?: number | null; reps?: number | null; perWeek?: number | null; by?: string | null }

function cleanGoal(input: GoalInput) {
  const kind = input.kind as GoalKind;
  const num = (v: unknown) => (v == null || v === "" ? undefined : Number(v));
  const by = input.by && /^\d{4}-\d{2}-\d{2}$/.test(String(input.by)) ? String(input.by) : undefined;
  return {
    kind, title: String(input.title ?? "").trim(), why: String(input.why ?? "").trim().slice(0, 160) || undefined,
    exerciseId: kind === "lift" && input.exerciseId && isUuid(String(input.exerciseId)) ? String(input.exerciseId) : undefined,
    targetKg: kind === "lift" ? num(input.targetKg) : undefined,
    reps: kind === "lift" ? num(input.reps) : undefined,
    perWeek: kind === "consistency" ? num(input.perWeek) : undefined,
    by,
  };
}

/** Who the client's coach is, and their name, for telling Rhys about something they did. */
export async function myCoachAndName(who: Me): Promise<{ coachId: string; name: string } | null> {
  return asUser(who, (c) => one<{ coachId: string; name: string }>(c, `select coach_id "coachId", preferred_name name from client where id = $1`, [who.clientId]));
}

/** A goal the client sends Rhys. It goes in as proposed; Postgres won't take anything else from a client. */
export async function proposeGoal(who: Me, input: GoalInput): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const today = londonDate();
  if (!GOAL_KINDS.includes(input.kind as GoalKind)) return { ok: false, error: "Pick what kind of goal it is." };
  const g = cleanGoal(input);
  const probs = goalProblems(g, today);
  if (probs.length) return { ok: false, error: probs[0]! };
  return asUser(who, async (c) => {
    if (g.kind === "consistency") g.perWeek = mapConsistencyGoal(g.perWeek!, Math.max(1, await plannedPerWeek(who, c, who.clientId))).perWeek;
    if (g.exerciseId && !(await one(c, "select 1 from exercise where id = $1", [g.exerciseId]))) return { ok: false as const, error: "Pick the lift." };
    const id = uuid();
    await c.query(`insert into client_goal (id, client_id, kind, set_by, status, label, why, exercise_id, target_kg, reps, per_week, by_date)
      values ($1, $2, $3, 'client', 'proposed', $4, $5, $6, $7, $8, $9, $10)`,
      [id, who.clientId, g.kind, g.title, g.why ?? null, g.exerciseId ?? null, g.targetKg ?? null, g.reps ?? null, g.perWeek ?? null, g.by ?? null]);
    return { ok: true as const, id };
  });
}

/** Take back a goal Rhys hasn't agreed yet. RLS only lets a client delete their own proposed ones. */
export async function withdrawGoal(who: Me, id: string): Promise<Result> {
  if (!isUuid(id)) return { ok: false, error: "Rhys has already agreed that one." };
  const n = await asUser(who, async (c) => (await c.query("delete from client_goal where id = $1", [id])).rowCount ?? 0);
  return n ? { ok: true } : { ok: false, error: "Rhys has already agreed that one." };
}

/* ------------------------------ Rhys ------------------------------ */

export interface GoalBoard {
  today: string;
  goals: ClientGoal[];
  names: Record<string, string>;
  cardio: { clientId: string; name: string; target: number; entries: CardioEntry[] }[];
  exercises: { id: string; name: string }[];
}

export function goalsForOverview(coach: Who, clientId: string) {
  return asUser(coach, async c => (await all<GoalRow>(c,
    `${GOAL_SQL} where client_id = $1 and archived_at is null order by set_at`, [clientId])).map(toGoal));
}

export async function goalBoard(coach: Who): Promise<GoalBoard> {
  const today = londonDate();
  return asUser(coach, async (c) => {
    const clients = await all<{ id: string; name: string; target: number | null }>(c, `
      select cl.id, cl.preferred_name name, t.minutes_per_week target from client cl left join cardio_target t on t.client_id = cl.id
       where cl.archived_at is null and cl.status = 'active' order by cl.preferred_name`);
    const names = Object.fromEntries((await all<{ id: string; name: string }>(c, "select id, preferred_name name from client")).map((r) => [r.id, r.name]));
    const entries = (await all<CardioRow>(c, `${CARDIO_SQL} where day >= $1 order by day`, [weekOf(today)])).map(toEntry);
    const goals = (await all<GoalRow>(c, `${GOAL_SQL} where archived_at is null order by set_at`)).map(toGoal);
    const exercises = await all<{ id: string; name: string }>(c, "select id, name from exercise where archived_at is null order by name");
    return { today, goals, names, exercises, cardio: clients.map((cl) => ({ clientId: cl.id, name: cl.name, target: cl.target ?? 0, entries: entries.filter((e) => e.clientId === cl.id) })) };
  });
}

/** Rhys says yes to a goal a client proposed, with an optional note back. Returns whose it was, to tell them. */
export async function agreeGoal(coach: Who, id: string, note: string): Promise<{ ok: true; clientId: string } | { ok: false; error: string }> {
  if (!isUuid(id)) return { ok: false, error: "That goal's gone." };
  const n = String(note ?? "").trim();
  if (n.length > 200) return { ok: false, error: "Keep the note under 200 characters." };
  const r = await asUser(coach, (c) => one<{ client_id: string }>(c, "update client_goal set status = 'agreed', rhys_note = $2 where id = $1 and status = 'proposed' and archived_at is null returning client_id", [id, n || null]));
  return r ? { ok: true, clientId: r.client_id } : { ok: false, error: "That goal's gone, or it's already agreed." };
}

/** Rhys takes a goal off a client's list. Kept, not deleted, so the history's there. */
export async function archiveGoal(coach: Who, id: string): Promise<Result> {
  if (!isUuid(id)) return { ok: false, error: "That goal's gone." };
  const r = await asUser(coach, async (c) => (await c.query("update client_goal set archived_at = now() where id = $1 and archived_at is null", [id])).rowCount ?? 0);
  return r ? { ok: true } : { ok: false, error: "That goal's gone." };
}

/**
 * A goal from Rhys: a lift, a date to count down to, how often to turn up, or something else.
 * Same rules as the client's: no weight goals, reps 1–20, how-often capped at the sessions planned.
 */
export async function setGoal(coach: Who, clientId: string, input: GoalInput & { note?: string | null }): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  if (!isUuid(clientId)) return { ok: false, error: "Pick a client." };
  const kind = (GOAL_KINDS.includes(input.kind as GoalKind) ? input.kind : "lift") as GoalKind;
  const g = cleanGoal({ ...input, kind });
  // for a lift the name is optional: it defaults to the lift and numbers
  const probs = goalProblems({ ...g, title: g.title || (kind === "lift" ? "Lift" : "") }, londonDate());
  if (probs.length) return { ok: false, error: probs[0]!.replace("Weight goals are set with Rhys on your roadmap", "Weight aims go on their roadmap") };
  const note = String(input.note ?? "").trim();
  if (note.length > 200) return { ok: false, error: "Keep the note under 200 characters." };
  return asUser(coach, async (c) => {
    if (!(await one(c, "select 1 from client where id = $1", [clientId]))) return { ok: false as const, error: "Pick a client." };
    let label = g.title;
    if (kind === "lift") {
      const ex = await one<{ name: string }>(c, "select name from exercise where id = $1", [g.exerciseId]);
      if (!ex) return { ok: false as const, error: "Pick the lift." };
      label ||= `${ex.name} ${g.targetKg}kg for ${g.reps}`;
    }
    if (kind === "consistency") {
      const planned = await plannedPerWeek(coach, c, clientId);
      if (!planned) return { ok: false as const, error: "Give them a programme or training days first, so there's something to aim for." };
      g.perWeek = mapConsistencyGoal(g.perWeek!, planned).perWeek;
    }
    const id = uuid();
    await c.query(`insert into client_goal (id, client_id, kind, set_by, status, label, exercise_id, target_kg, reps, per_week, by_date, rhys_note)
      values ($1, $2, $3, 'coach', 'agreed', $4, $5, $6, $7, $8, $9, $10)`,
      [id, clientId, kind, label.slice(0, 80), g.exerciseId ?? null, g.targetKg ?? null, g.reps ?? null, g.perWeek ?? null, g.by ?? null, note || null]);
    return { ok: true as const, id };
  });
}

export async function setCardioTarget(coach: Who, clientId: string, minutes: number): Promise<Result> {
  if (!isUuid(clientId)) return { ok: false, error: "Pick a client." };
  const m = Math.round(Number(minutes));
  if (!Number.isFinite(m) || m < 0 || m > 1000) return { ok: false, error: "Between 0 and 1000 minutes a week." };
  const ok = await asUser(coach, async (c) => {
    if (!(await one(c, "select 1 from client where id = $1", [clientId]))) return false;
    await c.query(`insert into cardio_target (client_id, minutes_per_week) values ($1, $2)
      on conflict (client_id) do update set minutes_per_week = excluded.minutes_per_week, set_at = now()`, [clientId, m]);
    return true;
  });
  return ok ? { ok: true } : { ok: false, error: "Pick a client." };
}
