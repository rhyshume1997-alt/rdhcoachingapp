import { ClientShell } from "@/components/client/ClientShell";
import { LiveOffPlan } from "@/components/live/LiveOffPlan";
import "@/components/client/off-plan.css";
import { mergeHistory } from "@/domain/engagement/off-plan";
import { requireClient } from "@/server/auth";
import { together } from "@/server/db";
import { londonDate } from "@/server/env";
import { recentSessions, trainList } from "@/server/live/client";
import { myOffPlan } from "@/server/live/off-plan";
import { Empty, List, ListRow, PageHeader } from "@/components/client/ui/Ui";

export const metadata = { title: "Train" };
const fmt = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });

export default async function Page() {
  const s = await requireClient();
  const who = { userId: s.userId, role: "client" as const, clientId: s.clientId };
  const [{ workouts, nextId, activeTemplateId }, recent, offPlan] = await together(who, () => Promise.all([trainList(who), recentSessions(who, 12), myOffPlan(who)]));
  // plan sessions and off-plan ones in one list; off-plan ones say so, and never count toward the plan
  const history = mergeHistory(recent.map((r) => ({ id: r.id, date: r.date, title: r.title, sub: r.status === "active" ? "in progress" : "", offPlan: false, finished: r.status === "finished" })), offPlan).slice(0, 16);
  const byId = new Map(recent.map((r) => [r.id, r]));
  return (
    <ClientShell active="train" live wide>
      <PageHeader title="Train" />
      {/* on a laptop: the programme beside the extras, recent sessions under both */}
      <div className="dk-grid">
      <section className="section" aria-label="Your workouts">
        <div className="sec-head"><span className="label">Your programme</span></div>
        {workouts.length === 0 ? <Empty>Rhys hasn&apos;t published your programme yet. It&apos;ll show up here as soon as it&apos;s ready.</Empty> : (
          <List>
            {workouts.map((w, i) => {
              const going = w.id === activeTemplateId;
              // each workout keeps its colour and number, the same as in Rhys's editor
              const Day = () => <span className="tr-day" data-day={(i % 5) + 1}>{i + 1}</span>;
              return (
                <ListRow key={w.id} href={`/app/workout/${w.id}`} icon={Day}
                  eyebrow={going ? "In progress" : w.id === nextId && !activeTemplateId ? "Next" : undefined}
                  title={w.title}
                  sub={`${w.subtitle ? `${w.subtitle} · ` : ""}${w.exercises} exercises`}
                  trailing={going ? <span className="ui-go">Carry on</span> : "Start"} />
              );
            })}
          </List>
        )}
      </section>
      <div className="sec-gap" />
      <section className="section" aria-label="Extras">
        <LiveOffPlan today={londonDate()} />
        <List><ListRow href="/app/cardio" title="Log cardio" sub="A walk, a run, a swim. Against Rhys's number for the week" /></List>
      </section>
      <div className="sec-gap" />
      <section className="section dk-span" aria-label="Recent sessions">
        <div className="sec-head"><span className="label">Recent</span></div>
        {history.length === 0 ? <Empty>Nothing logged yet. Start a workout above and it shows up here.</Empty> : (
          <div className="ui-list">
            {history.map((h) => {
              const r = byId.get(h.id);
              if (r && r.status === "active" && r.templateId) {
                return <ListRow key={h.id} href={`/app/workout/${r.templateId}`} title={r.title} sub={`${fmt(r.date)} · in progress · ${r.sets} sets`} trailing={<span className="ui-go">Carry on</span>} />;
              }
              return (
                <div key={h.id} className="ui-row ui-row-static">
                  <span className="ui-row-text">
                    <span className="ui-row-t">{h.title}{h.offPlan && <span className="op-tag">Off plan</span>}</span>
                    <span className="ui-row-s">{fmt(h.date)}{h.sub ? ` · ${h.sub}` : ""}</span>
                  </span>
                  {!h.offPlan && <span className="t-xs muted num">{r?.sets ?? 0} sets</span>}
                </div>
              );
            })}
          </div>
        )}
      </section>
      </div>
      <div className="sec-gap" />
    </ClientShell>
  );
}
