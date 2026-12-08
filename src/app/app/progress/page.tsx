import Link from "next/link";
import { ClientShell } from "@/components/client/ClientShell";
import { requireClient } from "@/server/auth";
import { myProgress } from "@/server/live/client";

export const metadata = { title: "Progress" };
const fmt = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const kg = (n: number) => (Number.isInteger(n) ? `${n}` : n.toFixed(1));

export default async function Page() {
  const s = await requireClient();
  const p = await myProgress({ userId: s.userId, role: "client", clientId: s.clientId });
  return (
    <ClientShell active="progress" live>
      <header className="app-top"><h1 className="d-l" style={{ margin: 0 }}>Progress</h1></header>
      <section className="section">
        <div className="sec-head"><span className="label">Since you started</span>{p.startedOn && <span className="t-xs dim">{fmt(p.startedOn)}</span>}</div>
        <p className="t-s muted" style={{ marginTop: 0 }}>{p.sessions} {p.sessions === 1 ? "session" : "sessions"} logged.</p>
        {p.lifts.length === 0 ? (
          <p className="lv-empty">Your lifts, then and now, show up here after a few weeks of logging.</p>
        ) : (
          <table className="lv-tab">
            <thead><tr><th>Lift</th><th className="r">First weeks</th><th className="r">Last 4 weeks</th></tr></thead>
            <tbody>
              {p.lifts.map((l) => (
                <tr key={l.name}><td>{l.name}</td><td className="r">{kg(l.first.loadKg)}kg × {l.first.reps}</td><td className="r">{kg(l.now.loadKg)}kg × {l.now.reps}</td></tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="t-xs dim">Best set each time, from your logs. Warm-ups and technique sets aren&apos;t counted.</p>
      </section>
      <div className="sec-gap" />
      <section className="section">
        <Link href="/app/roadmap" className="row" style={{ textDecoration: "none", borderTop: "1px solid var(--line)" }}>
          <div><div className="rt">Your roadmap</div><div className="rs">The phases Rhys has planned, and whether this one&apos;s on track</div></div><span aria-hidden>›</span>
        </Link>
        <Link href="/app/goals" className="row" style={{ textDecoration: "none", borderTop: "1px solid var(--line)" }}>
          <div><div className="rt">Your goals</div><div className="rs">Rhys&apos;s targets and your own, mapped from your sets</div></div><span aria-hidden>›</span>
        </Link>
      </section>
    </ClientShell>
  );
}
