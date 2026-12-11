import "server-only";
import { all, asUser, one, type Tx, type Who } from "../db";
import { isUuid } from "../crypto";
import { londonDate } from "../env";
import type { CheckinTemplate } from "@/domain/coaching/plans";
import { habitsForMany } from "./questions";
import { addDays } from "@/domain/coaching/roadmap";
import { atRiskList, snoozeUntil, type RadarFacts, type RiskRow } from "@/domain/coaching/radar";
import { dismissUntil, PATTERN_KEY_RE, spotPatterns, type Pattern, type PatternFacts } from "@/domain/coaching/patterns";

/**
 * "At risk" and "Patterns" on Rhys's Today. Read as Rhys through asUser (RLS), worked out fresh
 * each time, never stored. The only rows kept are Rhys's "Spoke to them" snoozes and "Got it"s.
 * Never reads bodyweight or food: body_metric is read for sleep and steps only.
 */

export interface ClientPatterns { clientId: string; name: string; /** Rhys's label for them */ fullName?: string; patterns: Pattern[] }
export interface Watch { risk: RiskRow[]; patterns: ClientPatterns[] }

const TZ = "Europe/London";
/** how far back the logs go: 12 weeks for the check-in charts, 8 for steps */
const WEEKS_BACK = 13;

interface Row {
  id: string; name: string; fullName: string; status: string; joined: boolean; tier_id: string | null; startOn: string; lastSeenOn: string | null;
  planned: number; snoozedUntil: string | null; trainingDays: number[] | null;
}

/** `riskOnly` skips what only Patterns needs (sleep, steps, "Got it"s), for the count in Rhys's rail. */
async function readAll(c: Tx, today: string, riskOnly = false): Promise<{ radar: RadarFacts[]; patterns: PatternFacts[] }> {
  const from = addDays(today, -WEEKS_BACK * 7);
  const clients = await all<Row>(c, `
    select cl.id, cl.preferred_name name, coalesce(cl.full_name, cl.preferred_name) "fullName", cl.status::text status, cl.user_id is not null joined, cl.tier_id,
           to_char(greatest(coalesce(cl.started_on, (cl.created_at at time zone '${TZ}')::date),
                            coalesce(((select max(i.used_at) from client_invite i where i.client_id = cl.id) at time zone '${TZ}')::date, (cl.created_at at time zone '${TZ}')::date)), 'YYYY-MM-DD') "startOn",
           to_char((cl.last_seen_at at time zone '${TZ}')::date, 'YYYY-MM-DD') "lastSeenOn",
           least(7, coalesce(
             nullif((select d.days_per_week from nutrition_day_target d join nutrition_target_version v on v.id = d.version_id and v.status = 'published' where v.client_id = cl.id and d.day_type = 'training' limit 1), 0),
             (select count(*)::int from workout_template t join programme_version v on v.id = t.programme_version_id and v.status = 'published' join programme p on p.id = v.programme_id and p.active where p.client_id = cl.id)))::int planned,
           (select to_char(s.until, 'YYYY-MM-DD') from radar_snooze s where s.client_id = cl.id) "snoozedUntil",
           (select n.training_days from notification_pref n where n.client_id = cl.id) "trainingDays"
      from client cl
     where cl.status in ('active', 'onboarding') and cl.user_id is not null
     order by cl.preferred_name`);
  if (!clients.length) return { radar: [], patterns: [] };
  const ids = clients.map((x) => x.id);
  const tiers = [...new Set(clients.map((x) => x.tier_id).filter((x): x is string => !!x))];

  // each client's own habits: their tier's list with Rhys's changes for them
  const habitPlans = await habitsForMany(c, ids);
  const forms = new Map((await all<{ tier_id: string; body: CheckinTemplate }>(c,
    "select tier_id, body from checkin_template_version where status = 'published' and tier_id = any($1::uuid[])", [tiers])).map((r) => [r.tier_id, r.body]));
  const group = <T extends { client_id: string }>(rows: T[]) => {
    const m = new Map<string, T[]>();
    for (const r of rows) (m.get(r.client_id) ?? m.set(r.client_id, []).get(r.client_id)!).push(r);
    return m;
  };
  const sessions = group(await all<{ client_id: string; d: string }>(c, `
    select client_id, to_char((started_at at time zone '${TZ}')::date, 'YYYY-MM-DD') d from workout_session
     where status = 'finished' and client_id = any($1::uuid[]) and started_at >= $2::date - 1`, [ids, from]));
  const habits = group(await all<{ client_id: string; day: string; key: string }>(c, `
    select client_id, to_char(day, 'YYYY-MM-DD') "day", habit_key "key" from habit_log where done and client_id = any($1::uuid[]) and day >= $2`, [ids, from]));
  const checkins = group(await all<{ client_id: string; id: string; dueOn: string; sentOn: string; answers: Record<string, unknown> | null; template: CheckinTemplate }>(c, `
    select k.client_id, k.id, to_char(k.due_on, 'YYYY-MM-DD') "dueOn", to_char((k.submitted_at at time zone '${TZ}')::date, 'YYYY-MM-DD') "sentOn", k.answers, v.body template
      from checkin k join checkin_template_version v on v.id = k.template_version_id
     where k.status = 'submitted' and k.client_id = any($1::uuid[]) and k.due_on >= $2`, [ids, from]));
  const cancels = group(await all<{ client_id: string; d: string }>(c, `
    select client_id, to_char((cancelled_at at time zone '${TZ}')::date, 'YYYY-MM-DD') d from booking
     where status = 'cancelled' and cancelled_by = 'client' and cancelled_at >= $2::date - 31 and client_id = any($1::uuid[])`, [ids, today]));
  // sleep and steps only: never weight
  const body = group(riskOnly ? [] : await all<{ client_id: string; day: string; sleep: number | null; steps: number | null }>(c, `
    select client_id, to_char(day, 'YYYY-MM-DD') "day", sleep_hours::float8 sleep, steps from body_metric
     where client_id = any($1::uuid[]) and day >= $2 and (sleep_hours is not null or steps is not null)`, [ids, from]));
  const dismissed = group(riskOnly ? [] : await all<{ client_id: string; key: string; until: string }>(c, `
    select client_id, pattern_key "key", to_char(until, 'YYYY-MM-DD') until from pattern_dismissal where client_id = any($1::uuid[]) and until >= $2`, [ids, today]));

  const radar: RadarFacts[] = [];
  const patterns: PatternFacts[] = [];
  for (const cl of clients) {
    const sessionDates = (sessions.get(cl.id) ?? []).map((r) => r.d);
    const habitDone = (habits.get(cl.id) ?? []).map(({ day, key }) => ({ day, key }));
    const hb = cl.tier_id ? habitPlans.get(cl.id) ?? [] : [];
    const form = cl.tier_id ? forms.get(cl.tier_id) ?? null : null;
    const ks = checkins.get(cl.id) ?? [];
    const b = body.get(cl.id) ?? [];
    radar.push({
      id: cl.id, name: cl.name, fullName: cl.fullName, status: cl.status, joined: cl.joined, startOn: cl.startOn, lastSeenOn: cl.lastSeenOn,
      plannedPerWeek: cl.planned, sessionDates, habits: hb, habitDone,
      checkinDueDay: form?.dueDay ?? null, questions: form ? form.sections.flatMap((s) => s.questions) : [],
      checkins: ks.map((k) => ({ dueOn: k.dueOn, sentOn: k.sentOn, answers: k.answers })),
      cancelledOn: (cancels.get(cl.id) ?? []).map((r) => r.d), snoozedUntil: cl.snoozedUntil,
    });
    patterns.push({
      id: cl.id, name: cl.name, startOn: cl.startOn, plannedPerWeek: cl.planned, trainingDays: cl.trainingDays ?? [], sessionDates,
      habits: hb, habitDone, checkins: ks.map(({ id, dueOn, sentOn, answers, template }) => ({ id, dueOn, sentOn, answers, template })),
      sleep: b.filter((r) => r.sleep != null).map((r) => ({ day: r.day, hours: r.sleep! })),
      steps: b.filter((r) => r.steps != null).map((r) => ({ day: r.day, steps: r.steps! })),
      dismissed: Object.fromEntries((dismissed.get(cl.id) ?? []).map((r) => [r.key, r.until])),
    });
  }
  return { radar, patterns };
}

/** Who's at risk, and the patterns for everyone else on their own. One person never shows twice. */
export async function watchBoard(coach: Who, today = londonDate()): Promise<Watch> {
  if (coach.role !== "coach") return { risk: [], patterns: [] };
  return asUser(coach, async (c) => {
    const f = await readAll(c, today);
    const full = new Map(f.radar.map((r) => [r.id, r.fullName]));
    const risk = atRiskList(f.radar, today).map((r) => ({ ...r, fullName: full.get(r.clientId) ?? r.name }));
    const signals = new Map(risk.map((r) => [r.clientId, new Set(r.signals.map((s) => s.id))]));
    const patterns: ClientPatterns[] = [];
    for (const p of f.patterns) {
      // skip the first two weeks, as the radar does
      if (f.radar.find((r) => r.id === p.id)!.startOn > addDays(today, -14)) continue;
      const sig = signals.get(p.id);
      const list = spotPatterns(p, today).filter((x) => !(sig && x.overlaps && sig.has(x.overlaps)));
      if (list.length) patterns.push({ clientId: p.id, name: p.name, fullName: full.get(p.id) ?? p.name, patterns: list });
    }
    return { risk, patterns };
  });
}

/** Just who's at risk, in a transaction Rhys already has open (the count in his rail). */
export async function riskList(c: Tx, today = londonDate()): Promise<RiskRow[]> {
  return atRiskList((await readAll(c, today, true)).radar, today);
}

/** "Spoke to them": off the At risk list for 14 days. Only the snooze is stored. */
export async function snoozeRisk(coach: Who, clientId: string, today = londonDate()): Promise<{ ok: boolean }> {
  if (coach.role !== "coach" || !isUuid(clientId)) return { ok: false };
  return asUser(coach, async (c) => {
    const r = await one<{ client_id: string }>(c, `
      insert into radar_snooze (client_id, coach_id, until) select id, $2, $3 from client where id = $1
      on conflict (client_id) do update set until = excluded.until, coach_id = excluded.coach_id, created_at = now() returning client_id`, [clientId, coach.userId, snoozeUntil(today)]);
    return { ok: !!r };
  });
}

/** Undo for "Spoke to them": the client can show on At risk again straight away. Same RLS. */
export async function unsnoozeRisk(coach: Who, clientId: string): Promise<{ ok: boolean }> {
  if (coach.role !== "coach" || !isUuid(clientId)) return { ok: false };
  return asUser(coach, async (c) => {
    const r = await one<{ client_id: string }>(c, `delete from radar_snooze where client_id = $1 returning client_id`, [clientId]);
    return { ok: !!r };
  });
}

/** Undo for "Got it": the pattern can show again. Same RLS. */
export async function undismissPattern(coach: Who, clientId: string, key: string): Promise<{ ok: boolean }> {
  if (coach.role !== "coach" || !isUuid(clientId) || !PATTERN_KEY_RE.test(key)) return { ok: false };
  return asUser(coach, async (c) => {
    const r = await one<{ client_id: string }>(c, `delete from pattern_dismissal where client_id = $1 and pattern_key = $2 returning client_id`, [clientId, key]);
    return { ok: !!r };
  });
}

/** "Got it": hides one pattern for one client for 21 days. */
export async function dismissPattern(coach: Who, clientId: string, key: string, today = londonDate()): Promise<{ ok: boolean }> {
  if (coach.role !== "coach" || !isUuid(clientId) || !PATTERN_KEY_RE.test(key)) return { ok: false };
  return asUser(coach, async (c) => {
    const r = await one<{ client_id: string }>(c, `
      insert into pattern_dismissal (client_id, coach_id, pattern_key, until) select id, $2, $3, $4 from client where id = $1
      on conflict (client_id, pattern_key) do update set until = excluded.until, created_at = now() returning client_id`, [clientId, coach.userId, key, dismissUntil(today)]);
    return { ok: !!r };
  });
}
