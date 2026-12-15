import { notFound } from "next/navigation";
import { ClientShell } from "@/components/client/ClientShell";
import { PageHeader } from "@/components/client/ui/Ui";
import { requireClient } from "@/server/auth";
import { loadMyProgress, loadMyTest } from "@/server/live/group-strength";
import { improvementPct } from "@/domain/coaching/strength-test";
import { fmtDate } from "@/lib/dates";

export const metadata = { title: "Your 8 weeks" };

const SAY = { done: "Sent", missed: "Missed", open: "Due this week", later: "" } as const;

/** One person's own eight weeks: check-ins, weight trend, steps and lifts. Only their own numbers. */
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireClient();
  const { id } = await params;
  const who = { userId: s.userId, role: "client" as const, clientId: s.clientId };
  const [p, t] = await Promise.all([loadMyProgress(who, id), loadMyTest(who, id)]);
  if (!p || !t) notFound();
  const finished = t.window === "week8" || t.window === "over";
  return (
    <ClientShell active="more" live>
      <PageHeader title="Your 8 weeks" back={{ href: "/app/group", label: t.groupName }} />
      <section className="section" aria-label="Week by week">
        <div className="st-week" aria-hidden="true"><span className="label">Wk</span><span className="label">Check-in</span><span className="label">Weight</span><span className="label">Steps</span></div>
        {p.weeks.map((w) => (
          <div className="st-week" key={w.n}>
            <span>{w.n}</span>
            <span>{SAY[w.checkin]}</span>
            <span>{w.avgWeightKg === null ? "–" : `${w.avgWeightKg} kg`}</span>
            <span>{w.avgSteps === null ? "–" : w.avgSteps.toLocaleString("en-GB")}</span>
          </div>
        ))}
        <p className="muted">Weight and steps are the average of what you logged that week, from {fmtDate(t.startsOn)}. Only you see them.</p>
      </section>
      {t.lifts.length > 0 && (
        <section className="section" aria-label="Lifts">
          <h2 className="d-md">Lifts</h2>
          {t.lifts.map((l) => {
            const ch = l.start && l.end ? improvementPct(l.start.e1rm, l.end.e1rm) : null;
            return <div className="st-week" key={l.id} style={{ gridTemplateColumns: "minmax(0,1.4fr) minmax(0,1fr) minmax(0,1fr) minmax(0,1fr)" }}><span style={{ overflowWrap: "anywhere" }}>{l.name}</span><span>{l.start ? `${l.start.e1rm} kg` : "–"}</span><span>{l.end ? `${l.end.e1rm} kg` : "–"}</span><span>{ch === null ? "–" : `${ch > 0 ? "+" : ""}${ch}%`}</span></div>;
          })}
          <p className="muted">Estimated one rep maxes: week 1, week 8, change.</p>
        </section>
      )}
      {finished && p.before && p.after && (
        <section className="section" aria-label="Before and after">
          <h2 className="d-md">Before and after</h2>
          <div className="st-nums">
            <div><span className="label">Weight, week 1</span><span>{p.before.avgWeightKg === null ? "–" : `${p.before.avgWeightKg} kg`}</span></div>
            <div><span className="label">Weight, week 8</span><span>{p.after.avgWeightKg === null ? "–" : `${p.after.avgWeightKg} kg`}</span></div>
            <div><span className="label">Steps, week 1 to 8</span><span>{p.before.avgSteps === null || p.after.avgSteps === null ? "–" : `${p.before.avgSteps.toLocaleString("en-GB")} to ${p.after.avgSteps.toLocaleString("en-GB")}`}</span></div>
          </div>
        </section>
      )}
    </ClientShell>
  );
}
