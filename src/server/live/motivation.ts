import "server-only";
import { all, asUser, one, type Tx, type Who } from "../db";
import { isUuid } from "../crypto";
import { londonDate } from "../env";
import { listExercises } from "./coach";
import { agreedLiftGoals, plannedPerWeek } from "./goals";
import { habitsForDay, weekdayOf } from "@/domain/coaching/plans";
import { habitsFor } from "./questions";
import { fromDbSetType } from "@/domain/coaching/programme";
import {
  addDays, mondayOf, recentRecords, recordEvents, recordText, weekFill, weekRecap, weeksOnPlan,
  type DatedSet, type RecentRecords, type WeekFill, type WeekRecap,
} from "@/domain/engagement/motivation";
import type { Goal } from "@/domain/engagement/progress";
import type { HookRef } from "@/domain/engagement/hooks";

/**
 * The client's motivation moments, worked out fresh from their own rows each time (asUser, so RLS
 * keeps it to them). Nothing here is stored, so nothing can drift from the logs.
 */

type Me = Who & { clientId: string };
const TZ = "Europe/London";

export async function trainedDays(c: Tx, exceptSession?: string): Promise<string[]> {
  return (await all<{ d: string }>(c, `
    select distinct to_char((started_at at time zone '${TZ}')::date, 'YYYY-MM-DD') d from workout_session
     where status = 'finished' ${exceptSession ? "and id <> $1" : ""} order by 1`, exceptSession ? [exceptSession] : [])).map((r) => r.d);
}

export async function startedOn(c: Tx, clientId: string): Promise<string | null> {
  return (await one<{ d: string | null }>(c, "select to_char(started_on, 'YYYY-MM-DD') d from client where id = $1", [clientId]))?.d ?? null;
}

/** The library as the engagement maths needs it, with each lift's increment and kit (for "next time" and plate talk). */
export async function refs(who: Who, c: Tx): Promise<Record<string, HookRef>> {
  return Object.fromEntries((await listExercises(who, c)).map((e) => [e.id, {
    id: e.id, name: e.name, loading: e.loading, bodyweightFraction: e.bodyweightFraction, countBothSides: e.countBothSides,
    incrementKg: e.incrementKg, equipment: e.equipment,
  }]));
}

/** At most this many sets are read: the newest ones, so a long history never drops this week's. */
export const MAX_SETS = 20_000;

/**
 * Completed working sets from finished sessions (never a discarded or unfinished one), oldest
 * first, dated in London time. The newest MAX_SETS, put back in order.
 */
export async function workingSets(c: Tx, exceptSession?: string, scope?:{client:string;end:string}): Promise<DatedSet[]> {
  const rows = await all<{ id: string; exercise_id: string; d: string; type: string; load_kg: string | null; reps: number; completed_at: string; position: number }>(c, `
    select id, exercise_id, d, type, load_kg, reps, completed_at, position from (
      select l.id, l.exercise_id, to_char((s.started_at at time zone '${TZ}')::date, 'YYYY-MM-DD') d, l.type::text type, l.load_kg::text, l.reps,
             to_char(l.completed_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') completed_at, l.position, s.started_at
        from logged_set l join workout_session s on s.id = l.session_id
       where s.status = 'finished' and l.completed_at is not null and l.reps > 0 and l.type <> 'warmup'
       and ($1::uuid is null or s.id<>$1)
       and ($2::uuid is null or (s.client_id=$2 and l.client_id=$2 and s.started_at < (($3::date+1)::timestamp at time zone 'Europe/London')))
       order by s.started_at desc, l.position desc limit ${MAX_SETS}) x
     order by started_at, position`, [exceptSession??null,scope?.client??null,scope?.end??null]);
  return rows.map((r) => ({
    id: r.id, exerciseId: r.exercise_id, setIndex: r.position, type: fromDbSetType(r.type),
    loadKg: r.load_kg != null ? Number(r.load_kg) : null, reps: r.reps, completedAt: r.completed_at, date: r.d,
  }));
}

/** Days in the range where every habit due that day was ticked, against their habits (the tier's list with Rhys's changes for them). */
export async function habitDays(c: Tx, clientId: string, from: string, to: string): Promise<string[]> {
  const plan = await habitsFor(c, clientId);
  if (!plan) return [];
  const logs = await all<{ d: string; k: string }>(c, "select to_char(day, 'YYYY-MM-DD') d, habit_key k from habit_log where done and day between $1 and $2", [from, to]);
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const due = habitsForDay(plan.body, weekdayOf(d));
    if (due.length && due.every((h) => logs.some((l) => l.d === d && l.k === h.id))) out.push(d);
  }
  return out;
}

export interface Motivation { planned: number; week: WeekFill; weeksOnPlan: number; recap: WeekRecap | null; lastRecord: { name: string; text: string; date: string } | null }

/** For Today: this week filling up, weeks on plan, and last week's recap (Monday to Wednesday). */
export async function myMotivation(who: Me): Promise<Motivation> {
  const today = londonDate();
  return asUser(who, async (c) => {
    const planned = await plannedPerWeek(who, c, who.clientId);
    const days = await trainedDays(c);
    const started = await startedOn(c, who.clientId);
    let recap: WeekRecap | null = null;
    const sets = await workingSets(c);
    const exRefs = await refs(who, c);
    // the latest real record, from logged sets, for the one progress line on Today
    const last = recordEvents(sets, exRefs).sort((x, y) => x.date.localeCompare(y.date)).at(-1) ?? null;
    const lastRecord = last ? { name: last.name, text: recordText(last.record), date: last.date } : null;
    if (weekdayOf(today) <= 3 && planned > 0) {
      const from = addDays(mondayOf(today), -7);
      const sent = (await all<{ d: string }>(c, "select to_char(due_on, 'YYYY-MM-DD') d from checkin where status = 'submitted' and due_on between $1 and $2", [from, addDays(from, 6)])).map((r) => r.d);
      recap = weekRecap({
        today, startedOn: started, planned, trainedDays: days, checkinsSent: sent,
        records: recordEvents(sets.filter((s) => s.date <= addDays(from, 6)), exRefs),
        habitDays: await habitDays(c, who.clientId, from, addDays(from, 6)),
      });
    }
    return { planned, week: weekFill(days, today, planned), weeksOnPlan: weeksOnPlan(days, started, today, planned), recap, lastRecord };
  });
}

export interface MyRecords { planned: number; weeksOnPlan: number; records: RecentRecords }

/** For Progress: weeks on plan and personal records from the last four weeks. */
export async function myRecords(who: Me): Promise<MyRecords> {
  const today = londonDate();
  return asUser(who, async (c) => {
    const planned = await plannedPerWeek(who, c, who.clientId);
    const days = await trainedDays(c);
    const events = recordEvents(await workingSets(c), await refs(who, c));
    return { planned, weeksOnPlan: weeksOnPlan(days, await startedOn(c, who.clientId), today, planned), records: recentRecords(events, today) };
  });
}

/** How many check-ins they've sent, ever. It only counts up. */
export async function checkinsSent(who: Me): Promise<number> {
  return asUser(who, async (c) => (await one<{ n: number }>(c, "select count(*)::int n from checkin where status = 'submitted'"))?.n ?? 0);
}

export interface FinishContext {
  today: string;
  startedOn: string | null;
  /** completed working sets before this session, oldest first */
  history: DatedSet[];
  refs: Record<string, HookRef>;
  goals: Goal[];
  phase: { title: string; startsOn: string; weeks: number } | null;
  planned: number;
  /** days trained, not counting this session */
  trainedDays: string[];
  /** finished sessions, not counting this one */
  sessionsBefore: number;
}

/** What the finish screen compares the session against. This session is left out, whether or not it has synced yet. */
export async function finishContext(who: Me, sessionId: string | null): Promise<FinishContext> {
  const today = londonDate();
  const except = sessionId && isUuid(sessionId) ? sessionId : undefined;
  return asUser(who, async (c) => {
    const phase = await one<{ title: string; startsOn: string; weeks: number }>(c, `
      select title, to_char(starts_on, 'YYYY-MM-DD') "startsOn", weeks from roadmap_phase
       where client_id = $1 and starts_on <= $2 and starts_on + weeks * 7 > $2::date order by starts_on desc limit 1`, [who.clientId, today]);
    const n = await one<{ n: number }>(c, `select count(*)::int n from workout_session where status = 'finished' ${except ? "and id <> $1" : ""}`, except ? [except] : []);
    return {
      today, startedOn: await startedOn(c, who.clientId), history: await workingSets(c, except), refs: await refs(who, c),
      goals: await agreedLiftGoals(c, who.clientId), phase: phase ?? null, planned: await plannedPerWeek(who, c, who.clientId),
      trainedDays: await trainedDays(c, except), sessionsBefore: n?.n ?? 0,
    };
  });
}
