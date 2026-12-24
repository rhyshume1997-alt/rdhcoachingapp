import "server-only";
import {
  AUTO_TRIGGERS, buildMessage, DEFAULT_RULES, HABIT_DAYS, MAX_LINES, needsRhys, pbFacts, pickLine, ruleProblems, weekGoalReached,
  type AutoRule, type AutoTrigger, type AutoVars, type DaySession,
} from "@/domain/coaching/auto-messages";
import { effectiveAutomations, eventNotification, inQuietHours } from "@/domain/coaching/automations";
import { addDays, mondayOf, recordEvents, type RecordEvent } from "@/domain/engagement/motivation";
import { all, asUser, one, type Tx, type Who } from "../db";
import { isUuid } from "../crypto";
import { londonDate } from "../env";
import type { ClientWho } from "./client";
import { plannedPerWeek } from "./goals";
import { habitDays, refs, workingSets } from "./motivation";
import { clientFactsForEvent, deliver, londonTime, noteActivity, readAutos, slot, type Delivery } from "./reminders";

/**
 * Automatic messages, live. A workout that's just been finished, or a habit day that's just been
 * completed, is checked against what's saved (never what the phone says), and at most one message
 * goes, through the same record_notification() and deliver() as every other notification.
 */

type Result = { ok: true } | { ok: false; error: string };
/** A workout that syncs later than this is old news: it's saved, but nothing is sent about it. */
const MAX_AGE_DAYS = 7;
export const AUTO_KINDS = ["pr_congrats", "auto_first_workout", "auto_week_goal", "auto_habit_milestone"];

/* ------------------------------ Rhys's settings ------------------------------ */

async function readRules(c: Tx, coachId: string): Promise<AutoRule[]> {
  const rows = await all<{ trigger: AutoTrigger; enabled: boolean; lines: string[]; days: number; activeFrom: string | null }>(c,
    `select trigger, enabled, lines, days, to_char(active_from at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') "activeFrom" from auto_message_rule where coach_id = $1`, [coachId]);
  return DEFAULT_RULES.map((d) => rows.find((r) => r.trigger === d.trigger) ?? d);
}

export async function autoMessageRules(coach: Who): Promise<AutoRule[]> {
  return asUser(coach, (c) => readRules(c, coach.userId));
}

/** Saves all of them or none. Switching one on starts it from now. */
export async function saveAutoMessages(coach: Who, input: unknown): Promise<Result> {
  if (!Array.isArray(input)) return { ok: false, error: "Something's not filled in right." };
  const next: AutoRule[] = [];
  for (const d of DEFAULT_RULES) {
    const r = input.find((x) => x && typeof x === "object" && (x as AutoRule).trigger === d.trigger) as Partial<AutoRule> | undefined;
    if (!r || typeof r.enabled !== "boolean" || !Array.isArray(r.lines) || r.lines.length > MAX_LINES || !r.lines.every((l) => typeof l === "string" && l.length <= 400)) return { ok: false, error: "Something's not filled in right." };
    const rule: AutoRule = { trigger: d.trigger, enabled: r.enabled, lines: r.lines.map((l) => l.trim()), days: d.trigger === "habit_milestone" ? Number(r.days) : HABIT_DAYS.start, activeFrom: null };
    const p = ruleProblems(rule);
    if (p.length) {
      if (rule.enabled) return { ok: false, error: p[0]! };
      continue; // off and half written: left as it was
    }
    next.push(rule);
  }
  await asUser(coach, async (c) => {
    for (const r of next) {
      // PBs were automatic before this existed, so leaving them on isn't switching them on
      await c.query(`
        insert into auto_message_rule (coach_id, trigger, enabled, lines, days, active_from) values ($1, $2, $3, $4, $5, case when $3 and $2 <> 'pb' then now() end)
        on conflict (coach_id, trigger) do update set enabled = excluded.enabled, lines = excluded.lines, days = excluded.days, updated_at = now(),
          active_from = case when excluded.enabled and not auto_message_rule.enabled then now() else auto_message_rule.active_from end`,
        [coach.userId, r.trigger, r.enabled, r.lines, r.days]);
    }
  });
  return { ok: true };
}

/* ------------------------------ sending ------------------------------ */

interface Hit { trigger: AutoTrigger; ref: string; at: string }

/** At most one message for these milestones. Everything that decides it is read as Rhys, inside one lock per client. */
async function send(coach: Who, clientId: string, key: string, hits: Hit[], vars: Omit<AutoVars, "first">, records: number, now: Date): Promise<boolean> {
  const d = await asUser(coach, async (c): Promise<{ d: Delivery; email: boolean } | null> => {
    await c.query("select pg_advisory_xact_lock(hashtext('rdh.auto'), hashtext($1))", [clientId]);
    const cl = await clientFactsForEvent(c, clientId);
    if (!cl || cl.facts.status !== "active") return null;
    const autos = effectiveAutomations(await readAutos(c, coach.userId));
    // off for everyone, or switched off by this client: nothing's sent and nothing's listed
    const lock = eventNotification(autos, cl.facts, "auto_rhys", key);
    if (!lock) return null;
    const rules = await readRules(c, coach.userId);
    const sent = await all<{ trigger: string; ref: string }>(c, "select trigger, ref from auto_message_sent where client_id = $1", [clientId]);
    const due = hits.flatMap((h) => {
      const r = rules.find((x) => x.trigger === h.trigger)!;
      if (!r.enabled || (r.activeFrom && Date.parse(h.at) < Date.parse(r.activeFrom)) || sent.some((s) => s.trigger === h.trigger && s.ref === h.ref)) return [];
      return [{ ...h, line: pickLine(r.lines, h.ref) }];
    });
    if (!due.length) return null;
    const body = buildMessage(due, { ...vars, first: cl.facts.first }, records);
    const lead = AUTO_TRIGGERS.find((t) => due.some((x) => x.trigger === t))!;
    const quiet = inQuietHours(londonTime(now), cl.facts.prefs.quiet);
    const channel = quiet ? "inbox" as const : lock.channel;
    const kind = lead === "pb" ? "pr_congrats" : `auto_${lead}`;
    const row = await one<{ id: string | null }>(c, "select record_notification($1, $2, $3, $4, $5, $6) id", [clientId, kind, key, lock.title, body, channel]);
    if (!row?.id) return null;
    for (const h of due) await c.query("insert into auto_message_sent (client_id, trigger, ref, notification_id) values ($1, $2, $3, $4) on conflict do nothing", [clientId, h.trigger, h.ref, row.id]);
    // the message is in the app; the lock screen only says there's one
    return { d: { clientId, kind, title: lock.title, body: lock.body, channel, key, email: cl.email, url: "/app/reminders#sent", tag: slot(key) }, email: !quiet && autos.find((a) => a.id === "auto_rhys")!.emailIfNoPush };
  });
  if (!d) return false;
  await deliver(coach, d.d, d.email);
  return true;
}

/** They've sent a check-in in the last week that mentions pain or a setback, and Rhys hasn't answered it yet. */
async function openWorry(c: Tx): Promise<boolean> {
  const k = await one<{ answers: Record<string, unknown> }>(c, "select answers from checkin where status = 'submitted' and coach_reply is null and reviewed_at is null and submitted_at > now() - interval '7 days' order by submitted_at desc limit 1");
  return !!k && needsRhys(textsIn(k.answers));
}
export const textsIn = (answers: unknown): string[] => Object.values((answers ?? {}) as Record<string, unknown>).filter((v): v is string => typeof v === "string");

/**
 * After a workout is finished: tell Rhys about a PB, and send the client at most one message. The
 * "completed a workout" alert has already gone from the sync, so nothing here repeats it.
 */
export async function afterSession(who: ClientWho, id: string, now = new Date()): Promise<void> {
  if (!isUuid(id)) return;
  const today = londonDate(now);
  const s = await asUser(who, async (c) => {
    const row = await one<{ coach: string; at: string; day: string; workout: string | null; notes: string | null }>(c, `
      select cl.coach_id coach, to_char(w.finished_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') at,
             to_char((w.started_at at time zone 'Europe/London')::date, 'YYYY-MM-DD') "day", t.title workout, w.client_notes notes
        from workout_session w join client cl on cl.id = w.client_id left join workout_template t on t.id = w.workout_template_id
       where w.id = $1 and w.status = 'finished' and w.finished_at is not null and cl.id = $2 and cl.user_id = $3 and cl.status = 'active'`, [id, who.clientId, who.userId]);
    if (!row) return null;
    const mine = new Set((await all<{ id: string }>(c, "select id from logged_set where session_id = $1 and client_id = $2 and completed_at is not null and type <> 'warmup'", [id, who.clientId])).map((r) => r.id));
    const records: RecordEvent[] = mine.size ? recordEvents(await workingSets(c), await refs(who, c)).filter((e) => mine.has(e.record.setId)) : [];
    const earlier = await one(c, "select 1 from workout_session where status = 'finished' and id <> $1 and started_at < (select started_at from workout_session where id = $1) limit 1", [id]);
    const monday = mondayOf(row.day);
    const week = await all<DaySession>(c, `
      select id, to_char((started_at at time zone 'Europe/London')::date, 'YYYY-MM-DD') "day", to_char(finished_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') "finishedAt"
        from workout_session where status = 'finished' and finished_at is not null and (started_at at time zone 'Europe/London')::date between $1::date and $1::date + 6`, [monday]);
    const planned = await plannedPerWeek(who, c, who.clientId);
    // what they wrote on this workout, and on any lift while they were doing it
    const lifts = await all<{ body: string }>(c, "select body from client_exercise_note where updated_at >= (select started_at from workout_session where id = $1) and exercise_id in (select exercise_id from logged_set where session_id = $1)", [id]);
    return { ...row, records, sets: mine.size, first: !earlier, monday, planned, reached: weekGoalReached(week, planned, row.day), worry: needsRhys([row.notes, ...lifts.map((l) => l.body)]), open: await openWorry(c) };
  });
  if (!s) return;
  const lead = s.records[0];
  if (lead) await noteActivity(who, { kind: "pr", lift: lead.name, count: s.records.length }, id, now);
  if (s.worry) { await noteActivity(who, { kind: "flag_session" }, id, now); return; }
  // an old workout, an empty one, or a check-in that's waiting for Rhys: saved, and nothing sent
  if (s.open || !s.sets || s.day < addDays(today, -MAX_AGE_DAYS)) return;
  const hits: Hit[] = [];
  if (lead) hits.push({ trigger: "pb", ref: id, at: s.at });
  if (s.first) hits.push({ trigger: "first_workout", ref: "first", at: s.at });
  if (s.reached && s.monday === mondayOf(today)) hits.push({ trigger: "week_goal", ref: s.monday, at: s.reached });
  if (!hits.length) return;
  // one message per workout, so every kind shares the workout's key
  await send({ role: "coach", userId: s.coach }, who.clientId, `pr_congrats:${id}`, hits,
    { workout: s.workout, sessions: s.planned, ...(lead ? { lift: lead.name, ...pbFacts(lead.record) } : {}) }, s.records.length, now);
}

/** After a save finishes a habit day: this week's full days, counted from the day the milestone was switched on. */
export async function afterHabits(who: ClientWho, day: string, now = new Date()): Promise<void> {
  const today = londonDate(now), monday = mondayOf(day);
  if (monday !== mondayOf(today)) return;
  const coachId = await asUser(who, async (c) => (await openWorry(c)) ? null : (await one<{ id: string }>(c, "select coach_id id from client where id = $1 and user_id = $2 and status = 'active'", [who.clientId, who.userId]))?.id ?? null);
  if (!coachId) return;
  const coach: Who = { role: "coach", userId: coachId };
  const rule = (await asUser(coach, (c) => readRules(c, coachId))).find((r) => r.trigger === "habit_milestone")!;
  if (!rule.enabled || !rule.activeFrom) return;
  const start = londonDate(new Date(rule.activeFrom));
  const full = await asUser(who, (c) => habitDays(c, who.clientId, start > monday ? start : monday, today));
  if (full.length < rule.days || !full.includes(day)) return;
  await send(coach, who.clientId, `auto_habits:${who.clientId}:${monday}`, [{ trigger: "habit_milestone", ref: monday, at: now.toISOString() }], { days: rule.days }, 0, now);
}

/* ------------------------------ what's gone ------------------------------ */

export interface AutoSent { id: string; body: string; at: string; channel: "push" | "email" | "inbox"; read: boolean }
/** The automatic messages one client has had, for Rhys's page about them. */
export async function autoSentTo(coach: Who, clientId: string): Promise<AutoSent[]> {
  if (!isUuid(clientId)) return [];
  return asUser(coach, (c) => all<AutoSent>(c, `
    select id, body, to_char(sent_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') "at", channel, read_at is not null read
      from notification where client_id = $1 and kind = any($2::text[]) order by sent_at desc limit 12`, [clientId, AUTO_KINDS]));
}

export async function whatsappIsOn(coach: Who): Promise<boolean> {
  return asUser(coach, async (c) => Boolean(await one(c, "select 1 from coach_contact where coach_id = $1 and whatsapp_on and whatsapp is not null", [coach.userId])));
}
