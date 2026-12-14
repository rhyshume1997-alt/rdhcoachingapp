import "server-only";
import { addDays } from "@/domain/engagement/motivation";
import { weekFromLogs, WEEK_DAYS, type BodyDay, type HabitDay, type WeekLogs } from "@/domain/coaching/checkin-prefill";
import { all, asUser, one } from "../db";
import { londonDate } from "../env";
import type { ClientWho } from "./client";
import { habitsFor } from "./questions";

const TZ = "Europe/London";

export interface CheckinHelp {
  /** the last 7 days from their own logs: the strip at the top of the form and the number boxes */
  week: WeekLogs;
  /** last week's check-in answers, for "Same as last week". Null if they didn't send one. */
  last: { dueOn: string; answers: Record<string, unknown> } | null;
}

/**
 * What the check-in form can fill in for a client from their own rows: weigh-ins, steps,
 * sessions against planned and habit ticks over the last 7 days, and last week's answers.
 * Read as the client, through RLS: only their own rows.
 */
export async function checkinHelp(who: ClientWho, dueOn: string, today = londonDate()): Promise<CheckinHelp> {
  const from = addDays(today, -(WEEK_DAYS - 1));
  return asUser(who, async (c) => {
    const habits = (await habitsFor(c, who.clientId))?.body ?? [];
    const logs = await all<HabitDay>(c, `
      select to_char(day, 'YYYY-MM-DD') "day", habit_key "key", done, value::float8 "value" from habit_log
       where client_id = $1 and day between $2 and $3`, [who.clientId, from, today]);
    const body = await all<BodyDay>(c, `
      select to_char(day, 'YYYY-MM-DD') "day", weight_kg::float8 "weightKg", steps from body_metric
       where client_id = $1 and day between $2 and $3 and (weight_kg is not null or steps is not null)`, [who.clientId, from, today]);
    const sessions = await all<{ d: string }>(c, `
      select to_char((started_at at time zone '${TZ}')::date, 'YYYY-MM-DD') d from workout_session
       where client_id = $1 and status = 'finished' and (started_at at time zone '${TZ}')::date between $2 and $3`, [who.clientId, from, today]);
    // planned a week: the training days on their food targets, else the workouts in their programme (as moving up and the radar count it)
    const me = await one<{ startOn: string | null; planned: number }>(c, `
      select to_char(greatest(coalesce(cl.started_on, (cl.created_at at time zone '${TZ}')::date),
                              (select min(h.day) from habit_log h where h.client_id = cl.id)), 'YYYY-MM-DD') "startOn",
             least(7, coalesce(
               nullif((select d.days_per_week from nutrition_day_target d join nutrition_target_version v on v.id = d.version_id and v.status = 'published' where v.client_id = cl.id and d.day_type = 'training' limit 1), 0),
               (select count(*)::int from workout_template w join programme_version v on v.id = w.programme_version_id and v.status = 'published' join programme p on p.id = v.programme_id and p.active where p.client_id = cl.id)))::int planned
        from client cl where cl.id = $1`, [who.clientId]);
    const last = await one<{ dueOn: string; answers: Record<string, unknown> | null }>(c, `
      select to_char(due_on, 'YYYY-MM-DD') "dueOn", answers from checkin
       where client_id = $1 and status = 'submitted' and due_on < $2::date and due_on >= $2::date - 13
       order by due_on desc limit 1`, [who.clientId, dueOn]);
    return {
      week: weekFromLogs({ today, startOn: me?.startOn ?? null, habits, logs, body, sessionDates: sessions.map((s) => s.d), plannedPerWeek: me?.planned ?? 0 }),
      last: last?.answers ? { dueOn: last.dueOn, answers: last.answers } : null,
    };
  });
}
