import { ClientShell } from "@/components/client/ClientShell";
import { FoodForm } from "@/components/live/LiveFood";
import "@/components/client/onboarding.css";
import { requireClient } from "@/server/auth";
import { foodWeek, getToday } from "@/server/live/client";
import { hasMealPlan } from "@/server/live/meals";
import Link from "next/link";

export const metadata = { title: "Food" };
const kcal = (p: number, c: number, f: number) => p * 4 + c * 4 + f * 9;

export default async function Page() {
  const s = await requireClient();
  const who = { userId: s.userId, role: "client" as const, clientId: s.clientId };
  const [t, week, plan] = await Promise.all([getToday(who), foodWeek(who), hasMealPlan(who)]);
  return (
    <ClientShell active="food" live>
      <header className="app-top"><h1 className="d-l" style={{ margin: 0 }}>Food</h1></header>
      <section className="section" aria-label="Your targets">
        <div className="sec-head"><span className="label">Rhys&apos;s targets</span></div>
        {!t.targets ? <p className="lv-empty">Rhys hasn&apos;t set your targets yet.</p> : (
          <table className="lv-tab">
            <thead><tr><th></th><th className="r">kcal</th><th className="r">Protein</th><th className="r">Carbs</th><th className="r">Fat</th></tr></thead>
            <tbody>
              {(["training", "rest"] as const).filter((k) => t.targets![k].daysPerWeek > 0).map((k) => {
                const d = t.targets![k];
                return <tr key={k}><td>{k === "training" ? "Training day" : "Rest day"}</td><td className="r">{kcal(d.proteinG, d.carbsG, d.fatG).toLocaleString("en-GB")}</td><td className="r">{d.proteinG}g</td><td className="r">{d.carbsG}g</td><td className="r">{d.fatG}g</td></tr>;
              })}
            </tbody>
          </table>
        )}
      </section>
      {plan && (
        <section className="section" aria-label="Meal plan">
          <Link href="/app/meals" className="row" style={{ textDecoration: "none", borderTop: "1px solid var(--line)" }}>
            <div><div className="rt">Your meal plan</div><div className="rs">What Rhys has planned, with swaps that keep the numbers</div></div><span aria-hidden>›</span>
          </Link>
        </section>
      )}
      <div className="sec-gap" />
      <section className="section" aria-label="Log today">
        <div className="sec-head"><span className="label">Today&apos;s totals</span></div>
        <p className="t-s muted" style={{ marginTop: 0 }}>Copy the day&apos;s totals from whatever you track food in. Rough is fine.</p>
        <FoodForm today={t.foodToday} />
      </section>
      <div className="sec-gap" />
      <section className="section" aria-label="This week">
        <div className="sec-head"><span className="label">Last 7 days</span></div>
        {week.length === 0 ? <p className="lv-empty">Nothing logged yet.</p> : (
          <table className="lv-tab">
            <thead><tr><th>Day</th><th className="r">Protein</th><th className="r">Carbs</th><th className="r">Fat</th></tr></thead>
            <tbody>{week.map((d) => <tr key={d.day}><td>{new Date(`${d.day}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric" })}</td><td className="r">{d.proteinG ?? "–"}</td><td className="r">{d.carbsG ?? "–"}</td><td className="r">{d.fatG ?? "–"}</td></tr>)}</tbody>
          </table>
        )}
      </section>
      <div className="sec-gap" />
    </ClientShell>
  );
}
