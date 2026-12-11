import { EFFORT_LABEL } from "@/domain/engagement/cardio";
import { describeOffPlan } from "@/domain/engagement/off-plan";
import { fmtDate } from "@/lib/dates";
import type { Who } from "@/server/db";
import { clientOffPlan } from "@/server/live/off-plan";
import "./off-plan-rhys.css";

/**
 * What a client did outside the plan, on Rhys's side only. Plain lines, no totals to chase, and a
 * flag when it's well over plan. The client never sees the flag.
 */

/** The "Off plan" section on a client's page: this week and last. */
export async function OffPlanSection({ coach, clientId, name }: { coach: Who; clientId: string; name: string }) {
  const d = await clientOffPlan(coach, clientId);
  if (!d) return null;
  const first = name.split(/\s+/)[0] ?? name;
  return (
    <section className="lv-sec" aria-label="Off plan">
      <h2 className="d-s">Off plan</h2>
      {d.entries.length === 0 ? <p className="sub">Nothing outside the plan in the last two weeks.</p> : (
        <>
          {d.week.flag && <p className="op-rhys-flag">This week: {d.week.flag}</p>}
          {d.lastWeek.flag && <p className="op-rhys-flag">Last week: {d.lastWeek.flag}</p>}
          <ul className="op-rhys-list">
            {d.entries.map((e) => {
              const what = describeOffPlan(e);
              return (
                <li key={e.id}>
                  <span className="op-rhys-d num">{fmtDate(e.date, "day")}</span>
                  <span>
                    <b>{what.charAt(0).toUpperCase() + what.slice(1)}</b>
                    <span className="t-xs dim">
                      {` · ${e.minutes} min`}{e.distanceKm ? ` · ${e.distanceKm} km` : ""}
                      {e.rpe ? ` · effort ${e.rpe}/10` : e.effort ? ` · ${EFFORT_LABEL[e.effort].split(",")[0]!.toLowerCase()}` : ""}
                    </span>
                    {e.note && <span className="op-rhys-note">&ldquo;{e.note}&rdquo;</span>}
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="t-xs dim" style={{ margin: "8px 0 0" }}>
            None of this counts toward {first}&apos;s planned sessions. Cardio counts toward your number{d.target ? ` (${d.target} min a week)` : ""}, up to it.
          </p>
        </>
      )}
    </section>
  );
}
