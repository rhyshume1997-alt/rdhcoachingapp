import "server-only";
import { journey, journeyTarget, type JourneyData, type Stage } from "@/domain/engagement/journey";
import { liftPoints, monthlyWrapped, wrappedOnToday } from "@/domain/engagement/hooks";
import { all, asUser, one, type Tx, type Who } from "../db";
import { isUuid, uuid } from "../crypto";
import { londonDate } from "../env";
import { listExercises } from "./coach";
import { agreedLiftGoals, plannedPerWeek } from "./goals";
import { MAX_SETS, refs, startedOn, trainedDays, workingSets } from "./motivation";
import { habitsForDay, weekdayOf } from "@/domain/coaching/plans";
import { habitsFor } from "./questions";
import { fromDbSetType } from "@/domain/coaching/programme";
import { addDays, recordEvents, recordText, type DatedSet } from "@/domain/engagement/motivation";
import { badges, levelOf, pointEvents, totalPoints, type Badge, type GameFacts, type HabitDay, type Level } from "@/domain/engagement/game";
import type { ExerciseRef } from "@/domain/training/types";

/**
 * Points, levels and badges, live. Worked out from the client's own rows each time (asUser, so RLS
 * keeps it to them) and never stored, so nothing can drift from the logs.
 *
 * Rhys's reactions to PRs: a new record shows on Rhys's Today, Rhys taps Love this or Strong AF, and the
 * client hears about it from Rhys. Only a tap from Rhys writes a reaction; nothing sends itself.
 */

type Me = Who & { clientId: string };
const TZ = "Europe/London";

/** Habit days against their habits (the tier's list with Rhys's changes for them): how many were due and how many were ticked. */
async function habitDays(c: Tx, clientId: string, today: string): Promise<HabitDay[]> {
  const plan = await habitsFor(c, clientId);
  const ticks = await all<{ d: string; n: number }>(c, "select to_char(day, 'YYYY-MM-DD') d, count(distinct habit_key)::int n from habit_log where done and day <= $1 group by day order by day", [today]);
  if (!ticks.length) return [];
  const counts = new Map(ticks.map(t => [t.d, t.n]));
  const out: HabitDay[] = [];
  for (let d = ticks[0]!.d; d <= today; d = addDays(d, 1)) {
    const due = plan ? habitsForDay(plan.body, weekdayOf(d)).length : 0;
    const done = counts.get(d) ?? 0;
    // a habit ticked from an older plan still counts as ticked; it can't count more than was due
    if (due || done) out.push({ date: d, due, done: due ? Math.min(done, due) : done });
  }
  return out;
}

async function checkinDays(c: Tx): Promise<string[]> {
  return (await all<{ d: string }>(c, `select to_char((submitted_at at time zone '${TZ}')::date, 'YYYY-MM-DD') d from checkin where status = 'submitted' and submitted_at is not null order by 1`)).map((x) => x.d);
}

/** The parts of the game the finish screen can't get from its session context. */
export async function finishGame(who: Me): Promise<{ checkins: string[]; habits: HabitDay[] }> {
  return asUser(who, async (c) => ({ checkins: await checkinDays(c), habits: await habitDays(c, who.clientId, londonDate()) }));
}

/** Everything the game is worked out from, for the signed-in client. */
export async function gameFacts(who: Me, c: Tx, exceptSession?: string): Promise<GameFacts> {
  const today = londonDate();
  const sets = await workingSets(c, exceptSession);
  const r = await refs(who, c);
  return {
    today,
    startedOn: await startedOn(c, who.clientId),
    planned: await plannedPerWeek(who, c, who.clientId),
    trainedDays: await trainedDays(c, exceptSession),
    checkins: await checkinDays(c),
    habits: await habitDays(c, who.clientId, today),
    records: recordEvents(sets, r),
    sets,
    refs: r,
    goals: await agreedLiftGoals(c, who.clientId),
  };
}

export interface MyGame {
  level: Level;
  /** points earned today, for the Today screen */
  today: number;
  badges: Badge[];
  journey?: JourneyData;
  wrappedName?: string;
}

export async function myGame(who: Me, onToday = false): Promise<MyGame> {
  return asUser(who, async (c) => {
    const f = await gameFacts(who, c);
    const ev = pointEvents(f);
    const game: MyGame = { level: levelOf(totalPoints(ev)), today: totalPoints(ev.filter((e) => e.date === f.today)), badges: badges(f) };
    if (!onToday) return game;
    // Reuse the signed-in client's facts. Only summaries and public phase text leave the server.
    const stages = await all<Stage>(c, `select title, coalesce(goal, '') goal, to_char(starts_on, 'YYYY-MM-DD') "startsOn", weeks
      from roadmap_phase where client_id = $1 order by starts_on`, [who.clientId]);
    const points = liftPoints(f.sets, f.refs);
    const history = Object.fromEntries(Object.entries(points).map(([id, sets]) =>
      [id, { exerciseId: id, name: f.refs[id]!.name, points: sets }]));
    game.journey = journey({ ...f, stages, target: journeyTarget(f.goals, history, f.today) });
    if (wrappedOnToday(f.today)) game.wrappedName = monthlyWrapped(f)?.name;
    return game;
  });
}

/* ------------------------------ Rhys's reactions ------------------------------ */

export type ReactionKind = "fire" | "strong_af";
export const REACTION_LABEL: Record<ReactionKind, string> = { fire: "Love this", strong_af: "Strong AF" };

export interface NewRecord {
  clientId: string;
  name: string;
  exerciseId: string;
  exercise: string;
  day: string;
  text: string;
  reaction: ReactionKind | null;
}

type SetRow = { client_id: string; id: string; exercise_id: string; d: string; type: string; load_kg: string | null; reps: number; completed_at: string; position: number };
const toDated = (x: SetRow): DatedSet => ({
  id: x.id, exerciseId: x.exercise_id, setIndex: x.position, type: fromDbSetType(x.type),
  loadKg: x.load_kg != null ? Number(x.load_kg) : null, reps: x.reps, completedAt: x.completed_at, date: x.d,
});

/**
 * Clients' working sets from finished sessions as Rhys sees them (RLS: only Rhys's clients), oldest
 * first, grouped by client. The newest MAX_SETS per client, so a long history never drops this week's.
 */
async function clientsSets(c: Tx, clientIds: string[], exerciseId?: string): Promise<Map<string, DatedSet[]>> {
  const rows = await all<SetRow>(c, `
    select client_id, id, exercise_id, d, type, load_kg, reps, completed_at, position from (
      select l.client_id, l.id, l.exercise_id, to_char((s.started_at at time zone '${TZ}')::date, 'YYYY-MM-DD') d, l.type::text type, l.load_kg::text, l.reps,
             to_char(l.completed_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') completed_at, l.position, s.started_at,
             row_number() over (partition by l.client_id order by s.started_at desc, l.position desc) n
        from logged_set l join workout_session s on s.id = l.session_id
       where l.client_id = any($1::uuid[]) and s.status = 'finished' and l.completed_at is not null and l.reps > 0 and l.type <> 'warmup'
         ${exerciseId ? "and l.exercise_id = $2" : ""}) x
     where n <= ${MAX_SETS}
     order by client_id, started_at, position`, exerciseId ? [clientIds, exerciseId] : [clientIds]);
  const out = new Map<string, DatedSet[]>(clientIds.map((id) => [id, []]));
  for (const r of rows) out.get(r.client_id)?.push(toDated(r));
  return out;
}
const clientSets = async (c: Tx, clientId: string, exerciseId?: string) => (await clientsSets(c, [clientId], exerciseId)).get(clientId) ?? [];

async function coachRefs(coach: Who, c: Tx): Promise<Record<string, ExerciseRef>> {
  return Object.fromEntries((await listExercises(coach, c)).map((e) => [e.id, { id: e.id, name: e.name, loading: e.loading, bodyweightFraction: e.bodyweightFraction, countBothSides: e.countBothSides }]));
}

/** PRs from the last 7 days across Rhys's clients, newest first, with any reaction already sent. */
export async function newRecords(coach: Who, c: Tx, days = 7): Promise<NewRecord[]> {
  const today = londonDate();
  const from = addDays(today, -(days - 1));
  const clients = await all<{ id: string; name: string }>(c, `
    select distinct cl.id, cl.preferred_name name from client cl join workout_session s on s.client_id = cl.id
     where cl.status <> 'archived' and s.status = 'finished' and (s.started_at at time zone '${TZ}')::date >= $1::date`, [from]);
  if (!clients.length) return [];
  const r = await coachRefs(coach, c);
  const reacted = await all<{ client_id: string; exercise_id: string; d: string; kind: ReactionKind }>(c,
    "select client_id, exercise_id, to_char(day, 'YYYY-MM-DD') d, kind from record_reaction where day >= $1", [from]);
  const out: NewRecord[] = [];
  const sets = await clientsSets(c, clients.map((cl) => cl.id));
  for (const cl of clients) {
    for (const e of recordEvents(sets.get(cl.id) ?? [], r)) {
      if (e.date < from) continue;
      out.push({
        clientId: cl.id, name: cl.name, exerciseId: e.exerciseId, exercise: e.name, day: e.date, text: recordText(e.record),
        reaction: reacted.find((x) => x.client_id === cl.id && x.exercise_id === e.exerciseId && x.d === e.date)?.kind ?? null,
      });
    }
  }
  return out.sort((a, b) => b.day.localeCompare(a.day) || a.name.localeCompare(b.name) || a.exercise.localeCompare(b.exercise));
}

export async function recordsForRhys(coach: Who): Promise<NewRecord[]> {
  return asUser(coach, (c) => newRecords(coach, c));
}

/**
 * Rhys reacts to one record. Checked against the client's own sets first, so only a real PR can be
 * reacted to, once. The client's notification then goes through notifyEvent → record_notification()
 * with a dedupe key, so a double tap still sends once.
 */
export async function reactToRecord(coach: Who, input: { clientId: unknown; exerciseId: unknown; day: unknown; kind: unknown }): Promise<{ ok: true; fresh: boolean; clientId: string; ref: string; reaction: string } | { ok: false; error: string }> {
  const { clientId, exerciseId, day, kind } = input;
  if (!isUuid(clientId) || !isUuid(exerciseId) || typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return { ok: false, error: "That PR didn't come through. Reload and try again." };
  if (kind !== "fire" && kind !== "strong_af") return { ok: false, error: "Pick Love this or Strong AF." };
  const sent = await asUser(coach, async (c) => {
    if (!(await one(c, "select 1 from client where id = $1 and status <> 'archived'", [clientId]))) return { ok: false as const, error: "Unknown client." };
    const r = await coachRefs(coach, c);
    const real = recordEvents(await clientSets(c, clientId, exerciseId), r).some((e) => e.exerciseId === exerciseId && e.date === day);
    if (!real) return { ok: false as const, error: "That isn't a PR any more." };
    const row = await one<{ id: string }>(c, `
      insert into record_reaction (id, client_id, exercise_id, day, kind) values ($1, $2, $3, $4, $5)
      on conflict (client_id, exercise_id, day) do nothing returning id`, [uuid(), clientId, exerciseId, day, kind]);
    return { ok: true as const, fresh: Boolean(row) };
  });
  if (!sent.ok) return sent;
  // the caller tells the client (notifyEvent "rhys_reacted" with this ref), only when it's fresh
  return { ok: true, fresh: sent.fresh, clientId, ref: `reaction:${exerciseId}:${day}`, reaction: REACTION_LABEL[kind] };
}

/** The reactions Rhys has sent the signed-in client, keyed by exercise and day. */
export async function myReactions(who: Me): Promise<Record<string, ReactionKind>> {
  return asUser(who, async (c) => Object.fromEntries(
    (await all<{ exercise_id: string; d: string; kind: ReactionKind }>(c, "select exercise_id, to_char(day, 'YYYY-MM-DD') d, kind from record_reaction"))
      .map((x) => [`${x.exercise_id}:${x.d}`, x.kind]),
  ));
}
