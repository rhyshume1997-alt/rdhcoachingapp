import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHead, DAILY } from "@/components/live/PageHead";
import { requireCoach } from "@/server/auth";
import { loadOverview } from "@/server/live/group-strength";
import { fmtDate } from "@/lib/dates";

export const metadata = { title: "Group overview" };

const WK = { done: "✓", missed: "✗", open: "…", later: "–" } as const;
const WK_SAY = { done: "sent", missed: "missed", open: "due now", later: "not yet" } as const;

/** The whole group at a glance. People who need Rhys come first. Never bodyweight or food. */
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireCoach();
  const { id } = await params;
  const o = await loadOverview(s, id);
  if (!o) notFound();
  const need = o.rows.filter((r) => r.signals.length > 0).length;
  return (
    <>
      <PageHead back={{ href: `/rhys/groups/${id}`, label: o.groupName }} eyebrow={DAILY} title="How everyone's doing" sub={`${o.groupName}, ${fmtDate(o.startsOn)} to ${fmtDate(o.endsOn)}. The people who need you are at the top.`} />
      <section className="lv-sec">
        <div className="ov-sum">
          <span><strong>{o.checkedIn}</strong> checked in this week</span>
          <span><strong>{o.waiting}</strong> not yet</span>
          <span><strong>{need}</strong> need a look</span>
        </div>
        {o.rows.length === 0 ? <p className="muted">Nobody's in this group yet.</p> : (
          <ul className="ov-list">
            {o.rows.map((r) => (
              <li key={r.id} className="ov-row">
                <div className="ov-top">
                  <Link href={`/rhys/clients/${r.id}`} prefetch={false} className="ov-nm">{r.name}</Link>
                  <span className="muted">{r.paused ? "Paused" : !r.joined ? "Not joined" : r.tracker === "app" ? "Tracks in the app" : r.tracker === "mfp" ? "Tracks in MyFitnessPal" : "Tracker not picked"}</span>
                </div>
                {r.signals.length > 0 && <div className="ov-sig">{r.signals.map((x) => <span key={x} className="ov-tag">{x}</span>)}</div>}
                <div className="ov-weeks" role="list" aria-label="Check-ins by week">
                  {r.weeks.map((w, i) => <span key={i} role="listitem" className="ov-wk" data-s={w} aria-label={`Week ${i + 1}: ${WK_SAY[w]}`}>{WK[w]}</span>)}
                </div>
                <div className="muted">
                  {r.lifts === 0 ? "No lifts picked" : `Lifts ${r.lifts} · first test ${r.startTested} of ${r.lifts} · re-test ${r.endTested} of ${r.lifts}`}
                  {r.pct !== null && ` · ${r.pct > 0 ? "+" : ""}${r.pct}% on their lifts`}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
