import { Empty, PageHeader } from "@/components/client/ui/Ui";
import { addDays, mondayOf } from "@/domain/engagement/motivation";
import { CheckInForm } from "@/components/client/CheckIn";
import { ClientShell } from "@/components/client/ClientShell";
import { ReplyExtras } from "@/components/live/ReplyExtras";
import { requireClient } from "@/server/auth";
import { together } from "@/server/db";
import { getCheckinContext, myCheckins } from "@/server/live/client";
import { ownerKeyFor } from "@/server/live/owner";
import { checkinsSent } from "@/server/live/motivation";
import { myGame } from "@/server/live/game";
import "@/components/client/checkin.css";

/** "Sun 13 Dec" */
const dayMonth = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

export const metadata = { title: "Check-in" };

export default async function Page() {
  const s = await requireClient();
  const who = { userId: s.userId, role: "client" as const, clientId: s.clientId };
  const [ctx, sent, g] = await together(who, () => Promise.all([getCheckinContext(who), checkinsSent(who), myGame(who)]));
  if (!ctx || ctx.sent) {
    const past = ctx ? await myCheckins(who) : [];
    return (
      <ClientShell active="more" live>
        <PageHeader back={{ href: "/app/more", label: "More" }} title="Check-in" />
        <section className="section">
          <Empty drawing={ctx ? "envelope" : "clipboard"}>{!ctx ? "Rhys hasn't set your check-in yet. It'll show up here when it's ready." : `This week's is sent. The next one opens on ${dayMonth(addDays(mondayOf(ctx.dueOn), 7))}.`}</Empty>
          <div style={{ height: 16 }} />
          {ctx && sent > 0 && <p className="ci-tally" style={{ marginTop: 0, marginBottom: 16 }}><b className="num">{sent}</b> {sent === 1 ? "check-in" : "check-ins"} sent to Rhys so far.</p>}
          {past.map((c) => (
            <div key={c.id} className="paper-note" style={{ marginBottom: 12 }}>
              <div className="pr" />
              <div>
                <div className="pl">Due {dayMonth(c.dueOn)} · sent</div>
                <p style={{ whiteSpace: "pre-wrap" }}>{c.reply ?? "Rhys hasn't replied yet."}</p>
                {c.reply != null && <ReplyExtras x={c.extras} />}
              </div>
            </div>
          ))}
        </section>
      </ClientShell>
    );
  }
  return (
    <CheckInForm
      published={ctx.plan.body} version={ctx.plan.version} formId={ctx.plan.versionId} ownerKey={ownerKeyFor(s.userId)}
      dueOn={ctx.dueOn} prefill={ctx.prefill} todayHref="/app" sentBefore={sent} points={g.level.points}
    />
  );
}
