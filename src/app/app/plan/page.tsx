import Link from "next/link";
import { ClientShell } from "@/components/client/ClientShell";
import { LivePlan } from "@/components/live/LivePlan";
import { requireClient } from "@/server/auth";
import { londonDate } from "@/server/env";
import { myPlan } from "@/server/live/billing";

export const metadata = { title: "Plan and payments" };

export default async function Page() {
  const s = await requireClient();
  const d = await myPlan({ userId: s.userId, role: "client", clientId: s.clientId, email: s.email, name: s.name });
  return (
    <ClientShell active="today" live>
      <LivePlan {...d} today={londonDate()} />
      <section className="section"><Link href="/app/account" className="btn btn-line btn-lg btn-block" style={{ textDecoration: "none" }}>Back to your account</Link></section>
      <div className="sec-gap" />
    </ClientShell>
  );
}
