import Link from "next/link";
import { ClientShell } from "@/components/client/ClientShell";
import { requireClient } from "@/server/auth";
import { myProgress } from "@/server/live/client";
import { myRecords } from "@/server/live/motivation";
import { myGame, myReactions, REACTION_LABEL } from "@/server/live/game";
import { LevelBar } from "@/components/client/game/Game";
import { recordText } from "@/domain/engagement/motivation";
import { myProgressHooks } from "@/server/live/hooks";
import { PlateTalkList, SharePr, ThenNowList, WrappedLink } from "@/components/client/hooks/Hooks";

export const metadata = { title: "Progress" };
const fmt = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const short = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const kg = (n: number) => `${Number(n.toFixed(2))}`; // 41.25, never 41.3

export default async function Page() {
  const s = await requireClient();
  const who = { userId: s.userId, role: "client" as const, clientId: s.clientId };
  const [p, r, g, reacted, h] = await Promise.all([myProgress(who), myRecords(who), myGame(who), myReactions(who), myProgressHooks(who)]);
  const earned = g.badges.filter((b) => b.earnedOn).length;
  return (
    <ClientShell active="progress" live>
      <header className="app-top"><h1 className="d-l" style={{ margin: 0 }}>Progress</h1></header>
      <section className="section" aria-label="Your level">
        <LevelBar points={g.level.points} href="/app/badges" />
        <Link href="/app/badges" className="row" style={{ textDecoration: "none", borderTop: "1px solid var(--line)", marginTop: 14 }}>
          <span><span className="rt" style={{ display: "block" }}>Badges</span><span className="rs" style={{ display: "block" }}><span className="num">{earned} of {g.badges.length}</span> earned. See how points and badges work</span></span>
          <span aria-hidden>›</span>
        </Link>
        {h.wrapped && <WrappedLink name={h.wrapped.name} />}
      </section>
      <div className="sec-gap" />
      <section className="section">
        <div className="sec-head"><span className="label">Since you started</span>{p.startedOn && <span className="t-xs dim">{fmt(p.startedOn)}</span>}</div>
        <div className="lv-facts">
          <div><div className="v num">{p.sessions}</div><div className="k">{p.sessions === 1 ? "session logged" : "sessions logged"}</div></div>
          {r.planned > 0 && <div><div className={`v num ${r.weeksOnPlan > 0 ? "accent" : ""}`}>{r.weeksOnPlan}</div><div className="k">{r.weeksOnPlan === 1 ? "week on plan" : "weeks on plan"}</div></div>}
        </div>
        {r.planned > 0 && <p className="t-xs dim" style={{ marginTop: 0 }}>A week on plan is {r.planned} planned {r.planned === 1 ? "session" : "sessions"} done. Rest days count as on plan, and a quiet week never takes one away.</p>}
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
        <ThenNowList items={h.thenNow} when="Now" />
        <PlateTalkList items={h.plates} />
        {(h.thenNow.length > 0 || h.plates.length > 0) && <p className="t-xs dim">Then is your best set 8 to 16 weeks ago; now is your best in the last four weeks. Plates are counted on one side of the bar.</p>}
      </section>
      <div className="sec-gap" />
      <section className="section" aria-label="Personal records">
        <div className="sec-head"><span className="label">Personal records</span><span className="t-xs dim">Last 4 weeks</span></div>
        {r.records.count === 0 ? (
          <p className="lv-empty">Beat a weight or a rep count you&apos;ve logged before and it shows up here.</p>
        ) : (
          <>
            <p className="t-s" style={{ marginTop: 0 }}><b className="accent num">{r.records.count}</b> in the last four weeks. The latest on each lift:</p>
            <ul className="lv-prs">
              {r.records.latest.map((e) => (
                <li key={`${e.exerciseId}-${e.date}`}><div><div className="n">{e.name}</div><div className="s">{recordText(e.record)}</div>{reacted[`${e.exerciseId}:${e.date}`] && <div className="lv-react">{REACTION_LABEL[reacted[`${e.exerciseId}:${e.date}`]!]} from Rhys</div>}<SharePr exercise={e.name} loadKg={e.record.loadKg} reps={e.record.reps} date={e.date} /></div><span className="d">{short(e.date)}</span></li>
              ))}
            </ul>
          </>
        )}
        <p className="t-xs dim">From your logged sets. Warm-ups and technique sets don&apos;t count, and a first go at a lift has nothing to beat yet.</p>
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
