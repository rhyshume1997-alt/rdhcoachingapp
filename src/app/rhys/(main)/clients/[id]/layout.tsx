import Link from "next/link";
import { notFound } from "next/navigation";
import { ClientTabs } from "@/components/live/ClientTabs";
import { PageHead } from "@/components/live/PageHead";
import { fmtDate } from "@/lib/dates";
import { requireCoach } from "@/server/auth";
import { getClient } from "@/server/live/coach";

const STATUS: Partial<Record<string, string>> = { invited: "Not joined yet", onboarding: "Setting up", paused: "Paused", archived: "Archived" };

/** A client's pages share one header: Clients as the breadcrumb, their name, and the tabs. */
export default async function Layout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const s = await requireCoach();
  const { id } = await params;
  const c = await getClient(s, id);
  if (!c) notFound();
  const status = STATUS[c.status];
  return (
    <>
      <PageHead
        eyebrow={<Link href="/rhys/clients">Clients</Link>}
        title={<>{c.name}{status && <span className={`chip${c.status === "paused" || c.status === "archived" ? "" : " calm"}`}>{status}</span>}</>}
        sub={[c.email, c.startedOn ? `started ${fmtDate(c.startedOn, "year")}` : null].filter(Boolean).join(" · ")}
      />
      <ClientTabs id={c.id} name={c.name} />
      {children}
    </>
  );
}
