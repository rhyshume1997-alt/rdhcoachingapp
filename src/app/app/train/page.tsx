import { ClientShell } from "@/components/client/ClientShell";
import { requireClient } from "@/server/auth";
import { recentSessions, trainList } from "@/server/live/client";
import { Empty, List, ListRow, PageHeader } from "@/components/client/ui/Ui";

export const metadata = { title: "Train" };
const fmt = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });

export default async function Page() {
  const s = await requireClient();
  const who = { userId: s.userId, role: "client" as const, clientId: s.clientId };
  const [{ workouts, nextId, activeTemplateId }, recent] = await Promise.all([trainList(who), recentSessions(who, 12)]);
  return (
    <ClientShell active="train" live>
      <PageHeader title="Train" />
      <section className="section" aria-label="Your workouts">
        <div className="sec-head"><span className="label">Your programme</span></div>
        {workouts.length === 0 ? <Empty>Rhys hasn&apos;t published your programme yet. It&apos;ll show up here as soon as it&apos;s ready.</Empty> : (
          <List>
            {workouts.map((w) => {
              const going = w.id === activeTemplateId;
              return (
                <ListRow key={w.id} href={`/app/workout/${w.id}`}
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
        <List><ListRow href="/app/cardio" title="Log cardio" sub="A walk, a run, a class. Anything outside your plan" /></List>
      </section>
      <div className="sec-gap" />
      <section className="section" aria-label="Recent sessions">
        <div className="sec-head"><span className="label">Recent</span></div>
        {recent.length === 0 ? <Empty>Nothing logged yet. Start a workout above and it shows up here.</Empty> : (
          <div className="ui-list">
            {recent.map((r) => r.status === "active" && r.templateId ? (
              <ListRow key={r.id} href={`/app/workout/${r.templateId}`} title={r.title} sub={`${fmt(r.date)} · in progress · ${r.sets} sets`} trailing={<span className="ui-go">Carry on</span>} />
            ) : (
              <div key={r.id} className="ui-row ui-row-static">
                <span className="ui-row-text"><span className="ui-row-t">{r.title}</span><span className="ui-row-s">{fmt(r.date)}{r.status === "active" ? " · in progress" : ""}</span></span>
                <span className="t-xs muted num">{r.sets} sets</span>
              </div>
            ))}
          </div>
        )}
      </section>
      <div className="sec-gap" />
    </ClientShell>
  );
}
