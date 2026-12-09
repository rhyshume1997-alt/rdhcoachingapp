"use client";

import { ClientShell, ProtoBar } from "./ClientShell";
import { ReferView } from "./ReferView";
import { Wordmark } from "@/components/brand/Wordmark";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { referralCode, referralSummary } from "@/domain/business/billing";
import * as F from "@/prototype/fixtures";
import { useBusiness } from "@/prototype/business-store";
import { DEMO_CLIENT_ID } from "@/prototype/setup-store";

/** The prototype's bring-a-friend page: the shared view over the demo store. */
export function ReferPage() {
  const [b, , hydrated] = useBusiness();
  if (!hydrated) return <ClientShell active="coach"><div style={{ minHeight: 600 }} /></ClientShell>;
  return (
    <ClientShell active="coach">
      <ProtoBar items={[{ href: "/client/more", label: "← More" }, { href: "/coach/business", label: "Rhys's side →" }]} />
      <header className="app-top">
        <Wordmark height={20} />
        <div className="right"><ThemeToggle compact /></div>
      </header>
      <ReferView demo on={b.offer.on} friendPercentOff={b.offer.friendPercentOff} referrerPercentOff={b.offer.referrerPercentOff}
        code={referralCode(F.client.firstName, DEMO_CLIENT_ID)} counts={referralSummary(b.referrals, DEMO_CLIENT_ID)} />
    </ClientShell>
  );
}
