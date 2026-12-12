import "server-only";
import { all, asUser, one, type Tx, type Who } from "../db";
import { isUuid } from "../crypto";
import { londonDate } from "../env";
import { habitsForMany } from "./questions";
import { coachNoteInTx, londonTime, sendCoachNote, type CoachNote } from "./reminders";
import { mergeForm, type QuestionTweak } from "@/domain/coaching/client-questions";
import type { CheckinTemplate, DailyQuestions, Question } from "@/domain/coaching/plans";
import { addDays } from "@/domain/coaching/roadmap";
import {
  cleanSettings, ladderStatus, moveReasons, picksFor, readSettings, scorable,
  type LadderFacts, type LadderSettings, type LadderStatus,
} from "@/domain/coaching/tier-ladder";

/**
 * Moving up, live. Rhys's rules are in tier_ladder_setting (coach only). Whether someone's ready is
 * worked out from their logs every time, as Rhys, through RLS, and never stored. Moves go through
 * ladder_move() in Postgres, one step at a time, and the trigger there logs every tier change.
 *
 * The daily check (ladderTick) runs from the reminders tick, once per client per London day: it
 * claims the day in tier_ladder_check, then each move is its own transaction that checks again,
 * moves, logs, and writes Rhys's note, which is sent once it's committed.
 */

const TZ = "Europe/London";
/** The daily check waits until the default quiet hours are over, so Rhys hears about moves in the morning. */
export const LADDER_FROM = "07:30";

/* ------------------------------ Rhys's settings ------------------------------ */

async function settingsIn(c: Tx, coachId: string): Promise<LadderSettings> {
  return readSettings(await one<{ enabled: boolean; rules: unknown }>(c, "select enabled, rules from tier_ladder_setting where coach_id = $1", [coachId]));
}

export interface LadderTier { id: string; name: string; daily: Question[]; checkin: Question[]; picks: { daily: string[]; checkin: string[] } }

/** Rhys's tiers in ladder order, each with the questions he could pick for adherence. */
async function tiersIn(c: Tx, settings: LadderSettings): Promise<LadderTier[]> {
  const rows = await all<{ id: string; name: string; daily: DailyQuestions | null; checkin: CheckinTemplate | null }>(c, `
    select t.id, t.name,
           (select v.body from daily_question_version v where v.tier_id = t.id and v.status = 'published') daily,
           (select v.body from checkin_template_version v where v.tier_id = t.id and v.status = 'published') checkin
      from coaching_tier t where t.archived_at is null order by t.sort, t.name, t.id::text`);
  return rows.map((r) => {
    const daily = (r.daily?.questions ?? []).filter(scorable);
    const checkin = (r.checkin?.sections ?? []).flatMap((s) => s.questions).filter(scorable);
    return { id: r.id, name: r.name, daily, checkin, picks: picksFor(settings, r.id, daily, checkin) };
  });
}

export async function ladderSettings(coach: Who): Promise<{ settings: LadderSettings; tiers: LadderTier[] }> {
  return asUser(coach, async (c) => {
    const settings = await settingsIn(c, coach.userId);
    return { settings, tiers: await tiersIn(c, settings) };
  });
}

export async function saveLadderSettings(coach: Who, input: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  if (coach.role !== "coach") return { ok: false, error: "Only Rhys can change these." };
  return asUser(coach, async (c) => {
    const tierIds = (await all<{ id: string }>(c, "select id from coaching_tier where archived_at is null")).map((r) => r.id);
    const s = cleanSettings(input, tierIds);
    if (!s) return { ok: false, error: "Those numbers don't look right. Each one's a whole number in its range." };
    await c.query(`insert into tier_ladder_setting (coach_id, enabled, rules, updated_at) values ($1, $2, $3, now())
      on conflict (coach_id) do update set enabled = excluded.enabled, rules = excluded.rules, updated_at = now()`,
      [coach.userId, s.on, JSON.stringify({ ...s.rules, picks: s.picks })]);
    return { ok: true as const };
  });
}

/* ------------------------------ the facts ------------------------------ */

interface ClientRow {
  id: string; name: string; fullName: string; status: string; joined: boolean; joinedOn: string | null; tierSince: string; understands: boolean;
  tierId: string | null; tierName: string | null; nextId: string | null; nextName: string | null; prevId: string | null; prevName: string | null; planned: number;
}
export interface LadderClient { row: ClientRow; facts: LadderFacts }

/** Everything the rules need, for some of Rhys's clients, in one transaction as Rhys. */
async function readFacts(c: Tx, today: string, ids: string[], settings: LadderSettings): Promise<LadderClient[]> {
  if (!ids.length) return [];
  const r = settings.rules;
  // far enough back for the longest window, and the check-in day before it
  const from = addDays(today, -7 * (Math.max(r.checkinsOf, r.sessionsWeeks, r.habitsWeeks, r.adherenceWeeks) + 2));
  const clients = await all<ClientRow>(c, `
    select cl.id, cl.preferred_name name, coalesce(cl.full_name, cl.preferred_name) "fullName", cl.status::text status, cl.user_id is not null joined,
           to_char(j.joined, 'YYYY-MM-DD') "joinedOn", to_char((cl.tier_since at time zone '${TZ}')::date, 'YYYY-MM-DD') "tierSince",
           cl.tier_understood_at is not null understands, cl.tier_id "tierId", t.name "tierName",
           nx.id "nextId", nx.name "nextName", pv.id "prevId", pv.name "prevName",
           least(7, coalesce(
             nullif((select d.days_per_week from nutrition_day_target d join nutrition_target_version v on v.id = d.version_id and v.status = 'published' where v.client_id = cl.id and d.day_type = 'training' limit 1), 0),
             (select count(*)::int from workout_template w join programme_version v on v.id = w.programme_version_id and v.status = 'published' join programme p on p.id = v.programme_id and p.active where p.client_id = cl.id)))::int planned
      from client cl
      left join coaching_tier t on t.id = cl.tier_id
      left join app_user u on u.id = cl.user_id
      cross join lateral (
        select (coalesce((select min(i.used_at) from client_invite i where i.client_id = cl.id), case when cl.user_id is not null then u.created_at end) at time zone '${TZ}')::date joined) j
      left join lateral (
        with ladder as (select x.id, x.name, row_number() over (order by x.sort, x.name, x.id::text) n from coaching_tier x where x.coach_id = cl.coach_id and x.archived_at is null)
        select b.id, b.name from ladder a join ladder b on b.n = a.n + 1 where a.id = cl.tier_id) nx on true
      left join lateral (
        with ladder as (select x.id, x.name, row_number() over (order by x.sort, x.name, x.id::text) n from coaching_tier x where x.coach_id = cl.coach_id and x.archived_at is null)
        select b.id, b.name from ladder a join ladder b on b.n = a.n - 1 where a.id = cl.tier_id) pv on true
     where cl.id = any($1::uuid[])`, [ids]);
  if (!clients.length) return [];
  const tiers = [...new Set(clients.map((x) => x.tierId).filter((x): x is string => !!x))];
  const group = <T extends { client_id: string }>(rows: T[]) => {
    const m = new Map<string, T[]>();
    for (const x of rows) (m.get(x.client_id) ?? m.set(x.client_id, []).get(x.client_id)!).push(x);
    return m;
  };

  const forms = new Map((await all<{ tier_id: string; checkin: CheckinTemplate | null; daily: DailyQuestions | null }>(c, `
    select t.id tier_id,
           (select v.body from checkin_template_version v where v.tier_id = t.id and v.status = 'published') checkin,
           (select v.body from daily_question_version v where v.tier_id = t.id and v.status = 'published') daily
      from coaching_tier t where t.id = any($1::uuid[])`, [tiers])).map((x) => [x.tier_id, x]));
  const habitPlans = await habitsForMany(c, ids);
  const sessions = group(await all<{ client_id: string; d: string }>(c, `
    select client_id, to_char((started_at at time zone '${TZ}')::date, 'YYYY-MM-DD') d from workout_session
     where status = 'finished' and client_id = any($1::uuid[]) and started_at >= $2::date - 1`, [ids, from]));
  const habits = group(await all<{ client_id: string; day: string; key: string }>(c, `
    select client_id, to_char(day, 'YYYY-MM-DD') "day", habit_key "key" from habit_log where done and client_id = any($1::uuid[]) and day >= $2`, [ids, from]));
  const checkins = group(await all<{ client_id: string; dueOn: string; sentOn: string; answers: Record<string, unknown> | null; template: CheckinTemplate; tweak: QuestionTweak | null }>(c, `
    select k.client_id, to_char(k.due_on, 'YYYY-MM-DD') "dueOn", to_char((k.submitted_at at time zone '${TZ}')::date, 'YYYY-MM-DD') "sentOn", k.answers, v.body template, k.tweak
      from checkin k join checkin_template_version v on v.id = k.template_version_id
     where k.status = 'submitted' and k.client_id = any($1::uuid[]) and k.due_on >= $2`, [ids, from]));
  const daily = group(await all<{ client_id: string; day: string; answers: Record<string, unknown>; body: DailyQuestions }>(c, `
    select a.client_id, to_char(a.day, 'YYYY-MM-DD') "day", a.answers, v.body
      from daily_answer a join daily_question_version v on v.id = a.version_id
     where a.client_id = any($1::uuid[]) and a.day >= $2`, [ids, from]));
  const food = group(await all<{ client_id: string; day: string; proteinG: number | null; carbsG: number | null; fatG: number | null }>(c, `
    select client_id, to_char(day, 'YYYY-MM-DD') "day", protein_g "proteinG", carbs_g "carbsG", fat_g "fatG" from nutrition_log
     where client_id = any($1::uuid[]) and day >= $2 and day < $3`, [ids, from, today]));
  const targets = group(await all<{ client_id: string; dayType: string; proteinG: number; carbsG: number; fatG: number; daysPerWeek: number }>(c, `
    select v.client_id, d.day_type "dayType", d.protein_g "proteinG", d.carbs_g "carbsG", d.fat_g "fatG", d.days_per_week "daysPerWeek"
      from nutrition_target_version v join nutrition_day_target d on d.version_id = v.id
     where v.status = 'published' and v.client_id = any($1::uuid[])`, [ids]));

  return clients.map((cl) => {
    const form = cl.tierId ? forms.get(cl.tierId) : undefined;
    const dailyQs = (form?.daily?.questions ?? []).filter(scorable);
    const checkinQs = (form?.checkin?.sections ?? []).flatMap((s) => s.questions).filter(scorable);
    const ts = targets.get(cl.id) ?? [];
    const t = (k: string) => { const x = ts.find((y) => y.dayType === k); return { proteinG: x?.proteinG ?? 0, carbsG: x?.carbsG ?? 0, fatG: x?.fatG ?? 0, daysPerWeek: x?.daysPerWeek ?? 0 }; };
    const facts: LadderFacts = {
      status: cl.status, joined: cl.joined, joinedOn: cl.joinedOn, tierSince: cl.tierSince,
      tier: cl.tierId ? { id: cl.tierId, name: cl.tierName ?? "" } : null,
      next: cl.nextId ? { id: cl.nextId, name: cl.nextName ?? "" } : null,
      understands: cl.understands, plannedPerWeek: cl.planned,
      sessionDates: (sessions.get(cl.id) ?? []).map((x) => x.d),
      habits: cl.tierId ? habitPlans.get(cl.id) ?? [] : [],
      habitDone: (habits.get(cl.id) ?? []).map(({ day, key }) => ({ day, key })),
      checkinDueDay: form?.checkin?.dueDay ?? null,
      // each check-in against the questions as they were asked: the form it was on, with Rhys's changes for them then
      checkins: (checkins.get(cl.id) ?? []).map((k) => ({ dueOn: k.dueOn, sentOn: k.sentOn, answers: k.answers, questions: mergeForm(k.template, k.tweak).sections.flatMap((s) => s.questions) })),
      daily: (daily.get(cl.id) ?? []).map((a) => ({ day: a.day, answers: a.answers, questions: a.body.questions })),
      picks: cl.tierId ? picksFor(settings, cl.tierId, dailyQs, checkinQs) : { daily: [], checkin: [] },
      food: (food.get(cl.id) ?? []).map(({ day, proteinG, carbsG, fatG }) => ({ day, proteinG, carbsG, fatG })),
      targets: ts.length ? { training: t("training"), rest: t("rest") } : null,
    };
    return { row: cl, facts };
  });
}

/* ------------------------------ one client, on Rhys's side ------------------------------ */

export interface TierMove { id: string; fromName: string | null; toName: string; direction: "up" | "down" | "set"; how: "auto" | "coach"; at: string; reasons: string[] }

export interface ClientLadder {
  on: boolean;
  tier: { id: string; name: string } | null;
  next: { id: string; name: string } | null;
  prev: { id: string; name: string } | null;
  /** London date they reached this tier */
  since: string;
  understands: boolean;
  status: LadderStatus;
  moves: TierMove[];
}

export async function clientLadder(coach: Who, clientId: string, today = londonDate()): Promise<ClientLadder | null> {
  if (coach.role !== "coach" || !isUuid(clientId)) return null;
  return asUser(coach, async (c) => {
    const settings = await settingsIn(c, coach.userId);
    const [x] = await readFacts(c, today, [clientId], settings);
    if (!x) return null;
    const moves = await all<TierMove>(c, `
      select m.id, f.name "fromName", m.to_tier_name "toName", m.direction, m.how, to_char(m.moved_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') "at",
             array(select jsonb_array_elements_text(m.reasons)) reasons
        from client_tier_move m left join coaching_tier f on f.id = m.from_tier_id
       where m.client_id = $1 order by m.moved_at desc limit 6`, [clientId]);
    return {
      on: settings.on, tier: x.facts.tier, next: x.facts.next, prev: x.row.prevId ? { id: x.row.prevId, name: x.row.prevName ?? "" } : null,
      since: x.row.tierSince, understands: x.row.understands, status: ladderStatus(x.facts, settings, today), moves,
    };
  });
}

/** Rhys's "Understands this level" tick. It comes off by itself when their tier changes. */
export async function setUnderstands(coach: Who, clientId: string, on: boolean): Promise<{ ok: boolean }> {
  if (coach.role !== "coach" || !isUuid(clientId)) return { ok: false };
  return asUser(coach, async (c) => {
    const r = await one<{ id: string }>(c, "update client set tier_understood_at = case when $2 then coalesce(tier_understood_at, now()) end where id = $1 returning id", [clientId, !!on]);
    return { ok: !!r };
  });
}

/** Move up or Move down on their page: one step, logged as Rhys's, with the rule lines as they stood. */
export async function moveTier(coach: Who, clientId: string, dir: 1 | -1, today = londonDate()): Promise<{ ok: true; tier: string } | { ok: false; error: string }> {
  if (coach.role !== "coach" || !isUuid(clientId) || (dir !== 1 && dir !== -1)) return { ok: false, error: "That didn't go." };
  return asUser(coach, async (c) => {
    const settings = await settingsIn(c, coach.userId);
    const [x] = await readFacts(c, today, [clientId], settings);
    if (!x?.facts.tier) return { ok: false, error: "Put them on a tier first." };
    const reasons = moveReasons(ladderStatus(x.facts, settings, today));
    const to = await one<{ id: string | null }>(c, "select ladder_move($1, $2, $3, 'coach', $4) id", [clientId, x.facts.tier.id, dir, JSON.stringify(reasons)]);
    if (!to?.id) return { ok: false, error: dir === 1 ? "They're on the top tier." : "They're on the first tier." };
    const name = await one<{ name: string }>(c, "select name from coaching_tier where id = $1", [to.id]);
    return { ok: true as const, tier: name?.name ?? "" };
  });
}

/* ------------------------------ the daily check ------------------------------ */

/**
 * Once a London day per client, from LADDER_FROM: anyone who's ready moves up one tier, and Rhys
 * gets a note. Each move is its own transaction that checks everything again first.
 */
export async function ladderTick(coach: Who, now = new Date()): Promise<{ checked: number; moved: number }> {
  if (coach.role !== "coach" || londonTime(now) < LADDER_FROM) return { checked: 0, moved: 0 };
  const today = londonDate(now);
  const { ready, checked } = await asUser(coach, async (c) => {
    const settings = await settingsIn(c, coach.userId);
    if (!settings.on) return { ready: [] as string[], checked: 0 };
    // claim today for everyone who could move: joined, not paused or archived, on a tier, ticked
    const claimed = (await all<{ client_id: string }>(c, `
      insert into tier_ladder_check (client_id, coach_id, checked_on)
      select cl.id, cl.coach_id, $1::date from client cl
       where cl.user_id is not null and cl.status in ('active', 'onboarding') and cl.tier_id is not null and cl.tier_understood_at is not null
      on conflict (client_id) do update set checked_on = excluded.checked_on where tier_ladder_check.checked_on < excluded.checked_on
      returning client_id`, [today])).map((r) => r.client_id);
    const list = await readFacts(c, today, claimed, settings);
    return { ready: list.filter((x) => ladderStatus(x.facts, settings, today).ready).map((x) => x.row.id), checked: claimed.length };
  });
  let moved = 0;
  for (const id of ready) {
    let note: CoachNote | null = null;
    try {
      note = await asUser(coach, async (c) => {
        const settings = await settingsIn(c, coach.userId);
        const [x] = await readFacts(c, today, [id], settings);
        if (!x?.facts.tier || !x.facts.next) return null;
        const status = ladderStatus(x.facts, settings, today);
        if (!status.ready) return null;
        const to = await one<{ id: string | null }>(c, "select ladder_move($1, $2, 1, 'auto', $3) id", [id, x.facts.tier.id, JSON.stringify(moveReasons(status))]);
        if (!to?.id) return null;
        moved++;
        return coachNoteInTx(c, coach.userId, id, { kind: "moved_up", name: x.row.name, tier: x.facts.next.name }, today, now);
      });
    } catch (e) {
      // a second tick racing this one hits the once-a-day index: nothing moved twice
      console.error("ladder move failed", e instanceof Error ? e.message : e);
    }
    if (note) await sendCoachNote(coach.userId, note).catch((e) => console.error("ladder note failed", e instanceof Error ? e.message : e));
  }
  return { checked, moved };
}

/* ------------------------------ Today ------------------------------ */

export interface MovedUp { id: string; clientId: string; name: string; tier: string; on: string }

/** Rhys's Today: who's moved up on their own since he last tapped "Got it". */
export async function movedUpForRhys(c: Tx): Promise<MovedUp[]> {
  return all<MovedUp>(c, `
    select m.id, m.client_id "clientId", coalesce(cl.full_name, cl.preferred_name) name, m.to_tier_name tier, to_char(m.moved_on, 'YYYY-MM-DD') "on"
      from client_tier_move m join client cl on cl.id = m.client_id
     where m.how = 'auto' and m.coach_seen_at is null and cl.status <> 'archived'
     order by m.moved_at`);
}

export async function seenMovesUp(coach: Who, ids: string[]): Promise<{ ok: boolean }> {
  const list = ids.filter(isUuid).slice(0, 200);
  if (coach.role !== "coach" || !list.length) return { ok: false };
  return asUser(coach, async (c) => {
    await c.query("update client_tier_move set coach_seen_at = now() where id = any($1::uuid[]) and coach_seen_at is null", [list]);
    return { ok: true };
  });
}

/** The client's one line on Today: their latest move up they haven't seen, from the last 30 days. */
export async function myMoveUp(who: Who & { clientId: string }): Promise<{ id: string; tier: string } | null> {
  if (who.role !== "client") return null;
  return asUser(who, (c) => one<{ id: string; tier: string }>(c, `
    select id, to_tier_name tier from client_tier_move
     where client_id = $1 and direction = 'up' and client_seen_at is null and moved_at > now() - interval '30 days'
     order by moved_at desc limit 1`, [who.clientId]));
}

/** Once they've seen it, it doesn't show again. Older unseen moves go with it. */
export async function seeMyMove(who: Who & { clientId: string }, id: string): Promise<{ ok: boolean }> {
  if (who.role !== "client" || !isUuid(id)) return { ok: false };
  return asUser(who, async (c) => {
    await c.query("update client_tier_move set client_seen_at = now() where client_id = $1 and client_seen_at is null and moved_at <= (select moved_at from client_tier_move where id = $2)", [who.clientId, id]);
    return { ok: true };
  });
}
