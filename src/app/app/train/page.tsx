import Link from "next/link";
import { ClientShell } from "@/components/client/ClientShell";
import { LiveOffPlan } from "@/components/live/LiveOffPlan";
import "@/components/client/off-plan.css";
import { mergeHistory } from "@/domain/engagement/off-plan";
import { requireClient } from "@/server/auth";
import { londonDate } from "@/server/env";
import { recentSessions, workoutsFor } from "@/server/live/client";
import { myOffPlan } from "@/server/live/off-plan";

export const metadata = { title: "Train" };
const fmt = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });

export default async function Page() {
  const s = await requireClient();
  const who = { userId: s.userId, role: "client" as const, clientId: s.clientId };
  const [workouts, recent, offPlan] = await Promise.all([workoutsFor(who), recentSessions(who, 12), myOffPlan(who)]);
  // plan sessions and off-plan ones in one list; off-plan ones say so, and never count toward the plan
  const history = mergeHistory(recent.map((r) => ({ id: r.id, date: r.date, title: r.title, sub: r.status === "active" ? "in progress" : "", offPlan: false, finished: r.status === "finished" })), offPlan).slice(0, 16);
  const sets = new Map(recent.map((r) => [r.id, r.sets]));
  return (
    <ClientShell active="train" live>
      <header className="app-top"><h1 className="d-l" style={{ margin: 0 }}>Train</h1></header>
      <section className="section" aria-label="Your workouts">
        <div className="sec-head"><span className="label">Your programme</span></div>
        <div className="lv-list">
          {workouts.length === 0 && <p className="lv-empty">Rhys hasn&apos;t published your programme yet.</p>}
          {workouts.map((w) => (
            <Link key={w.id} href={`/app/workout/${w.id}`} className="row" style={{ textDecoration: "none" }}>
              <span><span className="rt" style={{ display: "block" }}>{w.title}</span><span className="rs" style={{ display: "block" }}>{w.subtitle ? `${w.subtitle} · ` : ""}{w.exercises} exercises</span></span>
              <span className="t-xs muted">Start</span>
            </Link>
          ))}
        </div>
      </section>
      <div className="sec-gap" />
      <section className="section" aria-label="Extras">
        <LiveOffPlan today={londonDate()} />
        <Link href="/app/cardio" className="row" style={{ textDecoration: "none" }}>
          <div><div className="rt">Log cardio</div><div className="rs">A walk, a run, a swim. Against Rhys&apos;s number for the week</div></div><span aria-hidden>›</span>
        </Link>
      </section>
      <div className="sec-gap" />
      <section className="section" aria-label="Recent sessions">
        <div className="sec-head"><span className="label">Recent</span></div>
        <div className="lv-list">
          {history.length === 0 && <p className="lv-empty">Nothing logged yet. Your sessions show up here.</p>}
          {history.map((r) => (
            <div key={r.id} className="row">
              <span>
                <span className="rt" style={{ display: "block" }}>{r.title}{r.offPlan && <span className="op-tag">Off plan</span>}</span>
                <span className="rs" style={{ display: "block" }}>{fmt(r.date)}{r.sub ? ` · ${r.sub}` : ""}</span>
              </span>
              {!r.offPlan && <span className="t-xs muted num">{sets.get(r.id) ?? 0} sets</span>}
            </div>
          ))}
        </div>
      </section>
      <div className="sec-gap" />
    </ClientShell>
  );
}
