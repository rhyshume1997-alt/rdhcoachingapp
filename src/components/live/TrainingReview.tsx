import type {reviewWeek} from "@/server/live/review";
import {compareTraining,type LiftRow} from "@/domain/coaching/review-training";
import {fmtDate} from "@/lib/dates";
import {FocusEditor} from "./ReviewControls";

type Week=NonNullable<Awaited<ReturnType<typeof reviewWeek>>>;
type Pair={w:Week;prev:Week|null};
const setText=(s:LiftRow)=>s.loadKg==null||s.loadKg===0?`${s.reps??"–"} reps`:`${s.loadKg} kg × ${s.reps??"–"}`;
function Sessions({week}:{week:Week}){
  const ids=Array.from(new Set(week.training.map(s=>s.session)));
  return <>
    <p>{fmtDate(week.week.from)} to {fmtDate(week.week.to,"year")}</p>
    {!ids.length&&<p>No completed sets logged.</p>}
    {ids.map(id=>{
      const sets=week.training.filter(s=>s.session===id);
      return <details key={id}><summary><strong>{sets[0]!.title}</strong>{fmtDate(sets[0]!.day,"day")}</summary>
        {sets.map(s=><div key={s.id} className="ci-reading">
          <span>{s.name}{s.type!=="working"&&s.type!=="straight"?" ("+s.type+")":""}</span><b>{setText(s)}</b>
        </div>)}
      </details>;
    })}
  </>;
}
export function Training({w,prev}:Pair){
  const lifts=compareTraining(w.training,prev?.training??[]);
  return <>
    <h3>Training log</h3><Sessions week={w}/>
    {prev&&<details><summary>Earlier workouts</summary><Sessions week={prev}/></details>}
    <h3>Best working sets</h3>
    {lifts.length?<><div className="ci-values"><strong>Exercise</strong><span>{fmtDate(w.week.to)}</span><span>{fmtDate(prev!.week.to)}</span></div>
    {lifts.map(({now,was,change})=><div className="ci-values" key={now.exerciseId}>
      <strong>{now.name}<small>{change>0?"+":""}{change}%</small></strong><span>{setText(now)}</span><span>{setText(was)}</span>
    </div>)}
    <p>Change in estimated strength for sets of 1 to 12 reps. Unweighted sets compare reps. A lighter week can be planned.</p></>:<p>No matching working sets to compare yet.</p>}
  </>;
}

export function Analysis({w,prev,pbs,id}:Pair & {pbs:string[];id:string}){
  const lifts=compareTraining(w.training,prev?.training??[]);
  const focus=prev?.focus;
  const foodDays=(x:Week)=>x.food.filter(d=>d.entries.length||d.kcal!=null||d.protein!=null||d.carbs!=null||d.fat!=null).length;
  const actual=focus?.measure==="sessions"?w.sessions:focus?.measure==="food"?foodDays(w):null;
  const wins=[...pbs.map(x=>"PB on "+x)];
  for(const x of lifts)if(x.change>0&&!pbs.some(p=>p.startsWith(x.now.name+",")))wins.push(`${x.now.name} went from ${setText(x.was)} to ${setText(x.now)}.`);
  if(prev && w.sessions>prev.sessions)wins.push(`${w.sessions} workouts completed, up from ${prev.sessions}.`);
  if(prev && foodDays(w)>foodDays(prev))wins.push(`Food logged on ${foodDays(w)} days, up from ${foodDays(prev)}.`);
  for(const h of w.habits){
    const old=prev?.habits.find(x=>x.id===h.id && x.due===h.due && x.unit===h.unit);
    if(h.due && (h.done===h.due || (old&&h.done>old.done)))wins.push(`${h.label} marked done on ${h.done} of ${h.due} days.`);
  }
  const lower=lifts.filter(l=>l.change<0);
  return <>
    {prev&&<div className="off-record"><h3>Last time, {fmtDate(prev.week.to,"year")}</h3>
      {focus&&<><p>{focus.note}<small>Your private note</small></p>{actual!=null&&focus.target!=null&&<p>{actual} of {focus.target} {focus.measure==="sessions"?"workouts completed":"days with food logged"} this week. {actual>=focus.target?"Target reached.":"Ask whether anything went unlogged."}</p>}</>}
      {prev.reply&&<details><summary>Previous reply</summary><p style={{whiteSpace:"pre-wrap"}}>{prev.reply}</p></details>}
      {!focus&&!prev.reply&&<p>No written focus or reply saved for that week.</p>}</div>}
    <h3>What went well</h3>
    {wins.length?wins.map((x,i)=><p key={i} className="ci-focus">{x}</p>):<p>No new bests or improvements to highlight from these logs.</p>}
    {lower.length>0&&<><h3>Lower working sets</h3>
      {lower.map(x=><p key={x.now.exerciseId}>{x.now.name} went from {setText(x.was)} to {setText(x.now)}.</p>)}
      <p>Was this a lighter week, or did those sets feel harder?</p></>}
    <FoodPattern w={w}/>
    <FocusEditor id={id} focus={w.focus}/>
  </>;
}

function FoodPattern({w}:{w:Week}){
  const trained=new Set(w.training.map(x=>x.day));
  const logged=w.food.filter(d=>d.complete&&d.protein!=null&&!d.entries.some(e=>e.kind==="kcal"));
  const on=logged.filter(d=>trained.has(d.day)),off=logged.filter(d=>!trained.has(d.day));
  if(!trained.size || trained.size!==w.sessions || on.length<3 || off.length<3)return null;
  const avg=(days:typeof logged)=>Math.round(days.reduce((n,d)=>n+d.protein!,0)/days.length);
  return <>
    <h3>Food and training</h3>
    <p>{fmtDate(w.week.from)} to {fmtDate(w.week.to)}, on days marked complete: protein averaged {avg(on)} g across {on.length} training days and {avg(off)} g across {off.length} days without a logged workout.</p>
    <p>Which meals were easiest to fit around training?</p>
  </>;
}
