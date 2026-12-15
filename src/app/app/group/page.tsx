import { ClientShell } from "@/components/client/ClientShell";
import { Drawing } from "@/components/brand/Drawing";
import { PageHeader } from "@/components/client/ui/Ui";
import { requireClient } from "@/server/auth";
import { myGroups } from "@/server/live/groups";
import { photoFor } from "@/server/live/brand-photos";
import { fmtDate } from "@/lib/dates";

export const metadata = { title: "Your group" };

/** What Rhys has written for the group this client is in: the welcome, and this week's focus. Nothing about who else is in it. */
export default async function Page() {
  const s = await requireClient();
  const groups = await myGroups({ userId: s.userId, role: "client" });
  const photo = groups.length ? await photoFor({ userId: s.userId, role: "client" }, "group") : null;
  return (
    <ClientShell active="more" live>
      <PageHeader title={groups.length === 1 ? groups[0]!.name : "Your group"} back={{ href: "/app/more", label: "More" }} />
      {groups.length === 0 && <section className="section"><Drawing name="kettlebells" size={64} /><p className="muted">You're not in a group right now.</p></section>}
      {photo && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`/api/brand/${photo.id}`} alt={photo.alt} width={800} height={500} style={{ display: "block", width: "100%", height: "auto", maxHeight: 280, objectFit: "cover", borderRadius: 8, margin: "0 0 16px" }} />
      )}
      {groups.map((g) => (
        <section className="section" key={g.id} aria-label={g.name}>
          {groups.length > 1 && <h2 className="d-md">{g.name}</h2>}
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
          {!g.focus && !g.welcome && <p className="muted">Rhys hasn't written anything for the group yet.</p>}
        </section>
      ))}
    </ClientShell>
  );
}
