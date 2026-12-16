import Link from "next/link";
import { TrackerChoice } from "@/components/live/StrengthTest";
import { loadMyTest } from "@/server/live/group-strength";
import { ClientShell } from "@/components/client/ClientShell";
import { Drawing } from "@/components/brand/Drawing";
import { PageHeader } from "@/components/client/ui/Ui";
import { requireClient } from "@/server/auth";
import { myGroups } from "@/server/live/groups";
import { photoFor } from "@/server/live/brand-photos";
import { loadProgramme } from "@/server/live/group-programme";
import { programmeWhere } from "@/domain/coaching/group-programme";
import { londonDate } from "@/server/env";
import { fmtDate } from "@/lib/dates";

export const metadata = { title: "Your group" };

/** What Rhys has written for the group this client is in: the welcome, and this week's focus. Nothing about who else is in it. */
export default async function Page() {
  const s = await requireClient();
  const groups = await myGroups({ userId: s.userId, role: "client" });
  const photo = groups.length ? await photoFor({ userId: s.userId, role: "client" }, "group") : null;
  const who = { userId: s.userId, role: "client" as const };
  const progs = new Map((await Promise.all(groups.map(async (g) => [g.id, await loadProgramme(who, g.id)] as const))));
  const today = londonDate();
  const tests = new Map(await Promise.all(groups.map(async (g) => [g.id, progs.get(g.id) ? await loadMyTest({ ...who, clientId: s.clientId }, g.id) : null] as const)));
  return (
    <ClientShell active="more" live>
      <PageHeader title={groups.length === 1 ? groups[0]!.name : "Your group"} back={{ href: "/app/more", label: "More" }} />
      {groups.length === 0 && <section className="section"><Drawing name="kettlebells" size={64} /><p className="muted">You're not in a group right now.</p></section>}
      {photo && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`/api/brand/${photo.id}`} alt={photo.alt} width={800} height={500} style={{ display: "block", width: "100%", height: "auto", maxHeight: 280, objectFit: "cover", borderRadius: 8, margin: "0 0 16px" }} />
      )}
      {groups.length > 0 && !photo && (
        <section className="section">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="look-ph" src="/look/photo-group-lanes.webp" alt="" width={800} height={1000} />
        </section>
      )}
      {groups.map((g) => (
        <section className="section" key={g.id} aria-label={g.name}>
          {groups.length > 1 && <h2 className="d-md">{g.name}</h2>}
          {(() => {
            const pr = progs.get(g.id);
            if (!pr) return null;
            const w = programmeWhere(pr.programme.startsOn, pr.programme.endsOn, today);
            return (
              <div style={{ marginBottom: 20 }}>
                <div className="label">{w.state === "on" ? `Week ${w.week} of ${w.weeks}` : w.state === "before" ? `Starts ${fmtDate(pr.programme.startsOn)}` : "Finished"}</div>
                {pr.calls.length > 0 && (
                  <ul style={{ listStyle: "none", margin: "8px 0 0", padding: 0, display: "grid", gap: 8 }}>
                    {pr.calls.filter((c) => c.day >= today).map((c) => (
                      <li key={c.id} style={{ overflowWrap: "anywhere" }}>
                        <strong>{c.title}</strong> · {fmtDate(c.day)}, {c.atTime}
                        {c.zoomUrl && <> · <a href={c.zoomUrl} target="_blank" rel="noopener noreferrer">Join on Zoom</a></>}
                      </li>
                    ))}
                  </ul>
                )}
                {tests.get(g.id) && <div style={{ margin: "12px 0" }}><TrackerChoice groupId={g.id} tracker={tests.get(g.id)!.tracker} /></div>}
                <p style={{ margin: "12px 0 0", display: "grid", gap: 8 }}>
                  <Link href={`/app/group/${g.id}/test`}>Strength test</Link>
                  <Link href={`/app/group/${g.id}/progress`}>Your 8 weeks</Link>
                </p>
                {(w.state === "after" || (w.state === "on" && w.week === w.weeks)) && pr.programme.afterNote && <p style={{ margin: "12px 0 0", overflowWrap: "anywhere" }}>{pr.programme.afterNote}</p>}
                {pr.programme.whatsappUrl && <p style={{ margin: "12px 0 0" }}><a href={pr.programme.whatsappUrl} target="_blank" rel="noopener noreferrer">Open the WhatsApp group</a></p>}
              </div>
            );
          })()}
          {g.focus && (
            <div style={{ marginBottom: 20 }}>
              <div className="label">This week's focus{g.focusOn ? ` · from ${fmtDate(g.focusOn)}` : ""}</div>
              <p style={{ margin: "8px 0 0", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{g.focus}</p>
            </div>
          )}
          {g.welcome && (
            <div>
              <div className="label">From Rhys</div>
              <p style={{ margin: "8px 0 0", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{g.welcome}</p>
            </div>
          )}
          {progs.get(g.id)?.programme.eatOutGuide && (
            <div style={{ marginTop: 20 }}>
              <div className="label">Eat Out Guide</div>
              <p style={{ margin: "8px 0 0", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{progs.get(g.id)!.programme.eatOutGuide}</p>
            </div>
          )}
          {!g.focus && !g.welcome && <p className="muted">Rhys hasn't written anything for the group yet.</p>}
        </section>
      ))}
    </ClientShell>
  );
}
