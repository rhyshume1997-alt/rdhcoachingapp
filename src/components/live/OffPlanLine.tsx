import type { CheckinOffPlan } from "@/server/live/off-plan";
import "./off-plan-rhys.css";

/** One line under "Their last 4 weeks" on a check-in. */
export function OffPlanLine({ o }: { o: CheckinOffPlan }) {
  if (!o.summary && !o.flag) return null;
  return (
    <div className="op-rhys-line" aria-label="Off plan this week">
      {o.summary && <p className="t-s" style={{ margin: 0 }}>{o.summary}.</p>}
      {o.flag && <p className="op-rhys-flag">{o.flag}</p>}
    </div>
  );
}
