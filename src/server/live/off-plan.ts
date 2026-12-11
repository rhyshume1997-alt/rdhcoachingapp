import "server-only";
import { addDays, weekOf, type CardioEntry } from "@/domain/engagement/cardio";
import { offPlanSummary, offPlanWeek, type OffPlanWeek } from "@/domain/engagement/off-plan";
import { all, asUser, one, type Tx, type Who } from "../db";
import { londonDate } from "../env";
import { CARDIO_SQL, toEntry, type CardioRow } from "./goals";

/**
 * Off-plan sessions, live. They're rows on the cardio log (cardio_entry), so a client reads and
 * writes only their own and Rhys reads his clients' (RLS). Nothing here touches workout_session,
 * which is the only thing planned sessions and consistency are worked out from.
 */

type ClientWho = Who & { clientId: string };

/** The client's own, newest first, for their history on Train. */
export async function myOffPlan(who: ClientWho, days = 14): Promise<CardioEntry[]> {
  const from = addDays(londonDate(), -days);
  return asUser(who, async (c) => (await all<CardioRow>(c, `${CARDIO_SQL} where client_id = $1 and day >= $2 order by day desc, created_at desc limit 60`, [who.clientId, from])).map(toEntry));
}

/** Sessions a week the plan has in it: Rhys's training days in the targets, or the workouts in the programme. */
export async function plannedPerWeek(c: Tx, clientId: string): Promise<number> {
  const r = await one<{ n: number }>(c, `
    select least(7, coalesce(
      nullif((select d.days_per_week from nutrition_day_target d join nutrition_target_version v on v.id = d.version_id and v.status = 'published' where v.client_id = $1 and d.day_type = 'training' limit 1), 0),
      (select count(*)::int from workout_template t join programme_version v on v.id = t.programme_version_id and v.status = 'published' join programme p on p.id = v.programme_id and p.active where p.client_id = $1)))::int n`, [clientId]);
  return r?.n ?? 0;
}

export interface ClientOffPlan { today: string; entries: CardioEntry[]; week: OffPlanWeek; lastWeek: OffPlanWeek; target: number; planned: number }

/** A client's last two weeks of off-plan sessions, for their page on Rhys's side. */
export async function clientOffPlan(coach: Who, clientId: string): Promise<ClientOffPlan | null> {
  const today = londonDate();
  return asUser(coach, async (c) => {
    if (!(await one(c, "select 1 from client where id = $1", [clientId]))) return null;
    const from = addDays(weekOf(today), -7);
    const entries = (await all<CardioRow>(c, `${CARDIO_SQL} where client_id = $1 and day >= $2 order by day desc, created_at desc`, [clientId, from])).map(toEntry);
    const target = (await one<{ m: number }>(c, "select minutes_per_week m from cardio_target where client_id = $1", [clientId]))?.m ?? 0;
    const planned = await plannedPerWeek(c, clientId);
    return { today, entries, target, planned, week: offPlanWeek(entries, clientId, today, target, planned), lastWeek: offPlanWeek(entries, clientId, addDays(weekOf(today), -1), target, planned) };
  });
}

export interface CheckinOffPlan { summary: string | null; flag: string | null }

/** For the check-in review: what they did off plan in the 7 days up to the check-in, and Rhys's flag. */
export async function offPlanForCheckin(c: Tx, clientId: string, end: string): Promise<CheckinOffPlan> {
  const from = addDays(end, -6);
  // the week the check-in falls in starts on or after `from`, so this covers both
  const entries = (await all<CardioRow>(c, `${CARDIO_SQL} where client_id = $1 and day between $2 and $3 order by day`, [clientId, from, end])).map(toEntry);
  const recent = entries;
  const target = (await one<{ m: number }>(c, "select minutes_per_week m from cardio_target where client_id = $1", [clientId]))?.m ?? 0;
  const planned = await plannedPerWeek(c, clientId);
  const w = offPlanWeek(entries, clientId, end, target, planned);
  return { summary: offPlanSummary(recent), flag: w.flag };
}
