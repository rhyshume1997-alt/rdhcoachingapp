import Link from "next/link";
import { CheckInForm } from "@/components/client/CheckIn";
import { ClientShell } from "@/components/client/ClientShell";
import { ReplyExtras } from "@/components/live/ReplyExtras";
import { requireClient } from "@/server/auth";
import { getCheckinContext, myCheckins } from "@/server/live/client";
import { ownerKeyFor } from "@/server/live/owner";

export const metadata = { title: "Check-in" };

export default async function Page() {
  const s = await requireClient();
  const who = { userId: s.userId, role: "client" as const, clientId: s.clientId };
  const ctx = await getCheckinContext(who);
  if (!ctx || ctx.sent) {
    const past = ctx ? await myCheckins(who) : [];
    return (
      <ClientShell active="coach" live>
        <header className="app-top"><h1 className="d-l" style={{ margin: 0 }}>Check-in</h1></header>
        <section className="section">
          <p className="lv-empty">{!ctx ? "Rhys hasn't set your check-in yet. It'll show up here when it's ready." : "This week's is sent. The next one opens on Monday."}</p>
          {past.map((c) => (
            <div key={c.id} className="paper-note" style={{ marginBottom: 12 }}>
              <div className="pr" />
              <div>
                <div className="pl">Week of {new Date(`${c.dueOn}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</div>
                <p style={{ whiteSpace: "pre-wrap" }}>{c.reply ?? "Rhys hasn't replied yet."}</p>
                {c.reply != null && <ReplyExtras x={c.extras} />}
              </div>
            </div>
          ))}
          <Link href="/app" className="btn btn-line btn-lg btn-block" style={{ textDecoration: "none" }}>Back to today</Link>
        </section>
      </ClientShell>
    );
  }
  return (
    <CheckInForm
      published={ctx.plan.body} version={ctx.plan.version} formId={ctx.plan.versionId} ownerKey={ownerKeyFor(s.userId)}
      dueOn={ctx.dueOn} prefill={ctx.prefill} todayHref="/app"
    />
  );
}
