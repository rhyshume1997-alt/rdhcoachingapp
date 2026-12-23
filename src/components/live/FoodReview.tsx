"use client";

import {useState} from "react";
import {fmtDate} from "@/lib/dates";
import type {reviewWeek} from "@/server/live/review";

type Days=NonNullable<Awaited<ReturnType<typeof reviewWeek>>>["food"];
type Day=Days[number];
const logged=(d:Day)=>d.entries.length>0 || [d.kcal,d.protein,d.carbs,d.fat].some(x=>x!=null);
const grams=(v:number|null)=>v==null?"–":v+"g";
const calories=(v:number|null)=>v==null?"Calories unavailable":v.toLocaleString("en-GB")+" kcal";
const period=(time:string)=>time<"12:00"?"Morning":time<"17:00"?"Afternoon":"Evening";

export function FoodReview({days,previous}:{days:Days;previous?:Days}){
  const [earlier,selectWeek]=useState(false);
  const [index,selectDay]=useState<number|null>(null);
  const week=earlier&&previous?previous:days;
  const current=index??Math.max(0,week.map(logged).lastIndexOf(true));
  const d=week[current]!;
  const groups=Array.from(new Set(d.entries.map(e=>period(e.at))));
  return <div className="food-review">
    <div className="food-week">
      <strong>{week.filter(logged).length} of 7 days logged</strong>
      {previous&&<button type="button" onClick={()=>{selectWeek(!earlier);selectDay(null)}}>
        {earlier?"Back to this week":"View earlier week"}
      </button>}
    </div>
    <small>{fmtDate(week[0]!.day)} to {fmtDate(week[6]!.day,"year")}</small>
    <div className="food-days" role="group" aria-label="Food diary dates">
      {week.map((x,i)=><button key={x.day} type="button" aria-pressed={i===current}
        aria-label={fmtDate(x.day,"day")+(logged(x)?", logged":", no entries")} onClick={()=>selectDay(i)}>
        <span>{fmtDate(x.day,"day").slice(0,3)}</span><b>{Number(x.day.slice(-2))}</b>
      </button>)}
    </div>
    <section aria-live="polite">
      <div className="food-week"><h3>{fmtDate(d.day,"long")}</h3><small>{d.complete?"Marked complete":""}</small></div>
      {!logged(d)?<p>No food logged for this day.</p>:<>
        <div className="food-total">{calories(d.kcal)}</div>
        <dl>{([["Protein",d.protein],["Carbs",d.carbs],["Fat",d.fat]] as const).map(([label,n])=>
          <div key={label}><dt>{label}</dt><dd>{grams(n)}</dd></div>)}</dl>
        {!d.entries.length && <p>Daily totals only. No individual foods recorded.</p>}
        {d.entries.some(e=>e.kind==="kcal")&&<p>Some entries only include calories. Macro totals may be incomplete.</p>}
        {!!groups.length&&<small>Grouped by time logged in the UK</small>}
        {groups.map(group=><section key={group} className="food-period">
          <h4>{group}</h4>
          {d.entries.filter(e=>period(e.at)===group).map((e,i)=><div key={i} className="food-item">
            <div><strong>{e.name || (e.kind==="total"?"Daily totals":e.kind==="kcal"?"Calories only":"Macros")}</strong>
              <small>{e.at}{e.amount!=null?"  "+e.amount+" "+e.unit:""}</small>
              {e.kind!=="kcal"&&<small>{grams(e.protein)} protein, {grams(e.carbs)} carbs, {grams(e.fat)} fat</small>}
            </div><span>{calories(e.kcal)}</span>
          </div>)}
        </section>)}
      </>}
    </section>
  </div>;
}
