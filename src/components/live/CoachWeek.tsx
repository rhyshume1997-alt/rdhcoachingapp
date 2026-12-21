import {fmtDate} from "@/lib/dates";
import type {coachFortnight} from "@/server/live/coach-fortnight";

type Stats=Awaited<ReturnType<typeof coachFortnight>>;
type Average=Stats["now"]["weight"];
function reading(x:Average, unit:"kg"|"steps"|"sleep") {
  if(!x) return <span className="dim">No log</span>;
  const m=Math.round(x.value*60);
  const value=unit==="kg" ? x.value.toFixed(1)+" kg" : unit==="sleep" ? Math.floor(m/60)+"h "+m%60+"m" : Math.round(x.value).toLocaleString("en-GB");
  return <>{value}<small>{x.count} {x.count===1?"day":"days"}</small></>;
}
export function CoachWeek({stats}:{stats:Stats}) {
  const {now,before,start,end}=stats;
  const fields=[["Weight","weight","kg"],["Steps","steps","steps"],["Sleep","sleep","sleep"]] as const;
  return <section className="coach-week" aria-label="Weekly comparison">
    <h2>Last 7 days</h2><span>{fmtDate(start)} to {fmtDate(end)}</span>
    <table>
      <thead><tr><th scope="col">Activity</th><th scope="col">Previous 7</th><th scope="col">Last 7</th></tr></thead>
      <tbody>
        <tr><th scope="row">Sessions</th><td>{before.sessions}</td><td>{now.sessions}</td></tr>
        <tr><th scope="row">Food logged</th><td>{before.food} of 7 days</td><td>{now.food} of 7 days</td></tr>
        {(now.habits>0 || before.habits>0) && <tr><th scope="row">Habits done</th><td>{before.habits}</td><td>{now.habits}</td></tr>}
        {fields.map(([title,key,unit])=>(now[key] || before[key]) && <tr key={key}><th scope="row">Avg. {title.toLowerCase()}</th><td>{reading(before[key],unit)}</td><td>{reading(now[key],unit)}</td></tr>)}
      </tbody>
    </table>
  </section>;
}
