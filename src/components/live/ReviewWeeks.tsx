import {fmtDate} from "@/lib/dates";
import type {reviewWeek} from "@/server/live/review";
type Week=NonNullable<Awaited<ReturnType<typeof reviewWeek>>>;
type Pair={w:Week;prev:Week|null};
const dates=(w:Week)=>fmtDate(w.week.from)+" to "+fmtDate(w.week.to,"year");

export function Habits({w,prev}:Pair){
  return <>
    <p>{dates(w)}</p>
    {w.habits.length===0 && <p>No habits assigned.</p>}
    {w.habits.map(h=>{
      const old=prev?.habits.find(p=>p.id===h.id && p.unit===h.unit);
      return <details key={h.id}><summary><strong>{h.label}</strong><span>{h.done} of {h.due}
        {old && <small>Previously {old.done} of {old.due}</small>}</span></summary>
        {h.entries.map(e=><div className="ci-reading" key={e.day}><span>{fmtDate(e.day,"day")}</span>
          <span>{e.value!=null?`${e.value} ${h.unit??""}`:e.done?"Done":e.due?"No completion":"Not scheduled"}</span></div>)}
      </details>;
    })}
    {!!w.habits.length && <p>Based on the current habit schedule. Open a habit for daily entries.</p>}
  </>;
}
const fields={weight:"Weight (kg)",sleep:"Sleep (hours)",steps:"Steps",kcal:"Energy (kcal)",protein:"Protein (g)"};
type Field=keyof typeof fields;
function mean(w:Week,key:Field){
  const vals=w.metrics.flatMap(x=>x[key]==null?[]:[x[key]]);
  return vals.length?<>{Number((vals.reduce((a,b)=>a+b,0)/vals.length).toFixed(1)).toLocaleString("en-GB")}<small>{vals.length} {vals.length===1?"day":"days"}</small></>:"No data";
}
export function Metrics({w,prev}:Pair){
  return <>
    <p>Daily averages for {dates(w)}. Only logged days count.</p>
    <div className="ci-values"><span>Week ending</span><span>{fmtDate(w.week.to)}</span><span>{prev?fmtDate(prev.week.to):""}</span></div>
    <div className="ci-values"><strong>Workouts</strong><span>{w.sessions}</span><span>{prev?.sessions}</span></div>
    {(Object.keys(fields) as Field[]).map(key=><details key={key}>
      <summary className="ci-values"><strong>{fields[key]}</strong><span>{mean(w,key)}</span><span>{prev&&mean(prev,key)}</span></summary>
      {w.metrics.map(x=><div key={x.day} className="ci-reading"><span>{fmtDate(x.day,"day")}</span><span>{x[key]??"No entry"}</span></div>)}
    </details>)}
    {w.week.food && <p>Food targets met on {w.week.food.on} of {w.week.food.logged} logged days.</p>}
  </>;
}

export function Watch({w,prev}:Pair){
  const watch:string[]=[];
  if(prev){
    const foodDays=(x:Week)=>x.metrics.filter(m=>m.kcal!=null || m.protein!=null).length;
    if(foodDays(prev)-foodDays(w)>=2)watch.push(`Food logged on ${foodDays(w)} days, down from ${foodDays(prev)}. Check whether any entries are missing.`);
    const sleep=(x:Week)=>x.metrics.flatMap(m=>m.sleep==null?[]:[m.sleep]);
    const now=sleep(w),before=sleep(prev);
    const avg=(xs:number[])=>xs.reduce((a,b)=>a+b,0)/xs.length;
    if(now.length>=3 && before.length>=3 && avg(before)-avg(now)>=0.5)
      watch.push(`Sleep averaged ${avg(now).toFixed(1)} hours over ${now.length} nights, down from ${avg(before).toFixed(1)} over ${before.length}. How did training feel?`);
    for(const h of w.habits){
      const old=prev.habits.find(x=>x.id===h.id && x.unit===h.unit);
      if(old && h.due>0 && h.due===old.due && old.done-h.done>=2)
        watch.push(`${h.label} was marked done on ${h.done} of ${h.due} days, down from ${old.done}. Ask how those days went.`);
    }
    if(w.sessions<prev.sessions)watch.push(`${w.sessions} workouts logged, down from ${prev.sessions}. Was the lighter week planned?`);
  }
  return <>
    <h3>Things to ask about</h3>
    {watch.length>0 && <p>{fmtDate(w.week.from)} to {fmtDate(w.week.to)}, compared with {prev && dates(prev)}</p>}
    {watch.map((line,i)=><p className="ci-focus" key={i}>{line}</p>)}
    {!watch.length && <p>{prev?"No clear changes in what was logged.":"No earlier week to compare yet."}</p>}
  </>;
}
