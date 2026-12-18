import Link from "next/link";
import { ClientShell } from "@/components/client/ClientShell";
import { PageHeader } from "@/components/client/ui/Ui";
import { requireClient } from "@/server/auth";
import { weeklyReview } from "@/server/live/weekly-review";
import { TOLERANCE } from "@/domain/nutrition/meal-plans";
import "./week.css";

export const metadata = { title: "Weekly review" };
const date = (day: string, options: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" }) =>
  new Date(day + "T12:00:00Z").toLocaleDateString("en-GB", { ...options, timeZone: "UTC" });
const duration = (min: number) => Math.floor(min / 60) + "h " + min % 60 + "m";
const sessions = (n: number) => n === 1 ? "1 session" : n + " sessions";

export default async function Page({ searchParams }: { searchParams: Promise<{ back?: string }> }) {
  const s = await requireClient();
  const back = Number((await searchParams).back);
  const offset = Number.isInteger(back) && back > 0 && back <= 52 ? back : 0;
  const w = await weeklyReview({ userId:s.userId, role:"client", clientId:s.clientId }, offset);
  const { now, prior, food } = w;
  return <ClientShell active="progress" live>
    <PageHeader back={{ href:"/app/progress", label:"Progress" }} title="Weekly review" />
    <article className="section week-report">
      <nav aria-label="Review dates">
        {offset < 52 ? <Link prefetch={false} href={`?back=${offset+1}`}>Earlier</Link> : <span />}
        <strong>{date(w.start)} to {date(w.end)} {w.end.slice(0,4)}</strong>
        {offset ? <Link prefetch={false} href={`?back=${offset-1}`}>Later</Link> : <span />}
      </nav>
      <h2>{sessions(now.sessions)}</h2>
      <p>{prior.sessions ? sessions(prior.sessions) + " the week before" : "No sessions logged the week before"}</p>
      <ol aria-label="Finished workouts">{w.current.map(d =>
        <li key={d.day} data-active={d.sessions > 0 || undefined}>
          <span className="sr-only">{date(d.day)}, {sessions(d.sessions)}</span>
          <span aria-hidden>{date(d.day,{weekday:"short"})}</span>
          <b aria-hidden>{d.sessions || "·"}</b>
        </li>)}</ol>
      <section>
        <h3>Strength</h3>
        {w.gains.length ? w.gains.map(({before,after}) =>
          <div key={after.id} className="week-lift">
            <strong>{after.name}</strong>
            <p>{after.kg} kg × {after.reps} <span>from {before.kg} kg × {before.reps}</span></p>
          </div>) : <p>No increases to show at the same weight or rep count as the previous week.</p>}
      </section>
      <section>
        <h3>Nutrition</h3>
        {food && food.percent != null ? <>
          <p><strong>{food.percent}%</strong> · All macros in range on {food.hits} of {food.count} complete {food.count === 1 ? "day" : "days"}</p>
          <details><summary>View breakdown</summary>
            <p>Protein {food.protein}/{food.count} · Carbs {food.carbs}/{food.count} · Fat {food.fat}/{food.count}</p>
            <p>Based on your current plan, within {TOLERANCE.protein}g of protein, {TOLERANCE.carbs}g of carbs and {TOLERANCE.fat}g of fat. Only completed days with all three macros count. Training targets apply on scheduled or trained days, or by default without a schedule. Manual day switches only affect the daily view.</p>
          </details>
        </> : <p>{food ? "No complete days with all three macros logged." : "Your macro comparison will appear once you have targets."}</p>}
      </section>
      <section>
        <h3>Sleep</h3>
        {now.sleep == null ? <p>No sleep logged this week.</p> : <>
          <p><strong>{duration(now.sleep)}</strong> average across {now.nights} {now.nights === 1 ? "night" : "nights"}</p>
          {prior.sleep != null && <p>{duration(prior.sleep)} the week before across {prior.nights} {prior.nights === 1 ? "night" : "nights"}</p>}
        </>}
      </section>
      <section>
        <h3>For your next check-in</h3>
        <p>{w.gains.length ? `What helped on ${w.gains[0]!.after.name}? Tell Rhys what clicked and which lift you want to work on next.`
          : !now.sessions ? "What would make your next session easier to fit in? Talk it through with Rhys."
          : "Pick one set that felt good and one you found difficult. Rhys can help you decide what to change."}</p>
        <Link className="week-return" href="/app/check-in">Check in with Rhys</Link>
      </section>
    </article>
  </ClientShell>;
}
