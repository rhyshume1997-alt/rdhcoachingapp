import { ClientShell } from "@/components/client/ClientShell";
import Link from "next/link";
import { Empty, PageHeader } from "@/components/client/ui/Ui";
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
import { macroWeek } from "@/domain/nutrition/macro-week";
import { TOLERANCE } from "@/domain/nutrition/meal-plans";
import { weekdayOf } from "@/domain/coaching/plans";

export const metadata = { title: "Food" };

export default async function Page({ searchParams }: { searchParams: Promise<{ add?: string }> }) {
  const s = await requireClient();
  const who = { userId: s.userId, role: "client" as const, clientId: s.clientId };
  const [t, day, week, plan, td, recent, sp, past, cofid, meals, yesterday, complete] = await together(who, () => Promise.all([getToday(who), foodDay(who), foodWeek(who), hasMealPlan(who), myTrainingDays(who), recentScans(who), searchParams,
    pastNamedFoods(who), cofidFoods(who), mySavedMeals(who), yesterdayCount(who), foodDayComplete(who)]));
  const accuracy = t.targets ? macroWeek(week, t.targets, td) : null;
  const dayType = t.targets ? dayTypeFor({ targets: t.targets, weekday: weekdayOf(t.today), trainingDays: td, trainedToday: !!(t.doneToday || t.active) }) : "training";
  return (
    <ClientShell active="food" live wide>
      <PageHeader title="Food" right={plan ? <Link href="/app/meals" className="top-text">Your meal plan</Link> : undefined} />
      <section className="section" aria-label="Today">
        {!t.targets ? <Empty>Rhys hasn&apos;t set your targets yet. Your bars show here once they&apos;re in.</Empty> : (
          // ?add=1 (Today's "Add food") opens the Add food sheet straight away
          <LiveFoodLog complete={complete} key={day.today} today={day.today} entries={day.entries} targets={t.targets} dayType={dayType} recent={recent} openAdd={sp.add === "1"}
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
        {accuracy && week.length > 0 && (accuracy.percent == null
          ? <p className="t-s muted">Finish a day with all three macros logged to see your weekly accuracy.</p>
          : <details className="fl-copy">
              <summary><strong className="num">{accuracy.percent}%</strong> · All macros in range on {accuracy.hits} of {accuracy.count} complete days</summary>
              <p>Protein {accuracy.protein}/{accuracy.count} · Carbs {accuracy.carbs}/{accuracy.count} · Fat {accuracy.fat}/{accuracy.count}</p>
              <p className="t-s muted">Compared with your current plan. Training targets apply on scheduled days and days you trained. Without a schedule we use training targets if available. Manual switches on Food only change your daily view.</p>
              <p className="t-s muted">Within {TOLERANCE.protein}g protein, {TOLERANCE.carbs}g carbs and {TOLERANCE.fat}g fat. Only completed days with all three macros count.</p>
            </details>)}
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
