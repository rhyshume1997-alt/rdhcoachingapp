import "server-only";
import type { CoachAlert } from "@/domain/coaching/automations";
import { all, asUser, together, type Tx, type Who } from "../db";
import { londonDate } from "../env";
import { morningAlerts, morningList } from "./reminders";
import { recordsForRhys, type NewRecord } from "./game";
import { riskList, watchBoard, type ClientPatterns } from "./radar";
import { pastClients } from "./winback";
import { movedUpForRhys, type MovedUp } from "./ladder";
import { openNotices, type NoticeRow } from "./payments";
import type { RiskRow } from "@/domain/coaching/radar";

/**
 * Rhys's Today: what needs Rhys, in the order Rhys would deal with it. Check-ins waiting for a
 * reply, goals waiting for a yes, the morning list (late check-ins, gone quiet, stuck, phase
 * ending), today's and tomorrow's sessions, and who's trained today. All through RLS as Rhys,
 * archived clients left out. Nothing here is stored: it's worked out fresh each time.
 */

export interface TodayBoard {
  today: string;
  checkins: { id: string; clientId: string; name: string; submittedAt: string }[];
  goals: { id: string; clientId: string; name: string; title: string }[];
  alerts: CoachAlert[];
  bookings: { id: string; clientId: string; name: string; session: string; date: string; start: string; minutes: number }[];
  trained: { id: string; clientId: string; name: string; title: string }[];
  /** PRs from the last week, for Rhys to react to (or not). Nothing is sent unless Rhys taps */
  records: NewRecord[];
  /** who might quit, from fixed rules on their logs (radar.ts) */
  risk: RiskRow[];
  /** patterns for clients who aren't at risk; theirs sit under their At risk row */
  patterns: ClientPatterns[];
  riskPatterns: Record<string, ClientPatterns["patterns"]>;
  /** past clients on the win-back list */
  past: number;
  /** who's moved up a tier on their own since Rhys last tapped "Got it" */
  movedUp: MovedUp[];
  /** who's given notice and when their coaching ends, until it does */
  notices: NoticeRow[];
}

const localDate = (col: string) => `to_char((${col} at time zone 'Europe/London')::date, 'YYYY-MM-DD')`;
const localTime = (col: string) => `to_char(${col} at time zone 'Europe/London', 'HH24:MI')`;

/** Check-ins waiting for Rhys's reply, oldest first. */
const waitingCheckins = (c: Tx) => all<TodayBoard["checkins"][number]>(c, `
  select k.id, k.client_id "clientId", coalesce(cl.full_name, cl.preferred_name) name, to_char(k.submitted_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') "submittedAt"
    from checkin k join client cl on cl.id = k.client_id
   where k.status = 'submitted' and k.coach_reply is null and k.reviewed_at is null and cl.status <> 'archived'
   order by k.submitted_at`);
/** Goals a client has suggested, waiting for a yes. */
const proposedGoals = (c: Tx) => all<TodayBoard["goals"][number]>(c, `
  select g.id, g.client_id "clientId", coalesce(cl.full_name, cl.preferred_name) name, g.label title
    from client_goal g join client cl on cl.id = g.client_id
   where g.status = 'proposed' and g.archived_at is null and cl.status <> 'archived'
   order by g.set_at`);

/** The whole board, on one connection. Only /rhys builds it; the rail uses railCounts(). */
export async function todayBoard(coach: Who): Promise<TodayBoard> {
  return together(coach, () => buildBoard(coach));
}

async function buildBoard(coach: Who): Promise<TodayBoard> {
  const today = londonDate();
  const [rest, alerts, records, watch, past] = await Promise.all([
    asUser(coach, async (c) => ({
      checkins: await waitingCheckins(c),
      goals: await proposedGoals(c),
      movedUp: await movedUpForRhys(c),
      notices: await openNotices(c, today),
      bookings: await all<TodayBoard["bookings"][number]>(c, `
        select b.id, b.client_id "clientId", coalesce(cl.full_name, cl.preferred_name) name, t.name session, ${localDate("b.starts_at")} "date", ${localTime("b.starts_at")} "start",
               (extract(epoch from b.ends_at - b.starts_at) / 60)::int minutes
          from booking b join client cl on cl.id = b.client_id join session_type t on t.id = b.session_type_id
         where b.status = 'booked' and (b.starts_at at time zone 'Europe/London')::date between $1::date and $1::date + 1
         order by b.starts_at`, [today]),
      trained: await all<TodayBoard["trained"][number]>(c, `
        select s.id, s.client_id "clientId", coalesce(cl.full_name, cl.preferred_name) name, s.title_snapshot title
          from workout_session s join client cl on cl.id = s.client_id
         where s.status = 'finished' and (coalesce(s.finished_at, s.started_at) at time zone 'Europe/London')::date = $1::date and cl.status <> 'archived'
         order by s.finished_at`, [today]),
    })),
    morningList(coach),
    recordsForRhys(coach),
    watchBoard(coach, today),
    pastClients(coach, today),
  ]);
  const atRisk = new Set(watch.risk.map((r) => r.clientId));
  const riskPatterns = Object.fromEntries(watch.patterns.filter((p) => atRisk.has(p.clientId)).map((p) => [p.clientId, p.patterns]));
  return { today, alerts, records, ...rest, risk: watch.risk, patterns: watch.patterns.filter((p) => !atRisk.has(p.clientId)), riskPatterns, past: past.length };
}

/** How many different people need Rhys today: a check-in to reply to, a goal to agree, on the morning list, or at risk. */
export function peopleWhoNeedYou(b: Pick<TodayBoard, "checkins" | "goals" | "alerts" | "risk">): number {
  return new Set([...b.checkins.map((x) => x.clientId), ...b.goals.map((x) => x.clientId), ...b.alerts.map((x) => x.clientId), ...b.risk.map((x) => x.clientId)]).size;
}

export interface RailCounts { today: number; checkins: number; goals: number }

/**
 * The numbers beside Today, Check-ins and Goals in Rhys's rail, on every Rhys page. The same numbers
 * as the board, from only the parts that decide them (no PRs, patterns or past clients), in one
 * transaction.
 */
export async function railCounts(coach: Who): Promise<RailCounts> {
  const today = londonDate();
  return asUser(coach, async (c) => {
    const checkins = await waitingCheckins(c);
    const goals = await proposedGoals(c);
    const alerts = await morningAlerts(c, coach, today);
    const risk = coach.role === "coach" ? await riskList(c, today) : [];
    return { today: peopleWhoNeedYou({ checkins, goals, alerts, risk }), checkins: checkins.length, goals: goals.length };
  });
}
