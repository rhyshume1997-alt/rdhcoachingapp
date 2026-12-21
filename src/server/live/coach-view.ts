import {habitReadings} from "./metric-sql";
import "server-only";
import {asUser,one,together,all,type Who} from "../db";
import {getToday,foodDay,trainList} from "./client";
import {myTrainingDays} from "./reminders";
import {myGame} from "./game";
import {myPref} from "./prefs";
import {londonDate} from "../env";
import {isUuid} from "../crypto";

// No client cookie, session or mutation capability is issued to the coach.
export async function coachPreview(coach:Who,id:string){
  if(coach.role!=="coach" || !isUuid(id)) return null;
  const row=await asUser(coach,c=>one<{uid:string}>(c,
    "select user_id uid from client where id=$1 and coach_id=$2 and user_id is not null and status <> 'archived'",[id,coach.userId]));
  if(!row)return null;
  const who={role:"client" as const,userId:row.uid,clientId:id};
  return together(who,async()=>{
    const owner=await asUser(who,c=>one(c,"select 1 from client where id=$1 and coach_id=$2 and user_id=$3",[id,coach.userId,row.uid]));
    if(!owner)return null;
    const [t,food,trainingDays,game,pref,train]=await Promise.all([getToday(who),foodDay(who),myTrainingDays(who),myGame(who,true),myPref(who),trainList(who)]);
    return {t,food,trainingDays,game,pref,train};
  },true);
}

export type TrendDay={day:string;weight:number|null;steps:number|null;sleep:number|null;waist:number|null;
  kcal:number|null;protein:number|null;carbs:number|null;fat:number|null;complete:boolean;trained:boolean};
export type HabitPoint={day:string;key:string;done:boolean;value:number|null};
export async function trendData(coach:Who,id:string){
  return asUser(coach,async c=>{
    const args=[id,londonDate()];
    const days=await all<TrendDay>(c,`
      with dates as (select $2::date-i d from generate_series(0,27) i)
      select to_char(d,'YYYY-MM-DD') as "day",coalesce(b.weight_kg::float8,hm.weight) weight,coalesce(b.steps,hm.steps) steps,coalesce(b.sleep_hours::float8,hm.sleep) sleep,coalesce(b.waist_cm::float8,hm.waist) waist,
        coalesce(n.kcal, n.protein_g*4+n.carbs_g*4+n.fat_g*9) kcal,n.protein_g protein,n.carbs_g carbs,n.fat_g fat,
        exists(select from food_day_done f where f.client_id=$1 and f.day=d) complete,
        exists(select from workout_session w where w.client_id=$1 and w.status='finished'
          and w.started_at >= (d::timestamp at time zone 'Europe/London') and w.started_at < ((d+1)::timestamp at time zone 'Europe/London')) trained
      from dates left join body_metric b on b.client_id=$1 and b.day=d ${habitReadings}
      left join nutrition_log n on n.client_id=$1 and n.day=d order by d`,args);
    const habits=await all<HabitPoint>(c,`select to_char(day,'YYYY-MM-DD') as "day",habit_key as "key",done,value::float8
      from habit_log where client_id=$1 and day between $2::date-27 and $2::date order by day`,args);
    const entries=await all<{day:string;name:string|null;at:string;kcal:number}>(c,`
      select to_char(day,'YYYY-MM-DD') as "day",food_name as name,
        to_char(created_at at time zone 'Europe/London','HH24:MI') as "at",kcal
      from nutrition_entry where client_id=$1 and day between $2::date-27 and $2::date order by created_at`,args);
    const cardio=await all<{day:string;minutes:number;kind:string}>(c,`
      select to_char(day,'YYYY-MM-DD') as "day",minutes,coalesce(nullif(label,''),kind) kind
      from cardio_entry where client_id=$1 and day between $2::date-27 and $2::date order by day desc`,args);
    return {days,habits,entries,cardio};
  });
}
