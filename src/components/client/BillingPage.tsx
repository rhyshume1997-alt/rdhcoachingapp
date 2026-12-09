"use client";

import { ClientShell, ProtoBar } from "./ClientShell";
import { PlanView, fmtLong } from "./PlanView";
import { Wordmark } from "@/components/brand/Wordmark";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { giveNotice, withdrawNotice } from "@/domain/business/billing";
import { TODAY } from "@/prototype/fixtures";
import { useBusiness } from "@/prototype/business-store";
import { DEMO_CLIENT_ID, useCoachSetup } from "@/prototype/setup-store";
import { logActivity } from "@/prototype/activity-store";

const ME = DEMO_CLIENT_ID;

/** The prototype's plan page: the shared view over the demo store. Nothing is charged. */
export function BillingPage() {
  const [b, setB, hydrated] = useBusiness();
  const [setup] = useCoachSetup();
  if (!hydrated) return <ClientShell active="coach"><div style={{ minHeight: 600 }} /></ClientShell>;
  const sub = b.subs.find((s) => s.clientId === ME);
  const tier = sub ? setup.tiers.find((t) => t.id === sub.tierId) : undefined;
  const setSub = (s: NonNullable<typeof sub>) => setB((x) => ({ ...x, subs: x.subs.map((y) => (y.clientId === ME ? s : y)) }));
  return (
    <ClientShell active="coach">
      <ProtoBar items={[{ href: "/client/more", label: "← More" }, { href: "/coach/business", label: "Rhys's side →" }]} />
      <header className="app-top">
        <Wordmark height={20} />
        <div className="right"><ThemeToggle compact /></div>
      </header>
      <PlanView
        demo
        today={TODAY}
        tierName={tier?.name}
        sub={sub ? { status: sub.status, amountPence: sub.amountPence, nextPaymentOn: sub.nextPaymentOn, endsOn: sub.endsOn ?? null, methodKind: sub.method.kind, last4: sub.method.last4, brand: sub.method.kind === "card" ? sub.method.brand : undefined } : null}
        invoices={b.invoices.filter((i) => i.clientId === ME)}
        canManage
        messageHref="/client/message"
        referHref="/client/refer"
        onPortal={async () => ({})}
        onEnd={async (reason) => {
          if (!sub) return { error: "No plan found." };
          const r = giveNotice(sub, TODAY, reason || undefined);
          setSub(r.sub);
          logActivity("You ended your coaching", `Ends ${fmtLong(r.sub.endsOn!)}. Confirmation sent to your email.`);
          return { endsOn: r.sub.endsOn };
        }}
        onKeep={async () => {
          if (!sub) return { ok: false };
          setSub(withdrawNotice(sub));
          logActivity("You kept your coaching", "Notice withdrawn");
          return { ok: true };
        }}
      />
    </ClientShell>
  );
}
