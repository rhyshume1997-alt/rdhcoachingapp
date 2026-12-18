import "server-only";
import { all, asUser, together } from "../db";
import { londonDate } from "../env";
import { addDays } from "@/domain/coaching/booking";
import { weekStats, type TrainingDay, type WorkSet } from "@/domain/coaching/week-stats";
import { macroWeek } from "@/domain/nutrition/macro-week";
import { foodWeek, type ClientWho } from "./client";
import { loadTargets } from "./coach";
import { myTrainingDays } from "./reminders";

export async function weeklyReview(who: ClientWho, offset: number) {
  const end = addDays(londonDate(), -7 * offset);
  const args = [who.clientId, end];
  const [days, sets, food, plan, schedule] = await together(who, () => Promise.all([
    asUser(who, c => all<TrainingDay>(c, `
      with dates as (select $2::date - i as d from generate_series(0,13) i)
      select to_char(d,'YYYY-MM-DD') as "day",
        (select count(*)::int from workout_session w where client_id=$1 and status='finished'
          and (w.started_at at time zone 'Europe/London')::date=d) sessions,
        (select avg(sleep_hours)::float8 from body_metric b where b.client_id=$1 and b.day=d) sleep
      from dates order by d`, args)),
    asUser(who, c => all<WorkSet>(c, `
      select e.id, e.name, l.load_kg::float8 kg, l.reps,
        to_char(w.started_at at time zone 'Europe/London','YYYY-MM-DD') as "day"
      from workout_session w join logged_set l on l.session_id=w.id join exercise e on e.id=l.exercise_id
      where w.client_id=$1 and w.status='finished' and l.completed_at is not null
        and w.started_at >= (($2::date - 13)::timestamp at time zone 'Europe/London')
        and w.started_at < (($2::date + 1)::timestamp at time zone 'Europe/London')
        and l.load_kg>0 and l.reps>0 and l.type not in ('warmup','restpause','cluster')
      order by w.started_at,l.position`, args)),
    foodWeek(who, end), loadTargets(who, who.clientId), myTrainingDays(who),
  ]));
  return { ...weekStats(end, days, sets), food: plan ? macroWeek(food, plan.targets, schedule) : null };
}
