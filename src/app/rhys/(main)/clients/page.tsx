import { ClientFinder } from "@/components/live/ClientFinder";
import Link from "next/link";
import { LinkPending } from "@/components/live/LinkPending";
import { CoachHeader } from "@/components/live/CoachIdentity";
import { AddClient } from "@/components/live/RhysForms";
import { ClientImport } from "@/components/live/ClientImport";
import { daysBetween, fmtDate } from "@/lib/dates";
import { londonDate } from "@/server/env";
import { canEmailSignIn, requireCoach } from "@/server/auth";
import { together } from "@/server/db";
import { listClients, tierOptions, type ClientRow } from "@/server/live/coach";
import { pastClients } from "@/server/live/winback";
import { PastClients } from "@/components/live/Watch";

export const metadata = { title: "Clients" };

const ago = (iso: string | null, today: string) => {
  if (!iso) return null;
  const d = daysBetween(iso, today);
  return d <= 0 ? "Today" : d === 1 ? "Yesterday" : `${d} days ago`;
};

function Row({ c, today }: { c: ClientRow; today: string }) {
  const planned = c.plannedWeek * 2;
  const notes = [!c.joined ? "Hasn't joined yet" : null, c.status === "paused" ? "Paused" : null, c.joined && !c.hasProgramme ? "No programme" : null, c.joined && !c.hasTargets ? "No food targets" : null].filter(Boolean);
  return (
    <Link href={`/rhys/clients/${c.id}`} prefetch={false} className="cl-tr">
      <span className="coach-person">
        <span><span className="nm">{c.fullName}</span>{notes.length > 0 && <span className="s">{notes.join(", ")}</span>}</span>
      </span>
      <span className="muted">{c.tierName ?? <span className="dim">No tier</span>}</span>
      <span>{c.joined ? ago(c.lastSession, today) ?? <span className="dim">Not yet</span> : <span className="dim">–</span>}</span>
      <span className="num">{c.joined ? (planned ? `${c.sessions14} of ${planned}` : `${c.sessions14}`) : <span className="dim">–</span>}</span>
      <span>
        {c.checkinWaiting > 0 ? <span className="chip accent">{c.checkinWaiting === 1 ? "Waiting" : `${c.checkinWaiting} waiting`}</span>
          : c.lastCheckin ? <span className="muted">Last sent {fmtDate(c.lastCheckin)}</span> : <span className="dim">None yet</span>}
      </span>
      <LinkPending />
    </Link>
  );
}

export default async function Page({ searchParams }: { searchParams: Promise<{ add?: string; import?: string; past?: string }> }) {
  const s = await requireCoach();
  const today = londonDate();
  const sp = await searchParams;
  const [clients, tiers, past] = await together(s, () => Promise.all([
    listClients(s), sp.add != null || sp.import != null ? tierOptions(s) : [], pastClients(s, today),
  ]));
  const current = clients.filter((c) => c.status !== "archived");
  const archived = clients.filter((c) => c.status === "archived");
  const adding = sp.add != null;
  const importing = sp.import != null;
  return (
    <>
      <CoachHeader title="Clients" summary={current.length ? "Find a client or see who needs a reply." : "Add your first client to get started."} />
      <div className="coach-client-actions">
        {!adding && <Link className="lv-link" href="/rhys/clients?add">Add client</Link>}
        <Link className="lv-link" href="/rhys/clients?import">Bring clients across</Link>
      </div>

      <nav className="wt-tabs" aria-label="Which clients">
        <Link href="/rhys/clients" aria-current={sp.past == null ? "page" : undefined}>Current<span className="n num">{current.length}</span></Link>
        <Link href="/rhys/clients?past" aria-current={sp.past != null ? "page" : undefined}>Past clients<span className="n num">{past.length}</span></Link>
      </nav>
      {sp.past != null ? <PastClients rows={past} today={today} /> : <>
      {adding && <section className="lv-sec"><AddClient tiers={tiers} canEmail={canEmailSignIn()} /></section>}
      {importing && (
        <section className="lv-sec lv-narrow" aria-label="Bring clients across">
          <div className="ck-h"><h2 className="d-s" style={{ margin: 0 }}>Bring clients across</h2><Link className="btn btn-ghost btn-sm" href="/rhys/clients">Close</Link></div>
          <ClientImport tiers={tiers} emails={current.map((c) => c.email ?? "").filter(Boolean)} today={today} />
        </section>
      )}

      <section className="lv-sec" aria-label="Your clients">
        {current.length === 0 ? <p className="sub">No clients yet. Use Add client, then send them their invite link.</p> : (
          <ClientFinder rows={current.map(c=>({id:c.id,name:c.fullName,waiting:c.checkinWaiting>0,row:<Row c={c} today={today} />}))} header={
            <div className="cl-tr th" aria-hidden>
              <span>Name</span><span>Tier</span><span>Last trained</span>
              <span title="Finished sessions in the last 14 days, against what you planned">Sessions, 2 weeks</span><span>Check-in</span>
            </div>
          } />
        )}
      </section>
      {archived.length > 0 && (
        <details className="review-fold">
          <summary>Archived ({archived.length})</summary>
          {archived.map((c) => <Link key={c.id} href={`/rhys/clients/${c.id}`} prefetch={false} className="lv-row"><div className="t">{c.fullName}</div><span className="lv-pill">Archived</span></Link>)}
        </details>
      )}
      </>}
    </>
  );
}
