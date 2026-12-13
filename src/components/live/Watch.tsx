import Link from "next/link";
import { SIGNAL_COUNT, whatsAppHello, type RiskRow } from "@/domain/coaching/radar";
import type { Pattern } from "@/domain/coaching/patterns";
import { jumpText, winBackLink, type PastRow } from "@/domain/coaching/winback";
import { fmtDate } from "@/lib/dates";
import { GotItButton, PastActions, SpokeButton } from "./WatchButtons";
import "./watch.css";

/**
 * Rhys's At risk, Patterns and Past clients lists. Worked out on the server each time; these only
 * draw them. Nothing here is ever shown to a client, and nothing is sent: WhatsApp opens with a
 * hello Rhys can change before it goes.
 */

function PatternList({ clientId, items }: { clientId: string; items: Pattern[] }) {
  return (
    <ul className="wt-pat" aria-label="Patterns">
      {items.map((p) => (
        <li key={p.key}><span>{p.text}</span><GotItButton clientId={clientId} patternKey={p.key} label={p.text} /></li>
      ))}
    </ul>
  );
}

const WhatsApp = ({ href, name }: { href: string; name: string }) => (
  <a className="btn btn-line btn-sm" href={href} target="_blank" rel="noopener noreferrer" aria-label={`Message ${name} on WhatsApp`}>Message on WhatsApp</a>
);

export function AtRisk({ rows, nudges, patterns }: { rows: RiskRow[]; nudges: Record<string, string[]>; patterns: Record<string, Pattern[]> }) {
  if (!rows.length) return null;
  return (
    <section className="lv-sec" aria-label="At risk">
      <h2 className="d-s">At risk</h2>
      <p className="wt-lead">Fixed rules on their last 6 weeks of logs, most signals first. Only you see this.</p>
      {rows.map((r) => (
        <div key={r.clientId} className="wt-row">
          <div className="wt-main">
            <div className="wt-name">
              <Link href={`/rhys/clients/${r.clientId}`} prefetch={false}>{r.fullName ?? r.name}</Link>
              <span className="wt-score num" title={`${r.score} of the ${SIGNAL_COUNT} signals`}>{r.score} of {SIGNAL_COUNT}</span>
            </div>
            <ul className="wt-why">{r.signals.map((s) => <li key={s.id}>{s.text}</li>)}</ul>
            {(nudges[r.clientId] ?? []).map((l) => <div key={l} className="wt-also">{l}</div>)}
            {patterns[r.clientId]?.length ? <PatternList clientId={r.clientId} items={patterns[r.clientId]!} /> : null}
          </div>
          <div className="wt-acts">
            <WhatsApp href={whatsAppHello(r.name)} name={r.name} />
            <SpokeButton clientId={r.clientId} name={r.name} />
          </div>
        </div>
      ))}
    </section>
  );
}

export function Patterns({ rows }: { rows: { clientId: string; name: string; fullName?: string; patterns: Pattern[] }[] }) {
  if (!rows.length) return null;
  return (
    <section className="lv-sec" aria-label="Patterns">
      <h2 className="d-s">Patterns</h2>
      <p className="wt-lead">What their logs show at least 3 times. It says what happened, not why.</p>
      {rows.map((r) => (
        <div key={r.clientId} className="wt-row wt-row-p">
          <div className="wt-main">
            <div className="wt-name"><Link href={`/rhys/clients/${r.clientId}`} prefetch={false}>{r.fullName ?? r.name}</Link></div>
            <PatternList clientId={r.clientId} items={r.patterns} />
          </div>
        </div>
      ))}
    </section>
  );
}

const WHY: Record<PastRow["why"], string> = { archived: "Archived", ended: "Coaching ended", paused: "Paused" };

export function PastClients({ rows, today }: { rows: PastRow[]; today: string }) {
  return (
    <section className="lv-sec" aria-label="Past clients">
      {rows.length === 0 && <p className="sub">Nobody here. Archived clients, anyone whose coaching has ended, and anyone paused for a month show up here.</p>}
      {rows.map((r) => (
        <div key={r.clientId} className="wt-row">
          <div className="wt-main">
            <div className="wt-name"><Link href={`/rhys/clients/${r.clientId}`} prefetch={false}>{r.fullName ?? r.name}</Link></div>
            <div className="wt-meta">{WHY[r.why]} {fmtDate(r.stoppedOn, r.stoppedOn.slice(0, 4) === today.slice(0, 4) ? undefined : "year")} · with you {r.with}</div>
            {r.wins.length > 0 ? (
              <ul className="wt-why" aria-label="Their best lifts with you">{r.wins.map((w) => <li key={w.exerciseId} className="num">{jumpText(w)}</li>)}</ul>
            ) : <div className="wt-also">No lift to compare from their time with you.</div>}
            <div className="wt-also">{r.lastContact ? <>Last in touch {fmtDate(r.lastContact.on, "year")}{r.lastContact.note ? `: ${r.lastContact.note}` : ""}</> : "Not in touch since they stopped."}</div>
          </div>
          <div className="wt-acts">
            <WhatsApp href={winBackLink(r.name)} name={r.name} />
            <PastActions clientId={r.clientId} name={r.name} />
          </div>
        </div>
      ))}
    </section>
  );
}
