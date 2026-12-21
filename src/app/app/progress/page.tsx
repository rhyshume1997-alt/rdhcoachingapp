import { ClientShell } from "@/components/client/ClientShell";
import { Empty, List, ListRow, PageHeader } from "@/components/client/ui/Ui";
import { requireClient } from "@/server/auth";
import { together } from "@/server/db";
import { myProgress } from "@/server/live/client";
import { myRecords } from "@/server/live/motivation";
import Link from "next/link";
import { Achievement } from "@/components/client/Achievement";
import { myReactions, REACTION_LABEL } from "@/server/live/game";
import { setText } from "@/domain/engagement/hooks";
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
  const [p, r, reacted, h] = await together(who, () => Promise.all([myProgress(who), myRecords(who), myReactions(who), myProgressHooks(who)]));
  const [lead, ...others] = h.thenNow;
  const timeline = h.badges.flatMap(b => b.earnedOn ? [{title:b.title, day:b.earnedOn, id:b.id, group:b.group, how:b.how}] : [])
    .sort((a,b) => b.day.localeCompare(a.day));
  const earned = timeline.length;
  const event = (m: typeof timeline[number]) => <li key={m.id}>
    <details>
      <summary><time dateTime={m.day}>{fmt(m.day)}</time><strong>{m.title}</strong></summary>
      <p>{m.how}</p>
    <Achievement story={{label:m.group === "Time" ? "Membership milestone" : "Badge earned", title:m.title, date:fmt(m.day)}} />
    </details>
  </li>;
  return (
    <ClientShell active="progress" live wide>
      <PageHeader title="Progress" right={<Link className="top-text" href="/app/account#colour-theme">Colours</Link>} />
      <section className="section">
        <List><ListRow href="/app/progress/week" title="Your weekly review" sub="Training, strength, food and sleep over the last seven days" /></List>
      </section>
      <div className="sec-gap" />
      <div className="dk-grid">
      <section className="section dk-span strength-lead" aria-label="Strength progress">
        {lead ? <>
          <h2>{lead.name}</h2>
          <div className="strength-sets">
            <div><span>Last 4 weeks</span><strong>{setText(lead.now)}</strong></div>
            <div><span>{lead.ago}</span><strong>{setText(lead.then)}</strong></div>
          </div>
          <Achievement story={{label:"Then and now",title:lead.name,date:fmt(lead.now.date),numbers:setText(lead.then)+" to "+setText(lead.now)}} />
          <ThenNowList items={others} when="Now" label="More lifts" />
        </> : p.lifts.length ? <>
          <h2>{p.lifts[0]!.name}</h2>
          <div className="strength-sets"><div><span>Best recent set</span><strong>{setText(p.lifts[0]!.now)}</strong></div></div>
        </> : <Empty drawing="stopwatch" link={{ href: "/app/train", label: "Go to Train" }}>Log your first session to see your lifts here.</Empty>}
        {h.wrapped && <WrappedLink name={h.wrapped.name} />}
        <section className="journey-log" aria-label="Your timeline">
          <h2>Your timeline</h2>
          {earned ? <><ol>{timeline.slice(0,3).map(event)}</ol>
            {earned>3 && <details><summary>Earlier milestones ({earned-3})</summary><ol>{timeline.slice(3).map(event)}</ol></details>}</>
            : <p>Your first session, habit or check-in will appear here when you earn a badge.</p>}
          {p.startedOn && <p>Joined RDH on {fmt(p.startedOn)}</p>}
        </section>
      </section>
      <div className="sec-gap" />
      <section className="section">
        <div className="sec-head"><span className="label">Since you started</span>{p.startedOn && <span className="t-xs dim">{fmt(p.startedOn)}</span>}</div>
        <div className="lv-facts">
          <div><div className="v num">{p.sessions}</div><div className="k">{p.sessions === 1 ? "session logged" : "sessions logged"}</div></div>
          {r.planned > 0 && <div><div className={`v num ${r.weeksOnPlan > 0 ? "accent" : ""}`}>{r.weeksOnPlan}</div><div className="k">{r.weeksOnPlan === 1 ? "week on plan" : "weeks on plan"}</div></div>}
        </div>
        {r.planned > 0 && <p className="t-xs dim" style={{ marginTop: 0 }}>A week on plan is {r.planned} planned {r.planned === 1 ? "session" : "sessions"} done. Rest days count as on plan, and a quiet week never takes one away.</p>}
        {p.lifts.length > 0 && <details className="strength-history"><summary>All lift comparisons</summary>
          <table className="lv-tab">
            <thead><tr><th>Lift</th><th className="r">First weeks</th><th className="r">Last 4 weeks</th></tr></thead>
            <tbody>
              {p.lifts.map((l) => (
                <tr key={l.name}><td>{l.name}</td><td className="r">{kg(l.first.loadKg)}kg × {l.first.reps}</td><td className="r">{kg(l.now.loadKg)}kg × {l.now.reps}</td></tr>
              ))}
            </tbody>
          </table>
          <p className="t-xs dim">Best set each time, from your logs. Warm-ups and technique sets aren&apos;t counted.</p>
        </details>}
        <PlateTalkList items={h.plates} />
        {(h.thenNow.length > 0 || h.plates.length > 0) && <p className="t-xs dim">Comparisons use your best sets from 8 to 16 weeks ago and the last four weeks. Plate counts are per side.</p>}
      </section>
      <div className="sec-gap" />
      <section className="section" aria-label="Personal records">
        <div className="sec-head"><span className="label">Personal records</span><span className="t-xs dim">Last 4 weeks</span></div>
        {r.records.count === 0 ? (
          <Empty scene="pbs">Beat a weight or a rep count you&apos;ve logged before and it shows up here.</Empty>
        ) : (
          <>
            <p className="t-s" style={{ marginTop: 0 }}><b className="num">{r.records.count}</b> in the last four weeks. The latest on each lift:</p>
            <ul className="lv-prs">
              {r.records.latest.map((e) => (
                <li key={`${e.exerciseId}-${e.date}`}><div><div className="n">{e.name}</div><div className="s">{recordText(e.record)}</div>{reacted[`${e.exerciseId}:${e.date}`] ? <div className="lv-react">{REACTION_LABEL[reacted[`${e.exerciseId}:${e.date}`]!]} from Rhys</div> : <div className="lv-react">Well done on the new PB!, Rhys (automatic)</div>}<SharePr exercise={e.name} loadKg={e.record.loadKg} reps={e.record.reps} date={e.date} liftingLab /></div><span className="d">{short(e.date)}</span></li>
              ))}
            </ul>
          </>
        )}
        {r.records.count > 0 && <p className="t-xs dim">From your logged sets. Warm-ups and technique sets don&apos;t count, and a first go at a lift has nothing to beat yet.</p>}
      </section>
      <div className="sec-gap" />
      <section className="section dk-span">
        <List>
          <ListRow href="/app/badges" title="Level and badges" sub="Points, milestones and rewards" />
          <ListRow href="/app/roadmap" title="Your roadmap" sub="The phases Rhys has planned, and whether this one's on track" />
          <ListRow href="/app/goals" title="Your goals" sub="Rhys's targets and your own, mapped from your sets" />
        </List>
      </section>
      </div>
    </ClientShell>
  );
}
