import Link from "next/link";
import { fmtDate } from "@/lib/dates";
import { requireCoach } from "@/server/auth";
import { todayBoard } from "@/server/live/today";
import { RhysRecords } from "@/components/live/RhysRecords";
import { proofSuggestionCount } from "@/server/live/proof";
import { AtRisk, Patterns } from "@/components/live/Watch";
import { Walkthrough } from "@/components/live/Walkthrough";
import { RHYS_WALK } from "@/domain/coaching/walkthrough";
import { startsNow } from "@/server/live/walkthrough";
import { Drawing } from "@/components/brand/Drawing";
import { PushAuto } from "@/components/live/PushAuto";
import { pushConfigured, vapidPublicKey } from "@/server/push";
import { Wordmark } from "@/components/brand/Wordmark";
import { ClientInitials, CoachWave } from "@/components/live/CoachIdentity";
import { LinkPending } from "@/components/live/LinkPending";
import { MovedUpGotIt } from "@/components/live/LadderButtons";
import { noticeLines } from "@/components/live/notice-lines";
import { TodayGoalRow } from "@/components/live/TodayGoals";
import "@/components/live/payments.css";

export const metadata = { title: "Today" };

const ago = (iso: string) => {
  const h = Math.floor((Date.now() - Date.parse(iso)) / 3_600_000);
  if (h < 1) return "just now";
  if (h < 24) return `${h} hour${h === 1 ? "" : "s"} ago`;
  const d = Math.floor(h / 24);
  return d === 1 ? "yesterday" : `${d} days ago`;
};
const longDate = (iso: string) => fmtDate(iso, "long");
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Rhys's first screen: who needs Rhys today, then what's booked and who's trained, then PRs and the rest. */
export default async function Page({ searchParams }: { searchParams: Promise<{ tour?: string }> }) {
  const s = await requireCoach();
  // the first-login walkthrough: whether it starts by itself on this visit (read only), or "Show me round again"
  const [b, proof, walk, sp] = await Promise.all([todayBoard(s), proofSuggestionCount(s).catch(() => 0), startsNow(s, s.tokenHash).catch(() => false), searchParams]);
  const grouped = Object.values(b.alerts.reduce<Record<string, { id: string; name: string; lines: string[] }>>((m, a) => {
    (m[a.clientId] ??= { id: a.clientId, name: a.name, lines: [] }).lines.push(a.text);
    return m;
  }, {}));
  // someone at risk shows once: their nudges go under their At risk row
  const atRisk = new Set(b.risk.map((r) => r.clientId));
  const people = grouped.filter((p) => !atRisk.has(p.id));
  const nudges = Object.fromEntries(grouped.filter((p) => atRisk.has(p.id)).map((p) => [p.id, p.lines]));
  const needs = new Set([...b.checkins.map((x) => x.clientId), ...b.goals.map((x) => x.clientId), ...people.map((x) => x.id), ...atRisk]).size;
  const todays = b.bookings.filter((x) => x.date === b.today);
  const tomorrows = b.bookings.filter((x) => x.date !== b.today);
  const fresh = b.records.filter((r) => !r.reaction).length;
  const nothing = !needs && !b.bookings.length && !b.trained.length && !b.records.length && !b.patterns.length && !b.movedUp.length && !b.notices.length;

  return (
    <>
      <div className="coach-mast">
        <Wordmark height={23} />
        <div className="coach-shortcuts">
          <Walkthrough steps={RHYS_WALK} auto={walk} replay={sp.tour === "1"} home="/rhys" />
          <Link href="/rhys/settings" className="btn btn-line">Appearance</Link>
        </div>
      </div>
      <header className="coach-brief">
        <CoachWave />
        <time dateTime={b.today}>{longDate(b.today)}</time>
        <h1 className="d-xxl">Today</h1>
        <p>{needs ? `${plural(needs, "person needs", "people need")} you.` : "Nobody needs you right now."}</p>
        <div className="coach-figures">
          <Link href="/rhys/check-ins"><b>{b.checkins.length}</b>To reply<LinkPending /></Link>
          <Link href="/rhys/bookings"><b>{todays.length}</b>Booked<LinkPending /></Link>
          {b.trained.length
            ? <a href="#trained-today"><b>{b.trained.length}</b>Trained</a>
            : <span><b>0</b>Trained</span>}
        </div>
      </header>
      {pushConfigured() && <PushAuto vapidKey={vapidPublicKey()} who="rhys" />}

      {/* one column, or two side by side on a big screen (rhys.css) */}
      <div className="lv-today">
      {nothing && (
        <section className="lv-sec coach-clear">
          <h2 className="d-s">Your day is clear</h2>
          <p className="sub">New check-ins and goals will appear here.</p>
          <Link className="btn btn-line" href="/rhys/clients">See all your clients</Link>
        </section>
      )}

      {b.checkins.length > 0 && (
        <section className="lv-sec coach-inbox" aria-label="Check-ins to reply to">
          <h2 className="d-s">Check-ins to reply to</h2>
          {b.checkins.map((k) => (
            <Link key={k.id} href={`/rhys/check-ins#ck-${k.id}`} className="lv-row">
              <ClientInitials name={k.name} />
              <div><div className="t">{k.name}</div><div className="s">Sent {ago(k.submittedAt)}</div></div>
              <span className="btn btn-accent btn-sm">Reply</span>
              <LinkPending />
            </Link>
          ))}
        </section>
      )}

      {b.goals.length > 0 && (
        <section className="lv-sec" aria-label="Goals to agree">
          <h2 className="d-s">Goals to agree</h2>
          {b.goals.map((g) => <TodayGoalRow key={g.id} g={g} />)}
        </section>
      )}

      {b.movedUp.length > 0 && (
        <section className="lv-sec" aria-label="Moved up">
          <h2 className="d-s">Moved up</h2>
          <p className="sub" style={{ marginTop: -6 }}>Met every rule, so the app moved them up a tier. Their new check-in and habits are theirs now.</p>
          {b.movedUp.map((m) => (
            <Link key={m.id} href={`/rhys/clients/${m.clientId}#moving-up`} prefetch={false} className="lv-row">
              <div><div className="t">{m.name} moved up to {m.tier}.</div><div className="s">{fmtDate(m.on, "day")}</div></div>
              <span />
            </Link>
          ))}
          <div style={{ marginTop: 8 }}><MovedUpGotIt ids={b.movedUp.map((m) => m.id)} /></div>
        </section>
      )}

      {b.notices.length > 0 && (
        <section className="lv-sec" aria-label="Given notice">
          <h2 className="d-s">Given notice</h2>
          {b.notices.map((n) => {
            const l = noticeLines(n, b.today);
            return (
              <Link key={n.id} href={`/rhys/clients/${n.clientId}#payments`} prefetch={false} className="lv-row">
                <div><div className="t">{n.name}</div><div className="s">{l.main}</div>{l.stripe && <div className={`pay-state${l.warn ? " warn" : ""}`}>{l.stripe}</div>}</div>
                <span />
              </Link>
            );
          })}
        </section>
      )}

      <AtRisk rows={b.risk} nudges={nudges} patterns={b.riskPatterns} />

      {people.length > 0 && (
        <section className="lv-sec" aria-label="Worth a message">
          <h2 className="d-s">Worth a message</h2>
          {people.map((p) => (
            <Link key={p.id} href={`/rhys/clients/${p.id}`} prefetch={false} className="lv-row">
              <div><div className="t">{p.name}</div>{p.lines.map((l) => <div key={l} className="s">{l}</div>)}</div>
              <span />
            </Link>
          ))}
        </section>
      )}

      {b.bookings.length > 0 && (
        <section className="lv-sec" aria-label="Sessions">
          <h2 className="d-s">Sessions</h2>
          {[["Today", todays], ["Tomorrow", tomorrows]].map(([label, list]) => (list as typeof todays).length > 0 && (
            <div key={label as string}>
              <div className="label" style={{ margin: "14px 0 2px" }}>{label as string}</div>
              {(list as typeof todays).map((x) => (
                <Link key={x.id} href={`/rhys/bookings?booking=${x.id}`} prefetch={false} className="lv-row">
                  <div><div className="t"><span className="num">{x.start}</span> · {x.name}</div><div className="s">{x.session} · {x.minutes} min</div></div>
                  <span />
                </Link>
              ))}
            </div>
          ))}
        </section>
      )}

      {b.trained.length > 0 && (
        <section id="trained-today" className="lv-sec" aria-label="Trained today">
          <h2 className="d-s">Trained today</h2>
          {b.trained.map((t) => (
            <Link key={t.id} href={`/rhys/clients/${t.clientId}`} prefetch={false} className="lv-row">
              <div><div className="t">{t.name}</div><div className="s">{t.title}</div></div>
              <span />
            </Link>
          ))}
        </section>
      )}

      {b.records.length > 0 && (
        <section className="lv-sec" aria-label="New PRs">
          <h2 className="d-s">New PRs</h2>
          <p className="sub">{fresh ? `${plural(fresh, "PR")} from the last week. Tap 🔥 or Strong AF and they'll hear it from you. Nothing goes unless you tap.` : "You've reacted to every PR from the last week."}</p>
          <RhysRecords records={b.records} today={b.today} />
        </section>
      )}

      <Patterns rows={b.patterns} />

      {(b.past > 0 || proof > 0) && <div className="lv-sec coach-follow">
      <h2 className="d-s">Follow-ups</h2>
      {b.past > 0 && (
        <section className="lv-sec" aria-label="Past clients">
          <Link href="/rhys/clients?past" className="lv-row">
            <div><div className="t">Past clients</div><div className="s">{plural(b.past, "person", "people")} you could say hello to</div></div>
            <span className="coach-count num">{b.past}</span>
          </Link>
        </section>
      )}

      {proof > 0 && (
        <section className="lv-sec" aria-label="Reviews and wins">
          <Link href="/rhys/proof" className="lv-row">
            <div><div className="t">Reviews &amp; wins</div><div className="s">{plural(proof, "ask")} worth making</div></div>
            <span className="coach-count num">{proof}</span>
          </Link>
        </section>
      )}
      </div>}
      </div>
    </>
  );
}
