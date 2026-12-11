import Link from "next/link";
import { notFound } from "next/navigation";
import { CheckinView } from "@/components/live/CheckinView";
import { AccessPanel, ClientSettings, TargetsForm } from "@/components/live/RhysForms";
import { WinBox } from "@/components/live/LiveUpdates";
import { winsFor } from "@/server/live/from-rhys";
import { canEmailSignIn, requireCoach } from "@/server/auth";
import { getClient, listCheckins, listSessions, loadProgramme, loadSetup, loadTargets } from "@/server/live/coach";
import { foodSoFar } from "@/server/live/client";

export const metadata = { title: "Client" };
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireCoach();
  const { id } = await params;
  const c = await getClient(s, id);
  if (!c) notFound();
  const [{ setup }, prog, targets, checkins, sessions, wins, soFar] = await Promise.all([loadSetup(s), loadProgramme(s, id), loadTargets(s, id), listCheckins(s, { clientId: id, limit: 12 }), listSessions(s, id, 15), winsFor(s, id), foodSoFar(s, id)]);
  const tiers = setup.tiers.map((t) => ({ id: t.id, name: t.name }));
  return (
    <>
      <div className="mh">
        <div>
          <div className="label"><Link href="/rhys/clients" style={{ color: "inherit" }}>Clients</Link></div>
          <h1 className="d-xl" style={{ margin: "8px 0 0" }}>{c.name}</h1>
          <div className="sub">{c.email}{c.startedOn ? ` · started ${new Date(`${c.startedOn}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}` : ""}</div>
        </div>
      </div>

      <section className="lv-sec"><h2 className="d-s">Access</h2><AccessPanel id={c.id} joined={c.joined} name={c.name} inviteLive={c.inviteLive} inviteExpires={c.inviteExpires} canEmail={canEmailSignIn()} email={c.email ?? ""} /></section>
      <section className="lv-sec"><h2 className="d-s">Settings</h2><ClientSettings id={c.id} tierId={c.tierId} status={c.status} tiers={tiers} joined={c.joined} /></section>

      <section className="lv-sec">
        <h2 className="d-s">Programme</h2>
        <div className="lv-card">
          {prog.published ? (
            <p className="lv-msg" style={{ marginTop: 0 }}>{prog.published.body.name} · v{prog.published.version}, published {prog.published.publishedAt} · {prog.published.body.workouts.map((w) => w.title).join(", ")}</p>
          ) : <p className="lv-msg" style={{ marginTop: 0 }}>Nothing published yet.</p>}
          {prog.draft && <p className="lv-msg">There&apos;s an unpublished draft.</p>}
          <div className="lv-acts">
            <Link className="btn btn-accent" href={`/rhys/clients/${c.id}/programme`}>{prog.published || prog.draft ? "Edit programme" : "Write programme"}</Link>
            <Link className="btn btn-line" href={`/rhys/clients/${c.id}/roadmap`}>Roadmap</Link>
            <Link className="btn btn-line" href={`/rhys/clients/${c.id}/meals`}>Meal plan</Link>
          </div>
        </div>
      </section>

      <section className="lv-sec">
        <h2 className="d-s">Food targets</h2>
        <div className="lv-card">
          {targets && <p className="lv-msg" style={{ marginTop: 0 }}>v{targets.version}, since {targets.since}.</p>}
          <p className="lv-msg num" style={{ marginTop: 0 }} data-testid="food-so-far">
            {soFar ? <>Today so far: {soFar.kcal.toLocaleString("en-GB")} kcal · {soFar.proteinG}g protein · {soFar.carbsG}g carbs · {soFar.fatG}g fat{soFar.entries ? ` · ${soFar.entries} ${soFar.entries === 1 ? "entry" : "entries"}` : ""}.</> : "Nothing logged today yet."}
          </p>
          <TargetsForm id={c.id} initial={targets?.targets ?? null} />
        </div>
      </section>

      <section className="lv-sec"><h2 className="d-s">Send a win</h2><WinBox clientId={c.id} name={c.name} wins={wins} /></section>

      <section className="lv-sec">
        <h2 className="d-s">Check-ins</h2>
        {checkins.length === 0 && <p className="sub">None yet.</p>}
        {checkins.map((k) => <CheckinView key={k.id} c={k} />)}
      </section>

      <section className="lv-sec">
        <h2 className="d-s">Training log</h2>
        {sessions.length === 0 && <p className="sub">No sessions yet.</p>}
        {sessions.map((x) => (
          <div key={x.id} className="lv-card">
            <div className="lv-acts" style={{ justifyContent: "space-between" }}>
              <b>{x.title}</b>
              <span className="t-xs dim">{when(x.startedAt)}{x.status === "active" ? " · in progress" : x.status === "abandoned" ? " · stopped" : ""}{x.minutes ? ` · fitted to ${x.minutes} min` : ""}</span>
            </div>
            <table className="lv-tab" style={{ marginTop: 8 }}>
              <tbody>
                {x.sets.filter((z) => z.done).map((z, i) => (
                  <tr key={i}>
                    <td>{z.exercise}{z.swappedFrom ? <span className="t-xs dim"> (swapped from {z.swappedFrom})</span> : null}</td>
                    <td className="t-xs dim">{z.type === "working" ? "" : z.type}</td>
                    <td className="r num">{z.loadKg ?? 0}kg × {z.reps ?? 0}{z.rir != null ? ` @${z.rir} RIR` : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {x.notes && <p className="lv-msg" style={{ whiteSpace: "pre-wrap" }}>Note: {x.notes}</p>}
          </div>
        ))}
      </section>
    </>
  );
}
