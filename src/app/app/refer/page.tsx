import Link from "next/link";
import { ClientShell } from "@/components/client/ClientShell";
import { LiveRefer } from "@/components/live/LivePlan";
import { requireClient } from "@/server/auth";
import { myReferral } from "@/server/live/billing";

export const metadata = { title: "Bring a friend" };

export default async function Page() {
  const s = await requireClient();
  const d = await myReferral({ userId: s.userId, role: "client", clientId: s.clientId });
  return (
    <ClientShell active="today" live>
      <LiveRefer {...d} />
      <section className="section"><Link href="/app/plan" className="btn btn-line btn-lg btn-block" style={{ textDecoration: "none" }}>Back to plan and payments</Link></section>
      <div className="sec-gap" />
    </ClientShell>
  );
}
