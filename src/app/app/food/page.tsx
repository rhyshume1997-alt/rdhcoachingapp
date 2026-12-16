import { ClientShell } from "@/components/client/ClientShell";
import { Empty, List, ListRow, PageHeader } from "@/components/client/ui/Ui";
import { FoodForm } from "@/components/live/LiveFood";
import { LiveFoodLog } from "@/components/live/LiveFoodLog";
import "@/components/client/onboarding.css";
import { requireClient } from "@/server/auth";
import { together } from "@/server/db";
import { foodDay, foodWeek, getToday, recentScans } from "@/server/live/client";
import { cofidFoods, mySavedMeals, pastNamedFoods, yesterdayCount } from "@/server/live/food-search";
import { hasMealPlan } from "@/server/live/meals";
import { foodDayComplete } from "@/server/live/food-day";
import { CompleteFoodDay } from "@/components/live/CompleteFoodDay";
import { myTrainingDays } from "@/server/live/reminders";
import { dayTypeFor, targetKcal } from "@/domain/nutrition/food-left";
import { weekdayOf } from "@/domain/coaching/plans";

export const metadata = { title: "Food" };

export default async function Page({ searchParams }: { searchParams: Promise<{ add?: string }> }) {
  const s = await requireClient();
  const who = { userId: s.userId, role: "client" as const, clientId: s.clientId };
  const [t, day, week, plan, td, recent, sp, past, cofid, meals, yesterday, complete] = await together(who, () => Promise.all([getToday(who), foodDay(who), foodWeek(who), hasMealPlan(who), myTrainingDays(who), recentScans(who), searchParams,
    pastNamedFoods(who), cofidFoods(who), mySavedMeals(who), yesterdayCount(who), foodDayComplete(who)]));
  const dayType = t.targets ? dayTypeFor({ targets: t.targets, weekday: weekdayOf(t.today), trainingDays: td, trainedToday: !!(t.doneToday || t.active) }) : "training";
  return (
    <ClientShell active="food" live wide>
      <PageHeader title="Food" />
      <section className="section" aria-label="Today">
        {!t.targets ? <Empty>Rhys hasn&apos;t set your targets yet. Your bars show here once they&apos;re in.</Empty> : (
          // ?add=1 (Today's "Add food") opens the Add food sheet straight away
          <LiveFoodLog key={day.today} today={day.today} entries={day.entries} targets={t.targets} dayType={dayType} recent={recent} openAdd={sp.add === "1"}
            past={past} cofid={cofid} meals={meals} yesterday={yesterday} />
        )}
        {t.targets && <CompleteFoodDay complete={complete} hasEntries={day.entries.length > 0} />}
        <details className="fl-copy" style={{ marginTop: 18 }}>
          <summary>Or copy the day&apos;s totals</summary>
          <p className="t-s muted" style={{ marginTop: 0 }}>From whatever you track food in. Rough is fine. This replaces anything logged above today.</p>
          <FoodForm today={t.foodToday} />
        </details>
      </section>
      {/* on a laptop: Rhys's targets beside the last 7 days */}
      <div className="dk-grid">
      {plan && (
        <>
          <div className="sec-gap" />
          <section className="section dk-span" aria-label="Meal plan">
            <List><ListRow href="/app/meals" title="Your meal plan" sub="Rhys's plan, with swaps" /></List>
          </section>
        </>
      )}
      {t.targets && (
        <>
          <div className="sec-gap" />
          <section className="section" aria-label="Your targets">
            <div className="sec-head"><span className="label">Rhys&apos;s targets</span></div>
            <table className="lv-tab">
              <thead><tr><th></th><th className="r">kcal</th><th className="r">Protein</th><th className="r">Carbs</th><th className="r">Fat</th></tr></thead>
              <tbody>
                {(["training", "rest"] as const).filter((k) => t.targets![k].daysPerWeek > 0).map((k) => {
                  const d = t.targets![k];
                  return <tr key={k}><td>{k === "training" ? "Training day" : "Rest day"}</td><td className="r">{targetKcal(d).toLocaleString("en-GB")}</td><td className="r">{d.proteinG}g</td><td className="r">{d.carbsG}g</td><td className="r">{d.fatG}g</td></tr>;
                })}
              </tbody>
            </table>
          </section>
        </>
      )}
      <div className="sec-gap" />
      <section className="section" aria-label="This week">
        <div className="sec-head"><span className="label">Last 7 days</span></div>
        {week.length === 0 ? <Empty drawing="bowl">Nothing logged yet. Add food above and the week builds up here.</Empty> : (
          <table className="lv-tab">
            <thead><tr><th>Day</th><th className="r">kcal</th><th className="r">Protein</th><th className="r">Carbs</th><th className="r">Fat</th></tr></thead>
            <tbody>{week.map((d) => <tr key={d.day}><td>{new Date(`${d.day}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric" })}</td><td className="r">{d.kcal ? d.kcal.toLocaleString("en-GB") : "–"}</td><td className="r">{d.proteinG ?? "–"}</td><td className="r">{d.carbsG ?? "–"}</td><td className="r">{d.fatG ?? "–"}</td></tr>)}</tbody>
          </table>
        )}
      </section>
      </div>
      <div className="sec-gap" />
    </ClientShell>
  );
}
