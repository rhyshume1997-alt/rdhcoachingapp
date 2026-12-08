import Link from "next/link";
import { ClientShell } from "@/components/client/ClientShell";
import { requireClient } from "@/server/auth";
import { recentSessions, workoutsFor } from "@/server/live/client";

export const metadata = { title: "Train" };
const fmt = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });

export default async function Page() {
  const s = await requireClient();
  const who = { userId: s.userId, role: "client" as const, clientId: s.clientId };
  const [workouts, recent] = await Promise.all([workoutsFor(who), recentSessions(who, 12)]);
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
        <Link href="/app/cardio" className="row" style={{ textDecoration: "none", borderTop: "1px solid var(--line)" }}>
          <div><div className="rt">Log cardio</div><div className="rs">A walk, a run, a class. Anything outside your plan</div></div><span aria-hidden>›</span>
        </Link>
      </section>
      <div className="sec-gap" />
      <section className="section" aria-label="Recent sessions">
        <div className="sec-head"><span className="label">Recent</span></div>
        <div className="lv-list">
          {recent.length === 0 && <p className="lv-empty">Nothing logged yet. Your sessions show up here.</p>}
          {recent.map((r) => (
            <div key={r.id} className="row">
              <span><span className="rt" style={{ display: "block" }}>{r.title}</span><span className="rs" style={{ display: "block" }}>{fmt(r.date)}{r.status === "active" ? " · in progress" : ""}</span></span>
              <span className="t-xs muted num">{r.sets} sets</span>
            </div>
          ))}
        </div>
      </section>
      <div className="sec-gap" />
    </ClientShell>
  );
}
