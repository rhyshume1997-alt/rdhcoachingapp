import {summariseSets} from "@/domain/training/set-summary";
import { notFound } from "next/navigation";

import { requireCoach } from "@/server/auth";
import { coachPreview } from "@/server/live/coach-view";
import { FoodBars } from "@/components/client/FoodBars";
import { Journey } from "@/components/client/Journey";
import { dayTypeFor } from "@/domain/nutrition/food-left";
import { weekdayOf } from "@/domain/coaching/plans";
import { fmtDate } from "@/lib/dates";
import { paletteTokens } from "@/lib/palettes";
import { isPalette, DEFAULT_ACCENT } from "@/lib/accents";
import type { CSSProperties } from "react";

export default async function ClientView({params}:{params:Promise<{id:string}>}){
  const coach=await requireCoach();
  const {id}=await params;
  const data=await coachPreview(coach,id);
  if(!data)notFound();
  const {t,food,trainingDays,game,pref,train}=data;
  const palette=pref?.accent ?? DEFAULT_ACCENT;
  const style=isPalette(palette)?Object.fromEntries(Object.entries(paletteTokens(palette,true)).map(([k,v])=>["--"+k,v])) as CSSProperties:undefined;
  const day=t.targets && dayTypeFor({targets:t.targets,weekday:weekdayOf(t.today),trainingDays,trainedToday:!!(t.doneToday||t.active)});
  const rest=!t.active && !t.doneToday && trainingDays.length>0 && !trainingDays.includes(weekdayOf(t.today));
  const foodNow=t.foodToday;
  const workout=t.active ?? t.doneToday ?? t.next;
  return <>
    <p className="preview-note">Client view, Read only, Last synced data</p>
    <article style={style} className="member-look">
      <small>{fmtDate(t.today,"day")}</small><h2>Today, {t.name}</h2>
      {t.status==="paused" ? <p>Coaching paused</p> : workout && <section>
        <small>{t.active?"In progress":t.doneToday?"Completed":rest?"Rest day, Next session":"Up next"}</small>
        <h3>{workout.title}</h3>
        {t.next && !t.active && !t.doneToday && <p>{t.next.exercises} exercises</p>}
      </section>}
      {game.journey && <div inert><Journey live data={game.journey}/></div>}
      {t.checkin.dueOn && <section><h3>Check-in</h3><p>{fmtDate(t.checkin.dueOn,"day")}, {t.checkin.state}</p></section>}
      {t.habits.length>0 && <section><h3>Daily habits</h3>{t.habits.map(h=><div className="read-row" key={h.def.id}><span>{h.def.label}</span><strong>{h.value!=null ? h.value+" "+(h.def.unit??"") : h.done?"Done":"Not logged"}</strong></div>)}</section>}
      {(day || food.entries.length>0) && <section><h3>Food today</h3>
        {day && t.targets && <FoodBars target={t.targets[day]} eaten={{kcal:foodNow?.kcal??0,proteinG:foodNow?.proteinG??0,carbsG:foodNow?.carbsG??0,fatG:foodNow?.fatG??0}}/>}
        {food.entries.map(e=><div key={e.id} className="read-row"><span>{e.name??"Food log"}<small>{e.at}</small></span><strong>{e.kcal} kcal</strong></div>)}
      </section>}
      {t.reply?.text && <section><h3>From Rhys</h3><p>{t.reply.text}</p></section>}
      {t.workouts.length>0 && <section><h3>Training</h3>{train.plans.map((plan,i)=><details key={plan.id} className="review-fold"><summary>{t.workouts.find(w=>w.id===plan.id)?.title??"Workout "+(i+1)}<small>{plan.items.length} exercises</small></summary>
       {plan.items.map((item,index)=>{
         const summary=summariseSets(item.sets);
         return <div className="read-row" key={index}><span>{item.name}<small>{summary.kinds.map(k=>k.text).join(", ")}</small></span><strong>{summary.reps}</strong></div>
       })}
      </details>)}</section>}
    </article>
  </>;
}
