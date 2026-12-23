import "server-only";
import { all, asUser, one, type Tx, type Who } from "../db";
import { isUuid } from "../crypto";
import { londonDate } from "../env";
import { habitsForMany } from "./questions";
import { atRiskList, isMoodQuestion, type RiskRow } from "@/domain/coaching/radar";
import type { CheckinTemplate, HabitDef, Question } from "@/domain/coaching/plans";
import { addDays } from "@/domain/coaching/roadmap";
import {
  adherence, adherenceBuckets, averageChurn, CHART_MONTHS, checkinStats, clientAdherence, COHORT_MONTHS, cohorts, inRange,
  invites, lastFullWeeks, lastMonths, liftsUp, monthly, monthsOf, movement, moneyEstimate, pauseOutcomes, pausedRanges,
  PERIOD_MONTHS, PERIOD_WEEKS, periodRanges, radarFactsNow, replyTrend, riskByWeek, stintsOf, tenure, toCsv,
  type AdherenceClient, type AdherenceStats, type CheckinClient, type CheckinStats, type ClientFacts, type ClientStatus, type CohortRow,
  type InviteStats, type MoneyEstimate, type MonthRow, type Movement, type PauseOutcomes, type Period, type Range, type RiskHistoryClient,
  type StatusEvent, type Stint, type Tenure, type WeekPoint,
} from "@/domain/business/insights";

/**
 * Numbers (/rhys/insights): read as Rhys through asUser in one transaction, so RLS only ever shows
 * Rhys's own clients, and worked out fresh each time. Nothing here is stored except the tier prices
 * Rhys types in. Never reads bodyweight, photos or what anyone ate (food is counted as days logged,
 * nothing more). The sums are in src/domain/business/insights.ts; this only reads the rows, mostly
 * already counted per week by Postgres so the page stays quick with years of logs.
 */

const TZ = "Europe/London";
const day = (col: string) => `to_char((${col} at time zone '${TZ}')::date, 'YYYY-MM-DD')`;
const iso = (col: string) => `to_char(${col}, 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;

export interface Insights {
  today: string;
  period: Period;
  range: { now: Range; before: Range };
  clients: {
    active: number; paused: number; invited: number;
    /** on the books when the period began */
    onBooksAtStart: number;
    now: Movement; before: Movement;
    invites: { now: InviteStats; before: InviteStats };
  };
  months: MonthRow[];
  churn: { avgNow: number | null; avgBefore: number | null; months: number };
  cohorts: CohortRow[];
  tenure: { current: Tenure; left: Tenure };
  pauses: PauseOutcomes;
  checkins: {
    now: CheckinStats; before: CheckinStats;
    waiting: number; oldest: { clientId: string; name: string; hours: number } | null;
    trend: WeekPoint[];
  };
  results: {
    now: AdherenceStats; before: AdherenceStats;
    buckets: { label: string; n: number }[];
    lifts: { now: { up: number; of: number; pct: number | null }; before: { up: number; of: number; pct: number | null } };
    /** over the last `monthsN` full months, and the same before */
    prs: { now: number; before: number; months: { month: string; n: number }[]; monthsN: number };
    goals: { now: number; before: number; open: number };
  };
  risk: { now: RiskRow[]; trend: WeekPoint[] };
  winback: { contacted: number; cameBack: number; backNow: number };
  proof: { testimonials: [number, number]; reviews: [number, number]; teamWins: [number, number] };
  money: { tiers: { id: string; name: string; pence: number | null; active: number }[]; estimate: MoneyEstimate };
}

interface ClientRow extends ClientFacts { pausedOn: string | null; lastSeenOn: string | null; planned: number; hasTargets: boolean; fullName: string | null }

async function readClients(c: Tx, today: string): Promise<ClientRow[]> {
  return all<ClientRow>(c, `
    select cl.id, cl.preferred_name name, cl.full_name "fullName", cl.status::text status, cl.tier_id "tierId",
           to_char(coalesce(cl.started_on, j.joined), 'YYYY-MM-DD') "startOn", to_char(j.joined, 'YYYY-MM-DD') "joinedOn",
           to_char(j.invited, 'YYYY-MM-DD') "invitedOn",
           to_char(case when cl.status = 'archived' then cl.ended_on
                        when sm.status in ('ending', 'ended') and sm.ends_on <= $1::date then sm.ends_on
                        -- notice given in the app with no Stripe subscription behind it
                        else (select n.ends_on from client_notice n where n.client_id = cl.id and n.withdrawn_at is null and n.ends_on <= $1::date
                               order by n.given_at desc limit 1) end, 'YYYY-MM-DD') "endedOn",
           ${day("cl.paused_at")} "pausedOn", ${day("cl.last_seen_at")} "lastSeenOn",
           least(7, coalesce(
             nullif((select d.days_per_week from nutrition_day_target d join nutrition_target_version v on v.id = d.version_id and v.status = 'published' where v.client_id = cl.id and d.day_type = 'training' limit 1), 0),
             (select count(*)::int from workout_template t join programme_version v on v.id = t.programme_version_id and v.status = 'published' join programme p on p.id = v.programme_id and p.active where p.client_id = cl.id)))::int planned,
           exists (select 1 from nutrition_target_version v where v.client_id = cl.id and v.status = 'published') "hasTargets"
      from client cl
      left join app_user u on u.id = cl.user_id
      left join subscription_mirror sm on sm.client_id = cl.id
      cross join lateral (
        select (coalesce((select min(i.used_at) from client_invite i where i.client_id = cl.id), case when cl.user_id is not null then u.created_at end) at time zone '${TZ}')::date joined,
               ((select min(i.created_at) from client_invite i where i.client_id = cl.id) at time zone '${TZ}')::date invited) j
     order by cl.preferred_name`, [today]);
}

/** Everything on Numbers for one period, in one transaction as Rhys. */
export async function insights(coach: Who, period: Period, today = londonDate()): Promise<Insights> {
  if (coach.role !== "coach") throw new Error("Numbers are for Rhys only");
  return asUser(coach, (c) => build(c, period, today));
}
async function build(c: Tx, period: Period, today: string): Promise<Insights> {
  const range = periodRanges(period, today);
  const chartWeeks = lastFullWeeks(today, PERIOD_WEEKS[period]);
  const chartMonths = lastMonths(today, CHART_MONTHS);
  // logs are read from here: the period before, and 8 weeks ahead of the first week the risk chart replays
  const since = [range.before.from, addDays(chartWeeks[0]!, -56)].sort()[0]!;

  const clients = await readClients(c, today);
  const events = (await all<StatusEvent & { on: string }>(c, `
    select client_id "clientId", from_status::text "from", to_status::text "to", ${day("at")} "on", backfilled from client_status_change order by at, id`));
  const stintMap = new Map<string, Stint[]>(clients.map((cl) => [cl.id, stintsOf(cl, events)]));
  const stints = [...stintMap.values()];
  const paused = new Map(clients.map((cl) => [cl.id, pausedRanges(cl.id, events, cl.status === "paused" ? cl.pausedOn : null, today)]));

  // the people whose logs count: joined and on the books at some point in the window
  const inWindow = clients.filter((cl) => cl.joinedOn && stintMap.get(cl.id)!.some((s) => s.from <= today && (s.to === null || s.to >= since)));
  const ids = inWindow.map((cl) => cl.id);

  const forms = new Map((await all<{ tier_id: string; body: CheckinTemplate }>(c,
    "select tier_id, body from checkin_template_version where status = 'published'")).map((r) => [r.tier_id, r.body]));
  const questionsOf = (tierId: string | null): Question[] => (tierId ? forms.get(tierId)?.sections.flatMap((s) => s.questions) ?? [] : []);
  const moodIds = [...new Set([...forms.values()].flatMap((f) => f.sections.flatMap((s) => s.questions)).filter(isMoodQuestion).map((q) => q.id))];
  const habits = await habitsForMany(c, ids);

  const group = <T extends { client_id: string }>(rows: T[]) => {
    const m = new Map<string, T[]>();
    for (const r of rows) (m.get(r.client_id) ?? m.set(r.client_id, []).get(r.client_id)!).push(r);
    return m;
  };
  const weekly = (rows: { client_id: string; w: string; n: number }[]) => {
    const m = new Map<string, Record<string, number>>();
    for (const r of rows) (m.get(r.client_id) ?? m.set(r.client_id, {}).get(r.client_id)!)[r.w] = r.n;
    return m;
  };

  // counted per week by Postgres, in a coach-only function (see 0029_insights.sql for why not row by row)
  const sessions = new Map<string, Record<string, number>>(), ticks = new Map<string, Record<string, number>>(), food = new Map<string, Record<string, number>>();
  const put = (m: Map<string, Record<string, number>>, id: string, k: string, n: number) => { (m.get(id) ?? m.set(id, {}).get(id)!)[k] = n; };
  for (const r of await all<{ client_id: string; kind: "s" | "h" | "f"; w: string; k: string | null; n: number }>(c, "select * from insights_weekly($1::date)", [since])) {
    if (r.kind === "s") put(sessions, r.client_id, r.w, r.n);
    else if (r.kind === "h") put(ticks, r.client_id, `${r.w}|${r.k}`, r.n);
    else put(food, r.client_id, r.w, r.n);
  }
  const checkins = group(await all<{ client_id: string; dueOn: string; sentOn: string; submittedAt: string; repliedAt: string | null; loom: boolean; numbers: boolean; photos: boolean; answers: Record<string, unknown> | null }>(c, `
    select client_id, due_on "dueOn", sent_on "sentOn", submitted_at "submittedAt", replied_at "repliedAt", loom, numbers, photos, answers
      from insights_checkins($1::date, $2::text[])`, [since, moodIds]));
  const cancels = group(await all<{ client_id: string; d: string }>(c, `
    select client_id, ${day("cancelled_at")} d from booking
     where status = 'cancelled' and cancelled_by = 'client' and cancelled_at >= $1::date - 31 and client_id = any($2::uuid[])`, [since, ids]));

  /* ---------- clients and growth ---------- */
  const count = (st: ClientStatus[]) => clients.filter((cl) => st.includes(cl.status)).length;
  const months = monthly(stints, chartMonths, today);
  const churnMonths = PERIOD_MONTHS[period];
  const fullMonths = lastMonths(today, 1 + churnMonths * 2).slice(0, -1); // up to last month
  const allMonths = monthly(stints, fullMonths, today);

  /* ---------- check-ins ---------- */
  const radarStart = (cl: ClientRow) => (cl.startOn && cl.joinedOn ? (cl.startOn > cl.joinedOn ? cl.startOn : cl.joinedOn) : null);
  const checkinClients: CheckinClient[] = inWindow.map((cl) => ({
    clientId: cl.id, dueDay: cl.tierId ? forms.get(cl.tierId)?.dueDay ?? null : null, startOn: radarStart(cl), endedOn: lastEnd(stintMap.get(cl.id)!),
    paused: paused.get(cl.id)!,
    checkins: (checkins.get(cl.id) ?? []).map((k) => ({ dueOn: k.dueOn, sentOn: k.sentOn, submittedAt: k.submittedAt, repliedAt: k.repliedAt, extras: { loom: k.loom, numbers: k.numbers, photos: k.photos }, answers: k.answers })),
  }));
  const waitingRows = await all<{ client_id: string; name: string; submitted_at: string }>(c, `
    select k.client_id, cl.preferred_name name, ${iso("k.submitted_at")} submitted_at
      from checkin k join client cl on cl.id = k.client_id
     where k.status = 'submitted' and k.coach_reply is null and k.reviewed_at is null and cl.status <> 'archived' order by k.submitted_at`);
  const oldest = waitingRows[0] ? { clientId: waitingRows[0].client_id, name: waitingRows[0].name, hours: Math.max(0, Math.round((Date.now() - Date.parse(waitingRows[0].submitted_at)) / 3_600_000)) } : null;

  /* ---------- results ---------- */
  const adherenceClients: AdherenceClient[] = inWindow.map((cl) => ({
    clientId: cl.id, startOn: cl.startOn, endedOn: lastEnd(stintMap.get(cl.id)!), paused: paused.get(cl.id)!, planned: cl.planned,
    sessions: sessions.get(cl.id) ?? {}, habits: habits.get(cl.id) ?? [], ticks: ticks.get(cl.id) ?? {}, hasTargets: cl.hasTargets, foodDays: food.get(cl.id) ?? {},
  }));
  const rowsNow = adherenceClients.map((f) => clientAdherence(f, range.now, today));
  const rowsBefore = adherenceClients.map((f) => clientAdherence(f, range.before, today));

  // lifts going up and PRs per month, from one pass over the sets (see insights_sets)
  const prMonthsN = PERIOD_MONTHS[period];
  const prMonths = lastMonths(today, Math.max(CHART_MONTHS, 1 + prMonthsN * 2));
  const setRows = await all<{ client_id: string | null; mo: string | null; up0: number; of0: number; up1: number; of1: number; prs: number }>(c,
    "select * from insights_sets($1::date, $2::date)", [`${prMonths[0]}-01`, today]);
  const lifts = setRows.filter((r) => r.client_id);
  const prRows = setRows.filter((r) => r.mo).map((r) => ({ mo: r.mo!, n: r.prs }));
  const prOf = (ms: string[]) => ms.reduce((n, m) => n + (prRows.find((r) => r.mo === m)?.n ?? 0), 0);
  const fullPrMonths = prMonths.slice(0, -1);

  // lift goals hit: the first working set at the weight for the reps, on or after the day it was agreed
  const goals = await all<{ hit: string | null }>(c, "select hit from insights_goal_hits()");

  /* ---------- risk ---------- */
  const riskClients: RiskHistoryClient[] = inWindow.map((cl) => ({
    clientId: cl.id, name: cl.name, startOn: radarStart(cl), joinedOn: cl.joinedOn, stints: stintMap.get(cl.id)!, paused: paused.get(cl.id)!,
    plannedPerWeek: cl.planned, sessions: sessions.get(cl.id) ?? {}, habits: (habits.get(cl.id) ?? []) as HabitDef[], ticks: ticks.get(cl.id) ?? {},
    checkinDueDay: cl.tierId ? forms.get(cl.tierId)?.dueDay ?? null : null, questions: questionsOf(cl.tierId),
    checkins: (checkins.get(cl.id) ?? []).map((k) => ({ dueOn: k.dueOn, sentOn: k.sentOn, answers: k.answers })),
    cancelledOn: (cancels.get(cl.id) ?? []).map((x) => x.d),
  }));
  // each Monday after a full week: the radar looks at full weeks, so this is the day it would have judged
  const snoozes = new Map((await all<{ client_id: string; until: string }>(c, "select client_id, to_char(until, 'YYYY-MM-DD') until from radar_snooze")).map((r) => [r.client_id, r.until]));
  const byId = new Map(clients.map((cl) => [cl.id, cl]));
  const riskNow = atRiskList(riskClients.filter((f) => ["active", "onboarding"].includes(byId.get(f.clientId)!.status)).map((f) => radarFactsNow(f, { status: byId.get(f.clientId)!.status, lastSeenOn: byId.get(f.clientId)!.lastSeenOn, snoozedUntil: snoozes.get(f.clientId) ?? null }, today)), today);

  /* ---------- win-back, proof, money ---------- */
  const contacts = await all<{ client_id: string; on: string }>(c, "select client_id, to_char(contacted_on, 'YYYY-MM-DD') \"on\" from winback_note where contacted_on is not null");
  const contactedNow = contacts.filter((x) => inRange(x.on, range.now));
  const cameBack = contacts.filter((x) => (stintMap.get(x.client_id) ?? []).some((s) => s.returning && s.from >= x.on)).length;

  const asks = await all<{ kind: string; asked: string; answered: string | null; use: string | null; withdrawn: boolean }>(c, `
    select kind, ${day("asked_at")} asked, ${day("answered_at")} answered, use, withdrawn_at is not null withdrawn
      from proof_ask where asked_at >= $1::date - 1 or answered_at >= $1::date - 1`, [range.before.from]);
  const testimonials = (r: Range) => asks.filter((a) => a.kind === "testimonial" && inRange(a.answered, r) && (a.use === "first_name" || a.use === "anonymous") && !a.withdrawn).length;
  const reviews = (r: Range) => asks.filter((a) => a.kind === "review" && inRange(a.asked, r)).length;
  const wins = await all<{ d: string }>(c, `select ${day("posted_at")} d from team_win where posted_at >= $1::date - 1`, [range.before.from]);
  const teamWins = (r: Range) => wins.filter((w) => inRange(w.d, r)).length;

  const tiers = await all<{ id: string; name: string; pence: number | null }>(c, `
    select t.id, t.name, p.monthly_pence pence from coaching_tier t left join tier_price p on p.tier_id = t.id
     where t.archived_at is null order by t.sort, t.name`);
  const activeNow = clients.filter((cl) => cl.status === "active" || cl.status === "onboarding");
  const prices = Object.fromEntries(tiers.filter((t) => t.pence != null).map((t) => [t.id, t.pence!]));
  // each client's own price comes first; the tier's is the fallback
  const own = new Map((await all<{ client_id: string; pence: number }>(c, "select client_id, monthly_pence pence from client_price where monthly_pence is not null")).map((r) => [r.client_id, r.pence]));
  const ten = tenure(stints, today);

  return {
    today, period, range,
    clients: {
      active: count(["active", "onboarding"]), paused: count(["paused"]), invited: clients.filter((cl) => cl.status === "invited" && !cl.joinedOn).length,
      onBooksAtStart: stints.filter((s) => s.some((x) => x.from <= range.now.from && (x.to === null || range.now.from < x.to))).length,
      now: movement(stints, range.now), before: movement(stints, range.before),
      invites: { now: invites(clients, range.now), before: invites(clients, range.before) },
    },
    months,
    churn: { avgNow: averageChurn(allMonths.slice(-churnMonths)), avgBefore: averageChurn(allMonths.slice(0, churnMonths)), months: churnMonths },
    cohorts: cohorts(stints, lastMonths(today, COHORT_MONTHS), today).filter((r) => r.size > 0).reverse(),
    tenure: ten,
    pauses: pauseOutcomes(events),
    checkins: {
      now: checkinStats(checkinClients, range.now, today), before: checkinStats(checkinClients, range.before, today),
      waiting: waitingRows.length, oldest, trend: replyTrend(checkinClients, chartWeeks),
    },
    results: {
      now: adherence(rowsNow), before: adherence(rowsBefore), buckets: adherenceBuckets(rowsNow),
      lifts: { now: liftsUp(lifts.map((r) => ({ up: r.up0, of: r.of0 }))), before: liftsUp(lifts.map((r) => ({ up: r.up1, of: r.of1 }))) },
      prs: { now: prOf(fullPrMonths.slice(-prMonthsN)), before: prOf(fullPrMonths.slice(-2 * prMonthsN, -prMonthsN)), months: chartMonths.map((m) => ({ month: m, n: prOf([m]) })), monthsN: prMonthsN },
      goals: { now: goals.filter((g) => inRange(g.hit, range.now)).length, before: goals.filter((g) => inRange(g.hit, range.before)).length, open: goals.filter((g) => !g.hit).length },
    },
    risk: { now: riskNow, trend: riskByWeek(riskClients, chartWeeks.map((w) => addDays(w, 7))) },
    winback: { contacted: contactedNow.length, cameBack, backNow: movement(stints, range.now).back },
    proof: {
      testimonials: [testimonials(range.now), testimonials(range.before)],
      reviews: [reviews(range.now), reviews(range.before)],
      teamWins: [teamWins(range.now), teamWins(range.before)],
    },
    money: {
      tiers: tiers.map((t) => ({ ...t, active: activeNow.filter((cl) => cl.tierId === t.id).length })),
      estimate: moneyEstimate(activeNow.map((cl) => ({ tierId: cl.tierId, pence: own.get(cl.id) ?? null })), prices, ten.left),
    },
  };
}

/** The day their last stint ended, or null if they're still on the books. */
const lastEnd = (s: Stint[]) => (s.length && s[s.length - 1]!.to ? s[s.length - 1]!.to : null);

/* ------------------------------ tier prices ------------------------------ */

/** Rhys's monthly price for a tier, for the revenue estimate. Null clears it. Coach only (RLS too). */
export async function setTierPrice(coach: Who, tierId: string, pence: number | null): Promise<{ ok: boolean; error?: string }> {
  if (coach.role !== "coach") return { ok: false, error: "Only Rhys can set prices." };
  if (!isUuid(tierId)) return { ok: false, error: "Pick a tier." };
  if (pence != null && (!Number.isInteger(pence) || pence < 0 || pence > 1_000_000)) return { ok: false, error: "That price doesn't look right." };
  return asUser(coach, async (c) => {
    if (!(await one(c, "select 1 from coaching_tier where id = $1 and archived_at is null", [tierId]))) return { ok: false, error: "Pick a tier." };
    if (pence == null) await c.query("delete from tier_price where tier_id = $1", [tierId]);
    else await c.query(`insert into tier_price (tier_id, coach_id, monthly_pence) values ($1, $2, $3)
      on conflict (tier_id) do update set monthly_pence = excluded.monthly_pence, updated_at = now()`, [tierId, coach.userId, pence]);
    return { ok: true };
  });
}

/* ------------------------------ export ------------------------------ */

export type ExportTable = "clients" | "churn" | "cohorts";
export const EXPORT_TABLES: ExportTable[] = ["clients", "churn", "cohorts"];

/** The main tables as CSV, for Rhys only. Names and dates, never health data. */
export async function exportCsv(coach: Who, table: ExportTable, today = londonDate()): Promise<string> {
  if (coach.role !== "coach") throw new Error("Numbers are for Rhys only");
  return asUser(coach, async (c) => {
    const clients = await readClients(c, today);
    const events = await all<StatusEvent>(c, `select client_id "clientId", from_status::text "from", to_status::text "to", ${day("at")} "on", backfilled from client_status_change order by at, id`);
    const stintMap = new Map(clients.map((cl) => [cl.id, stintsOf(cl, events)]));
    if (table === "clients") {
      const tiers = new Map((await all<{ id: string; name: string }>(c, "select id, name from coaching_tier")).map((t) => [t.id, t.name]));
      const rows = clients.map((cl) => {
        const s = stintMap.get(cl.id)!;
        const days = s.reduce((n, x) => n + Math.max(0, Math.round((Date.parse(`${x.to && x.to < today ? x.to : today}T12:00:00Z`) - Date.parse(`${x.from}T12:00:00Z`)) / 86_400_000)), 0);
        return [cl.name, cl.fullName ?? "", cl.tierId ? tiers.get(cl.tierId) ?? "" : "", cl.status, cl.startOn ?? "", lastEnd(s) ?? "", s.length ? monthsOf(days) : ""];
      });
      return toCsv([["Name", "Full name", "Tier", "Status", "Started", "Left", "Months with Rhys"], ...rows]);
    }
    const stints = [...stintMap.values()];
    if (table === "churn") {
      const first = stints.flat().map((s) => s.from).sort()[0] ?? today;
      const n = Math.min(120, (Number(today.slice(0, 4)) - Number(first.slice(0, 4))) * 12 + Number(today.slice(5, 7)) - Number(first.slice(5, 7)) + 1);
      return toCsv([["Month", "On the books on the 1st", "New", "Came back", "Left", "Net", "Churn %", "Month so far"],
        ...monthly(stints, lastMonths(today, Math.max(1, n)), today).map((r) => [r.month, r.start, r.joined, r.back, r.left, r.net, r.churn, r.partial ? "yes" : ""])]);
    }
    return toCsv([["Started in", "Clients", "Still with Rhys at 3 months %", "At 6 months %", "At 12 months %"],
      ...cohorts(stints, lastMonths(today, COHORT_MONTHS), today).filter((r) => r.size > 0).map((r) => [r.month, r.size, r.m3, r.m6, r.m12])]);
  });
}
