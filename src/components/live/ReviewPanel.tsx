import { pct, quote, type Review } from "@/domain/coaching/checkin-insights";
import { fmtDate } from "@/lib/dates";
import { MiniChart } from "./MiniChart";
import "./review.css";
import { OffPlanLine } from "./OffPlanLine";
import type { CheckinOffPlan } from "@/server/live/off-plan";

function Stat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return <div className="rv-stat"><span className="rv-sl">{label}</span><b className="num">{value}</b><span className="rv-ss">{sub}</span></div>;
}

/** "Their last 4 weeks", beside a check-in Rhys is replying to. Worked out fresh, never stored. */
export function ReviewPanel({ r, name, offPlan }: { r: Review; name: string; offPlan?: CheckinOffPlan }) {
  const s = r.sessions, h = r.habits, k = r.checkins, l = r.lifts;
  return (
    <section className="rv" aria-label={`${name}'s last 4 weeks`}>
      <div className="rv-h"><span className="label">Their last 4 weeks</span><span className="t-xs dim num">{fmtDate(r.from)} to {fmtDate(r.to)}</span></div>
      <div className="rv-stats">
        <Stat label="Sessions" value={s ? `${s.done} of ${s.planned}` : "–"} sub={s ? "planned, extra not counted" : r.fullWeeks ? "nothing planned" : "not a full week in yet"} />
        <Stat label="Habits" value={h ? `${pct(h.done, h.due)}%` : "–"} sub={h ? `${h.done} of ${h.due} ticked` : "none set"} />
        <Stat label="Check-ins" value={k ? `${k.onTime} of ${k.due}` : "–"} sub="sent on time" />
        <Stat label="Lifts gone up" value={l.of ? `${pct(l.up, l.of)}%` : "–"} sub={l.of ? `${l.up} of ${l.of}, best set vs the 4 weeks before` : "nothing to compare yet"} />
      </div>
      {l.risers.length > 0 && (
        <ul className="rv-list">
          {l.risers.map((x) => <li key={x.exerciseId}><b>{x.name}</b> <span className="num">{quote(x.now)}</span> <span className="dim">(was <span className="num">{quote(x.was)}</span>)</span></li>)}
        </ul>
      )}
      {offPlan && <OffPlanLine o={offPlan} />}
      {r.patterns.length > 0 && (
        <ul className="rv-list rv-pat" aria-label="Patterns">{r.patterns.map((p) => <li key={p}>{p}</li>)}</ul>
      )}
      {r.charts.length > 0 ? (
        <div className="mc-grid">{r.charts.map((c) => <MiniChart key={c.id} c={c} />)}</div>
      ) : (
        <p className="t-xs dim" style={{ margin: "8px 0 0" }}>Charts show up once there are two check-ins or two weeks of logs to draw.</p>
      )}
    </section>
  );
}
