import {habitReadings} from "./metric-sql";
import "server-only";
import { all, asUser, type Who } from "../db";
import { londonDate } from "../env";
import { addDays } from "@/domain/coaching/booking";

type Day = { day:string; sessions:number; food:boolean; weight:number|null; sleep:number|null; steps:number|null; habits:number };

/** One row per London date. Missing measurements are never treated as zero. */
export async function coachFortnight(coach:Who, id:string) {
  const end = londonDate();
  const rows = await asUser(coach,c=>all<Day>(c,`
    with dates as (select $2::date-i as d from generate_series(0,13) i),
    sessions as (
      select (started_at at time zone 'Europe/London')::date as day, count(*)::int as n
      from workout_session where client_id=$1 and status='finished'
        and started_at >= (($2::date-13)::timestamp at time zone 'Europe/London')
        and started_at < (($2::date+1)::timestamp at time zone 'Europe/London')
      group by 1
    )
    select to_char(d,'YYYY-MM-DD') as "day", coalesce(s.n,0) sessions,
      coalesce(b.weight_kg::float8,hm.weight) weight, coalesce(b.sleep_hours::float8,hm.sleep) sleep, coalesce(b.steps,hm.steps) steps,
      (exists(select from nutrition_entry e where e.client_id=$1 and e.day=d)
        or exists(select from nutrition_log n where n.client_id=$1 and n.day=d
          and coalesce(n.kcal,n.protein_g,n.carbs_g,n.fat_g) is not null)) food,
      (select count(*)::int from habit_log h where h.client_id=$1 and h.day=d and h.done) habits
    from dates left join sessions s on s.day=d
    left join body_metric b on b.client_id=$1 and b.day=d ${habitReadings} order by d`,[id,end]));
  function period(days:Day[]) {
    const mean = (field:"weight"|"sleep"|"steps") => {
      const values=days.flatMap(d=>d[field] == null ? [] : [d[field]]);
      return values.length ? {value:values.reduce((a,b)=>a+b,0)/values.length,count:values.length} : null;
    };
    return { sessions: days.reduce((n,d)=>n+d.sessions,0), food: days.filter(d=>d.food).length,
      habits: days.reduce((n,d)=>n+d.habits,0), weight:mean("weight"),sleep:mean("sleep"),steps:mean("steps") };
  }
  return {start:addDays(end,-6),end,now:period(rows.slice(7)),before:period(rows.slice(0,7))};
}
