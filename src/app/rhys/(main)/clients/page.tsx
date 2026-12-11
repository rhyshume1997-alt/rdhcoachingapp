import Link from "next/link";
import { AddClient } from "@/components/live/RhysForms";
import { ClientImport } from "@/components/live/ClientImport";
import { londonDate } from "@/server/env";
import { requireCoach } from "@/server/auth";
import { listClients, loadSetup } from "@/server/live/coach";

export const metadata = { title: "Clients" };
const ago = (iso: string | null) => {
  if (!iso) return null;
  const d = Math.floor((Date.now() - Date.parse(iso.length === 10 ? `${iso}T12:00:00Z` : iso)) / 86_400_000);
  return d <= 0 ? "today" : d === 1 ? "yesterday" : `${d} days ago`;
};

export default async function Page() {
  const s = await requireCoach();
  const [clients, { setup }] = await Promise.all([listClients(s), loadSetup(s)]);
  const current = clients.filter((c) => c.status !== "archived");
  const archived = clients.filter((c) => c.status === "archived");
  return (
    <>
      <div className="mh">
        <div>
          <div className="label">Your clients</div>
          <h1 className="d-xl" style={{ margin: "8px 0 0" }}>Clients</h1>
          <div className="sub">{current.length} current. Waiting check-ins first.</div>
        </div>
      </div>
      <section className="lv-sec">
        <h2 className="d-s">Add a client</h2>
        <AddClient tiers={setup.tiers.map((t) => ({ id: t.id, name: t.name }))} />
        <ClientImport tiers={setup.tiers.map((t) => ({ id: t.id, name: t.name }))} emails={current.map((c) => c.email ?? "").filter(Boolean)} today={londonDate()} />
      </section>
      <section className="lv-sec">
        {current.length === 0 && <p className="sub">No clients yet. Add one above, then send them their invite link.</p>}
        {current.map((c) => (
          <Link key={c.id} href={`/rhys/clients/${c.id}`} className="lv-row">
            <div>
              <div className="t">{c.name} <span className="t-xs dim">{c.tierName ?? "No tier"}</span></div>
              <div className="s">
                {!c.joined ? "Hasn't joined yet" : [
                  c.lastSession ? `Trained ${ago(c.lastSession)}` : "No sessions yet",
                  `${c.sessions14} in 14 days`,
                  c.lastCheckin ? `Check-in ${ago(c.lastCheckin)}` : null,
                  !c.hasProgramme ? "No programme" : null,
                  !c.hasTargets ? "No food targets" : null,
                ].filter(Boolean).join(" · ")}
              </div>
            </div>
            <div className="lv-acts">
              {c.status === "paused" && <span className="lv-pill">Paused</span>}
              {c.checkinWaiting > 0 && <span className="lv-pill hot">{c.checkinWaiting} check-in{c.checkinWaiting === 1 ? "" : "s"} waiting</span>}
            </div>
          </Link>
        ))}
      </section>
      {archived.length > 0 && (
        <section className="lv-sec">
          <h2 className="d-s">Archived</h2>
          {archived.map((c) => <Link key={c.id} href={`/rhys/clients/${c.id}`} className="lv-row"><div className="t">{c.name}</div><span className="lv-pill">Archived</span></Link>)}
        </section>
      )}
    </>
  );
}
