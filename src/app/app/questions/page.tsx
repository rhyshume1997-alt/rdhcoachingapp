import Link from "next/link";
import { BackLink } from "@/components/ui/BackLink";
import { ClientShell } from "@/components/client/ClientShell";
import { IntakeForm, IntakeSent } from "@/components/live/IntakeForm";
import { requireClient } from "@/server/auth";
import { myIntake } from "@/server/live/questions";

export const metadata = { title: "Rhys's questions" };

export default async function Page() {
  const s = await requireClient();
  const q = await myIntake({ userId: s.userId, role: "client", clientId: s.clientId });
  if (q.form && (q.status === "todo" || q.status === "started")) return <IntakeForm form={q.form} initial={q.answers} sentBefore={!!q.submittedAt} />;
  if (q.form && q.status === "done") return <IntakeSent form={q.form} answers={q.answers} submittedAt={q.submittedAt} />;
  return (
    <ClientShell active="today" hideTabs live>
      <BackLink href="/app" label="Today" />
      <header className="app-top"><h1 className="d-l" style={{ margin: 0 }}>Rhys&apos;s questions</h1></header>
      <section className="section">
        <p className="lv-empty">Nothing to answer right now.</p>
        <Link href="/app" className="btn btn-line btn-lg btn-block" style={{ textDecoration: "none" }}>Back to today</Link>
      </section>
    </ClientShell>
  );
}
