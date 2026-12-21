"use client";
import {useState,useEffect} from "react";
import type {trendData} from "@/server/live/coach-view";
import type {HabitDef} from "@/domain/coaching/plans";
import {comparison} from "@/domain/coaching/comparison";
import {fmtDate} from "@/lib/dates";

const metrics=[
  ["sleep","Sleep","h"],["steps","Steps",""],["weight","Weight","kg"],["waist","Waist","cm"],
  ["kcal","Calories","kcal"],["protein","Protein","g"],["carbs","Carbs","g"],["fat","Fat","g"]
] as const;
const average=(a:number[])=>a.reduce((sum,n)=>sum+n,0)/a.length;
const pretty=(v:number)=>v.toLocaleString("en-GB",{maximumFractionDigits:1});
const plural=(n:number)=>n===1?"1 day":n+" days";

export function Trends({days,habits,entries,cardio,plan}:Awaited<ReturnType<typeof trendData>> & {plan:HabitDef[]}){
  useEffect(()=>{
    const target=document.getElementById(location.hash.slice(1));
    if(target instanceof HTMLDetailsElement && target.closest(".read-trends")){
      target.open=true;
      target.scrollIntoView({block:"start"});
    }
  },[]);
  const [span,setSpan]=useState(28);
  const [key,choose]=useState<typeof metrics[number][0]>(days.some(d=>d.sleep!=null)?"sleep":metrics.find(([k])=>days.some(d=>d[k]!=null))?.[0]??"steps");
  const rows=days.slice(-span);
  const [,label,unit]=metrics.find(([k])=>k===key)!;
  const food=["kcal","protein","fat","carbs"].includes(key);
  const points=rows.flatMap((r,i)=>r[key]==null || (food&&!r.complete)?[]:[{v:r[key],i,day:r.day}]);
  const values=points.map(p=>p.v);
  const low=Math.min(...values),high=Math.max(...values);
  const fmt=(v:number)=>key==="sleep"?Math.floor(Math.round(v*60)/60)+"h "+Math.round(v*60)%60+"m":pretty(v)+" "+unit;
  const defs=new Map(plan.map(h=>[h.id,h]));
  const logs=habits.filter(h=>h.day>=rows[0]!.day);
  const exercise=cardio.filter(c=>c.day>=rows[0]!.day);
  const names=Array.from(new Set([...defs.keys(),...logs.map(h=>h.key)]));
  const [group,setGroup]=useState("auto");
  const trained=new Map(rows.map(r=>[r.day,r.trained]));
  const habit=new Map(logs.filter(r=>"habit-"+r.key===group).map(r=>[r.day,r.done]));
  const weekend=(day:string)=>[0,6].includes(new Date(day).getUTCDay());
  const training=comparison(key,points,d=>trained.get(d));
  const weekends=comparison(key,points,weekend);
  const options=[
    {id:"training",title:"Training",yes:"Workout logged",no:"No workout logged",data:training},
    {id:"weekend",title:"Day of week",yes:"Weekend",no:"Weekday",data:weekends},
    ...plan.filter(h=>h.kind==="tick").map(h=>({id:"habit-"+h.id,title:h.label,yes:"Habit done",no:"Marked not done",data:comparison(key,points,d=>habit.get(d))}))
  ];
  const selected=group==="auto"?options.slice(0,2).find(o=>o.data?.show):options.find(o=>o.id===group);
  const pair=selected?.data;
  const x=(i:number)=>6+i*308/(span-1),y=(v:number)=>high===low?54:96-84*(v-low)/(high-low);
  return <>
    <h2>Trends</h2>
    <div className="trend-range">{[7,14,28].map(n=><button key={n} aria-pressed={n===span} onClick={()=>setSpan(n)}>{n} days</button>)}</div>
    <select aria-label="Metric" value={key} onChange={e=>choose(e.target.value as typeof key)}>
      {metrics.map(([k,title])=><option key={k} value={k}>{title}</option>)}
    </select>
    <div aria-live="polite">
      <h3>{values.length?fmt(average(values)):"No data"}</h3>
      <small>{values.length?"Average across "+plural(values.length):"No "+label.toLowerCase()+" logs in this period"}{food?", Completed food days only":""}</small>
    </div>
    {values.length>0 && <svg viewBox="0 0 320 108" role="img" aria-label={label+" from "+fmt(low)+" to "+fmt(high)}>
      {[12,54,96].map(i=><path key={i} d={`M6 ${i}H314`} stroke="var(--line)"/>)}
      {points.map(({v,i,day},j)=>{
        const prev=points[j-1];
        return <g key={day}>{prev && prev.i===i-1 && <line x1={x(prev.i)} y1={y(prev.v)} x2={x(i)} y2={y(v)} stroke="var(--accent-ink)" strokeWidth="2"/>}
          <circle cx={x(i)} cy={y(v)} r="3" fill="var(--accent-ink)"><title>{fmtDate(day)}, {fmt(v)}</title></circle></g>;
      })}
    </svg>}
    <div className="read-row"><small>{fmtDate(rows[0]!.day)}</small><small>{fmtDate(rows[rows.length-1]!.day)}</small></div>
    {key!=="weight" && key!=="waist" && <div className="compare-logs">
      <select aria-label="Compare by" value={group} onChange={e=>setGroup(e.target.value)}>
        <option value="auto">Compare with…</option>
        {options.map(o=><option key={o.id} value={o.id}>{o.title}</option>)}
      </select>
      {selected && (pair ? <>
        <div className="read-row"><span>{selected.yes}, {plural(pair.n)}</span><b>{fmt(pair.first)}</b></div>
        <div className="read-row"><span>{selected.no}, {plural(pair.m)}</span><b>{fmt(pair.second)}</b></div>
        <small>Same-day averages. Other factors can affect the difference.</small>
      </> : <small>Needs at least four readings in each group. Missing answers are left out.</small>)}
    </div>}
    <details className="review-fold"><summary>Daily readings</summary>
      {[...rows].reverse().map(d=><div className="read-row" key={d.day}><span>{fmtDate(d.day,"day")}{d.trained?", Trained":""}</span><b>{d[key]!=null ? fmt(d[key])+(food&&!d.complete?", Partial":"") : "No log"}</b></div>)}
    </details>
    <details className="review-fold" id="food-history"><summary>Food diary<small>{rows.filter(d=>d.complete).length} of {span} days marked complete</small></summary>
      {[...rows].reverse().filter(d=>d.kcal!=null || d.protein!=null).map(d=>{
        const meals=entries.filter(e=>e.day===d.day);
        return <div key={d.day}><div className="read-row">
        <span>{fmtDate(d.day)}<small>{d.complete?"Complete":"Partial"}</small></span>
        <span>{d.kcal!=null?pretty(d.kcal)+" kcal":"Calories unavailable"}<small>{[["Protein",d.protein],["Carbs",d.carbs],["Fat",d.fat]].flatMap(([k,v])=>v!=null?[k+" "+v+"g"]:[]).join(", ")}</small></span>
      </div>
      {meals.length>0 && <details className="meal-entries"><summary>View food ({meals.length})</summary>
        {meals.map((entry,index)=><div className="read-row" key={index}><span>{entry.name??"Manual entry"}<small>{entry.at}</small></span><b>{entry.kcal} kcal</b></div>)}
      </details>}</div>})}
      {!rows.some(d=>d.kcal!=null || d.protein!=null) && <p>No food logged yet.</p>}
    </details>
    {exercise.length>0 && <details className="review-fold" id="cardio-log"><summary>Cardio<small>{exercise.reduce((sum,x)=>sum+x.minutes,0)} minutes</small></summary>
      {exercise.map((x,i)=><div key={i} className="read-row"><span>{fmtDate(x.day)}, {x.kind}</span><b>{x.minutes} min</b></div>)}
    </details>}
    <h2 id="habits">Habits</h2>
    {!names.length && <p>No habits set.</p>}
    {names.map(id=>{
      const def=defs.get(id),list=logs.filter(h=>h.key===id);
      return <details key={id} className="review-fold"><summary>{def?.label??id.replaceAll("_"," ")}<small>{list.length?plural(list.filter(h=>h.done).length)+" done, "+plural(list.length)+" logged":"No logs yet"}</small></summary>
        {def?.detail && <p>{def.detail}</p>}
        {[...list].reverse().map(h=><div className="read-row" key={h.day}><span>{fmtDate(h.day,"day")}</span><b>{h.value!=null?pretty(h.value)+" "+(def?.unit??""):h.done?"Done":"Not done"}</b></div>)}
      </details>;
    })}
  </>;
}
