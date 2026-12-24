import { PageHeader } from "@/components/client/ui/Ui";
import { addDays, mondayOf } from "@/domain/engagement/motivation";
import { CheckInForm } from "@/components/client/CheckIn";
import { ClientShell } from "@/components/client/ClientShell";
import { ReplyExtras } from "@/components/live/ReplyExtras";
import { requireClient } from "@/server/auth";
import { together } from "@/server/db";
import { londonDate } from "@/server/env";
import { getCheckinContext, myCheckins } from "@/server/live/client";
import { checkinHelp } from "@/server/live/checkin-prefill";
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
  const [{ ctx, help }, sent, g] = await together(who, () => Promise.all([
    // the form's own logs and last week's answers, only while there's one to fill in
    getCheckinContext(who).then(async (ctx) => ({ ctx, help: ctx && !ctx.sent ? await checkinHelp(who, ctx.dueOn) : null })),
    checkinsSent(who), myGame(who),
  ]));
  if (!ctx || ctx.sent) {
    const past = sent ? await myCheckins(who) : [];
    return (
      <ClientShell active="more" live>
        <PageHeader back={{ href: "/app/more", label: "More" }} title="Check-in" />
        <section className="section">
          {past.length>0 && <h2 className="reply-heading">From Rhys</h2>}
          {past.map((c, i) => (
            <div key={c.id} className={"paper-note lv-reply"+(i===0 ? " latest-reply" : "")} style={{ marginBottom: 12 }}>
              <div className="pr" />
              <div>
                <div className="pl">{c.reply == null ? "Sent" : "Check-in"}, {dayMonth(c.dueOn)}</div>
                <p style={{ whiteSpace: "pre-wrap" }}>{c.reply ?? "Rhys hasn't replied yet."}</p>
                {c.reply != null && <ReplyExtras x={c.extras} focus={c.focus} today={londonDate()} />}
              </div>
            </div>
          ))}
          <p className="dim" style={{marginBottom:28}}>{!ctx ? "Your next check-in will appear here when Rhys sets it." : `Check-in sent. Your next one opens on ${dayMonth(addDays(mondayOf(ctx.dueOn), 7))}.`}</p>
        </section>
      </ClientShell>
    );
  }
  return (
    <CheckInForm
      published={ctx.plan.body} version={ctx.plan.version} formId={ctx.plan.versionId} ownerKey={ownerKeyFor(s.userId)}
      dueOn={ctx.dueOn} prefill={ctx.prefill} week={help?.week ?? null} lastAnswers={help?.last?.answers ?? null}
      todayHref="/app" sentBefore={sent} points={g.level.points}
    />
  );
}
