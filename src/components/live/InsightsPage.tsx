import Link from "next/link";
import type { ReactNode } from "react";
import { DAILY, PageHead } from "./PageHead";
import { Bars, Columns, Line, type Point } from "./InsightsCharts";
import { TierPrices } from "./TierPrices";
import { fmtDate } from "@/lib/dates";
import { line, money, monthsOf, PERIOD_LABEL, PERIOD_WORDS, PERIODS, type Period } from "@/domain/business/insights";
import type { Insights } from "@/server/live/insights";
import { Drawing } from "@/components/brand/Drawing";
import "./insights.css";

/**
 * Numbers: the business and coaching side in one place, for Rhys on the web. Everything is worked
 * out fresh when the page opens (see server/live/insights.ts). Wide screens get a dense grid; a
 * phone gets the same tiles one after another. Each tile has the number, then one plain sentence.
 */

const n = (v: number) => v.toLocaleString("en-GB");
const plural = (k: number, one: string, many = `${one}s`) => `${n(k)} ${k === 1 ? one : many}`;
const monthName = (m: string) => new Date(`${m}-01T12:00:00Z`).toLocaleString("en-GB", { month: "short", timeZone: "UTC" });
const monthYear = (m: string) => new Date(`${m}-01T12:00:00Z`).toLocaleString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
const months = (days: number | null) => (days == null ? "–" : `${monthsOf(days)}`);

function Tile({ label, value, unit, children, tone }: { label: string; value: ReactNode; unit?: string; children?: ReactNode; tone?: "attention" }) {
  return (
    <div className={`ins-t${tone ? ` ${tone}` : ""}`}>
      <div className="label">{label}</div>
      <div className="ins-v num">{value}{unit && <span className="ins-u">{unit}</span>}</div>
      {children && <p className="ins-s">{children}</p>}
    </div>
  );
}

function Section({ id, title, note, children }: { id: string; title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section className="ins-sec" aria-labelledby={id}>
      <div className="ins-h"><h2 id={id} className="d-s">{title}</h2>{note && <p className="dim">{note}</p>}</div>
      {children}
    </section>
  );
}

export function InsightsPage({ d }: { d: Insights }) {
  const w = PERIOD_WORDS[d.period];
  const c = d.clients, ck = d.checkins, r = d.results;
  const pctOr = (v: number | null) => (v == null ? "–" : n(v));
  const lastFull = d.months.filter((m) => !m.partial);
  const monthPts = (pick: (m: Insights["months"][number]) => number | null): Point[] =>
    d.months.map((m) => ({ key: m.month, label: monthYear(m.month), v: pick(m), note: m.partial ? "so far" : undefined }));
  const weekPts = (pts: { week: string; value: number | null; n: number }[], note: (n: number) => string): Point[] =>
    pts.map((p) => ({ key: p.week, label: `w/c ${fmtDate(p.week)}`, v: p.value, note: note(p.n) }));
  const churnLead = d.churn.months === 1
    ? (d.churn.avgNow == null ? null : `Churn was ${d.churn.avgNow}% last month`)
    : (d.churn.avgNow == null ? null : `Churn's averaged ${d.churn.avgNow}% a month over the last ${d.churn.months} months`);
  const prWords = r.prs.monthsN === 1 ? "last month" : `in the last ${r.prs.monthsN} full months`;
  const est = d.money.estimate;
  // nobody on the books yet, now or at the start: the page says so once, above the empty tiles
  const empty = c.active + c.paused + c.invited === 0 && c.onBooksAtStart === 0 && c.now.left === 0;

  return (
    <div className="ins">
      <PageHead
        eyebrow={DAILY}
        title="Numbers"
        sub={<>Worked out fresh from the app each time you open this. {PERIOD_LABEL[d.period]}, against {w.before}.</>}
        action={
          <nav className="ins-per" aria-label="Period">
            {PERIODS.map((p: Period) => (
              <Link key={p} href={`/rhys/insights?p=${p}`} aria-current={p === d.period ? "page" : undefined} prefetch={false}>{PERIOD_LABEL[p].replace("Last ", "")}</Link>
            ))}
          </nav>
        }
      />

      {empty && (
        <div className="ins-empty">
          <Drawing name="kettlebell" size={96} />
          <p>No numbers yet. They fill in as clients join and log their sessions.</p>
        </div>
      )}

      {/* ---------- clients and growth ---------- */}
      <Section id="ins-clients" title="Clients">
        <div className="ins-g">
          <Tile label="Active now" value={n(c.active)}>{plural(c.paused, "paused", "paused")}, {plural(c.invited, "invite")} not taken up yet.</Tile>
          <Tile label="New" value={n(c.now.joined)}>
            {line(`${plural(c.now.joined, "new client")} ${w.now}`, c.now.joined, c.before.joined)}
            {c.now.back > 0 && <> {plural(c.now.back, "past client")} came back.</>}
          </Tile>
          <Tile label="Left" value={n(c.now.left)}>{line(`${n(c.now.left)} left ${w.now}`, c.now.left, c.before.left)}</Tile>
          <Tile label="Net change" value={`${c.now.net > 0 ? "+" : ""}${n(c.now.net)}`}>
            {line(`${c.now.net >= 0 ? "Up" : "Down"} ${n(Math.abs(c.now.net))} overall`, c.now.net, c.before.net)} {n(c.onBooksAtStart)} on the books at the start.
          </Tile>
          <Tile label="Invites taken up" value={pctOr(c.invites.now.rate)} unit={c.invites.now.rate == null ? undefined : "%"}>
            {c.invites.now.invited === 0
              ? `No invites made ${w.now}.`
              : <>{n(c.invites.now.joined)} of {n(c.invites.now.invited)} invited joined{c.invites.now.avgDays != null && <>, {c.invites.now.avgDays === 1 ? "1 day" : `${c.invites.now.avgDays} days`} after the invite on average</>}.</>}
          </Tile>
        </div>
        <div className="ins-charts">
          <Columns title="New each month" points={monthPts((m) => m.joined + m.back)} partialLast />
          <Columns title="Left each month" points={monthPts((m) => m.left)} partialLast />
          <Line title="Churn each month" unit="%" points={lastFull.map((m) => ({ key: m.month, label: monthYear(m.month), v: m.churn, note: `${m.left} of ${m.start}` }))} />
        </div>
      </Section>

      {/* ---------- churn and retention ---------- */}
      <Section id="ins-churn" title="Churn and retention" note="Churn is who left in a month out of who was on the books on the 1st. Paused clients haven't left.">
        <div className="ins-g">
          <Tile label={d.churn.months === 1 ? "Churn last month" : "Churn a month"} value={pctOr(d.churn.avgNow)} unit={d.churn.avgNow == null ? undefined : "%"}>
            {churnLead ? line(churnLead, d.churn.avgNow, d.churn.avgBefore, "%") : "No churn figure yet: nobody was on the books at the start of those months."}
          </Tile>
          <Tile label="Time with you so far" value={months(d.tenure.current.avgDays)} unit=" months">
            {d.tenure.current.count ? `Average for the ${n(d.tenure.current.count)} on the books now. Median ${months(d.tenure.current.medianDays)} months.` : "Nobody on the books yet."}
          </Tile>
          <Tile label="Time with you, those who left" value={months(d.tenure.left.avgDays)} unit=" months">
            {d.tenure.left.count ? `Average for the ${n(d.tenure.left.count)} who've left. Median ${months(d.tenure.left.medianDays)} months.` : "Nobody's left yet."}
          </Tile>
          <Tile label="After a pause" value={d.pauses.pauses ? n(d.pauses.left) : "–"} unit={d.pauses.pauses ? ` of ${n(d.pauses.pauses)} left` : undefined}>
            {d.pauses.pauses
              ? `Of ${plural(d.pauses.pauses, "pause")}${d.pauses.since ? ` since ${fmtDate(d.pauses.since, "year")}` : ""}, ${n(d.pauses.left)} ended in leaving, ${n(d.pauses.back)} came back and ${n(d.pauses.still)} ${d.pauses.still === 1 ? "is" : "are"} still paused.`
              : "No pauses on record yet."}
          </Tile>
        </div>
        <Cohorts rows={d.cohorts} />
      </Section>

      {/* ---------- check-ins ---------- */}
      <Section id="ins-checkins" title="Check-ins" note="Due days are judged once the 2 days' grace has gone. Paused weeks don't count.">
        <div className="ins-g">
          <Tile label="Came in" value={pctOr(ck.now.sentPct)} unit={ck.now.sentPct == null ? undefined : "%"}>
            {ck.now.due ? line(`${n(ck.now.sent)} of ${n(ck.now.due)} due check-ins came in`, ck.now.sentPct, ck.before.sentPct, "%") : `None due ${w.now}.`}
          </Tile>
          <Tile label="On time" value={pctOr(ck.now.onTimePct)} unit={ck.now.onTimePct == null ? undefined : "%"}>
            {ck.now.sent ? line(`${n(ck.now.onTime)} of those came in on or before the day`, ck.now.onTimePct, ck.before.onTimePct, "%") : "Nothing to judge yet."}
          </Tile>
          <Tile label="Your reply time" value={ck.now.medianHours == null ? "–" : ck.now.medianHours} unit={ck.now.medianHours == null ? undefined : "h"}>
            {ck.now.medianHours == null ? `No replies ${w.now}.` : line(`Median ${ck.now.medianHours}h, and 9 in 10 within ${ck.now.p90Hours}h`, ck.now.medianHours, ck.before.medianHours, "h")}
          </Tile>
          <Tile label="Waiting now" value={n(ck.waiting)} tone={ck.oldest && ck.oldest.hours >= 48 ? "attention" : undefined}>
            {ck.oldest ? <>Oldest: <Link href={`/rhys/clients/${ck.oldest.clientId}`} prefetch={false}>{ck.oldest.name}</Link>, sent {ck.oldest.hours}h ago. <Link href="/rhys/check-ins">Check-ins</Link></> : "Nothing waiting."}
          </Tile>
          <Tile label="Replies with extras" value={pctOr(ck.now.anyExtraPct)} unit={ck.now.anyExtraPct == null ? undefined : "%"}>
            {ck.now.replies ? `Of ${plural(ck.now.replies, "reply", "replies")}: Loom ${pctOr(ck.now.loomPct)}%, numbers ${pctOr(ck.now.numbersPct)}%, photos ${pctOr(ck.now.photosPct)}%.` : "No replies yet."}
          </Tile>
        </div>
        <div className="ins-charts">
          <Line title="Median reply time by week sent" unit="h" points={weekPts(ck.trend, (k) => plural(k, "reply", "replies"))} />
        </div>
      </Section>

      {/* ---------- results ---------- */}
      <Section id="ins-results" title="Client results" note="Full weeks only. Sessions are capped at what you planned, so extra never counts. No bodyweight, no volume.">
        <div className="ins-g">
          <Tile label="Sessions done" value={pctOr(r.now.sessions.pct)} unit={r.now.sessions.pct == null ? undefined : "%"}>
            {r.now.sessions.planned ? line(`${n(r.now.sessions.done)} of ${n(r.now.sessions.planned)} planned sessions done`, r.now.sessions.pct, r.before.sessions.pct, "%") : "No planned sessions to count."}
          </Tile>
          <Tile label="Habits ticked" value={pctOr(r.now.habits.pct)} unit={r.now.habits.pct == null ? undefined : "%"}>
            {r.now.habits.due ? line(`${pctOr(r.now.habits.pct)}% of due habits ticked`, r.now.habits.pct, r.before.habits.pct, "%") : "No habits due."}
          </Tile>
          <Tile label="Food logged" value={pctOr(r.now.food.pct)} unit={r.now.food.pct == null ? undefined : "%"}>
            {r.now.food.of ? line(`Food logged on ${pctOr(r.now.food.pct)}% of days, for clients with targets`, r.now.food.pct, r.before.food.pct, "%") : "Nobody with food targets yet."}
          </Tile>
          <Tile label="Lifts going up" value={pctOr(r.lifts.now.pct)} unit={r.lifts.now.pct == null ? undefined : "%"}>
            {r.lifts.now.of ? line(`${n(r.lifts.now.up)} of ${n(r.lifts.now.of)} clients have more lifts up than not, last 4 weeks against the 4 before`, r.lifts.now.pct, r.lifts.before.pct, "%") : "Not enough training logged to compare yet."}
          </Tile>
          <Tile label="PRs" value={n(r.prs.now)}>{line(`${plural(r.prs.now, "PR")} ${prWords}`, r.prs.now, r.prs.before)}</Tile>
          <Tile label="Lift goals hit" value={n(r.goals.now)}>{line(`${plural(r.goals.now, "goal")} hit ${w.now}`, r.goals.now, r.goals.before)} {n(r.goals.open)} still open.</Tile>
        </div>
        <div className="ins-charts">
          <Bars title="Planned sessions done, per client" rows={r.buckets} />
          <Columns title="PRs each month" points={r.prs.months.map((m, i, a) => ({ key: m.month, label: monthYear(m.month), v: m.n, note: i === a.length - 1 ? "so far" : undefined }))} partialLast />
        </div>
        <p className="ins-foot dim">A PR is a lift's best weight or estimated 1RM in a month beating every month before it. Warm-ups and technique sets never count, and a lift's first month isn't a PR.</p>
      </Section>

      {/* ---------- risk ---------- */}
      <Section id="ins-risk" title="At risk" note="The same rules as Today: sessions or habits halving, missed check-ins, mood dropping, cancelling.">
        <div className="ins-split">
          <div>
            <div className="ins-g one">
              <Tile label="At risk now" value={n(d.risk.now.length)} tone={d.risk.now.length ? "attention" : undefined}>
                {d.risk.now.length ? <>Worked out the same way as <Link href="/rhys">Today</Link>.</> : "Nobody's flagged right now."}
              </Tile>
            </div>
            {d.risk.now.length > 0 && (
              <ul className="ins-risk">
                {d.risk.now.slice(0, 12).map((x) => (
                  <li key={x.clientId}><Link href={`/rhys/clients/${x.clientId}`} prefetch={false}>{x.name}</Link><span className="dim">{x.signals[0]?.text}{x.signals.length > 1 ? ` And ${x.signals.length - 1} more.` : ""}</span></li>
                ))}
                {d.risk.now.length > 12 && <li><Link href="/rhys">{d.risk.now.length - 12} more on Today</Link></li>}
              </ul>
            )}
          </div>
          <Line title="Flagged each Monday" points={weekPts(d.risk.trend, () => "")} />
        </div>
        <div className="ins-g">
          <Tile label="Past clients contacted" value={n(d.winback.contacted)}>{`${plural(d.winback.contacted, "past client")} contacted ${w.now}.`}</Tile>
          <Tile label="Came back" value={n(d.winback.backNow)}>{`${n(d.winback.backNow)} came back ${w.now}. `}{d.winback.cameBack ? `${plural(d.winback.cameBack, "past client")} you'd contacted came back after.` : "Nobody you've contacted has come back yet."}</Tile>
        </div>
      </Section>

      {/* ---------- proof ---------- */}
      <Section id="ins-proof" title="Proof and referrals">
        <div className="ins-g">
          <Tile label="Testimonials you can use" value={n(d.proof.testimonials[0])}>{line(`${plural(d.proof.testimonials[0], "testimonial")} with a yes to use ${w.now}`, d.proof.testimonials[0], d.proof.testimonials[1])}</Tile>
          <Tile label="Google review asks" value={n(d.proof.reviews[0])}>{line(`${plural(d.proof.reviews[0], "ask")} sent ${w.now}`, d.proof.reviews[0], d.proof.reviews[1])}</Tile>
          <Tile label="Team wins" value={n(d.proof.teamWins[0])}>{line(`${plural(d.proof.teamWins[0], "win")} posted ${w.now}`, d.proof.teamWins[0], d.proof.teamWins[1])}</Tile>
          <Tile label="Referrals" value="–">Referrals aren&apos;t tracked in the app yet, so there&apos;s nothing to count here.</Tile>
        </div>
      </Section>

      {/* ---------- money ---------- */}
      <Section id="ins-money" title="Money" note="Estimate from each client's price, or their tier's where they have none. Payments happen in Stripe or by hand, so nothing here comes from real payments.">
        <div className="ins-g">
          <Tile label="A month, estimated" value={est.monthlyPence == null ? "–" : money(est.monthlyPence)}>
            {est.monthlyPence == null ? "Put prices on your clients in Set up, Payments, or on your tiers below, to see this." : `From ${plural(est.priced, "active client")} at the prices you've set.${est.unpriced ? ` ${n(est.unpriced)} more with no price.` : ""}`}
          </Tile>
          <Tile label="A client a month" value={est.perClientPence == null ? "–" : money(est.perClientPence)}>Average across the priced active clients.</Tile>
          <Tile label="A client in total" value={est.lifetimePence == null ? "–" : money(est.lifetimePence)}>
            {est.lifetimePence == null ? "Needs prices and someone who's left." : `${est.lifetimeMonths} months, the average stay of those who've left, at ${money(est.perClientPence!)} a month.`}
          </Tile>
        </div>
        <TierPrices tiers={d.money.tiers} />
      </Section>

      {/* ---------- export ---------- */}
      <Section id="ins-export" title="Export" note="Spreadsheets of names, tiers and dates. No health data.">
        <div className="lv-acts">
          <a className="btn btn-line btn-sm" href="/api/rhys/insights?table=clients" download>Clients</a>
          <a className="btn btn-line btn-sm" href="/api/rhys/insights?table=churn" download>Churn by month</a>
          <a className="btn btn-line btn-sm" href="/api/rhys/insights?table=cohorts" download>Retention by start month</a>
        </div>
      </Section>
    </div>
  );
}

/** Retention by start month. One neutral hue, darker for more still here; the number's always written in the cell. */
function Cohorts({ rows }: { rows: Insights["cohorts"] }) {
  if (!rows.length) return <p className="dim">Retention by start month shows once clients have started.</p>;
  const cell = (v: number | null) => {
    if (v == null) return <td className="ins-co none"><span className="sr-only">not yet</span><span aria-hidden>–</span></td>;
    const k = Math.round(8 + (v / 100) * 62);
    return <td className="ins-co num" style={{ background: `color-mix(in srgb, var(--ink) ${k}%, var(--raise))`, color: k > 42 ? "var(--bg)" : "var(--ink)" }}>{v}%</td>;
  };
  return (
    <div className="ins-cohorts">
      <table>
        <caption>Still with you, by the month they started</caption>
        <thead><tr><th scope="col">Started</th><th scope="col" className="num">Clients</th><th scope="col">3 months</th><th scope="col">6 months</th><th scope="col">12 months</th></tr></thead>
        <tbody>
          {rows.map((x) => (
            <tr key={x.month}><th scope="row">{monthName(x.month)} {x.month.slice(0, 4)}</th><td className="num">{x.size}</td>{cell(x.m3)}{cell(x.m6)}{cell(x.m12)}</tr>
          ))}
        </tbody>
      </table>
      <p className="ins-foot dim">A cell fills in once everyone who started that month has had that long. A dot means not yet.</p>
    </div>
  );
}
