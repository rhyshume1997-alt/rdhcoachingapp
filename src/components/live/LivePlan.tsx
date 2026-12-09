"use client";

import { useRouter } from "next/navigation";
import { PlanView, type PlanInvoice, type PlanSub } from "@/components/client/PlanView";
import { ReferView } from "@/components/client/ReferView";
import { endCoachingAction, keepCoachingAction, portalAction, referralCodeAction } from "@/server/actions/billing";

export function LivePlan(p: { sub: PlanSub | null; invoices: PlanInvoice[]; today: string; startLink: string | null; canManage: boolean; testMode: boolean; whatsapp: string | null; referOn: boolean }) {
  const router = useRouter();
  return (
    <PlanView
      sub={p.sub} invoices={p.invoices} today={p.today} startLink={p.startLink} canManage={p.canManage} testMode={p.testMode}
      messageHref={p.whatsapp} referHref={p.referOn ? "/app/refer" : null}
      onPortal={() => portalAction()}
      onEnd={async (reason) => { const r = await endCoachingAction(reason); router.refresh(); return r; }}
      onKeep={async () => { const r = await keepCoachingAction(); router.refresh(); return r; }}
    />
  );
}

export function LiveRefer(p: { on: boolean; friendPercentOff: number; referrerPercentOff: number; code: string | null; counts: { joined: number; paid: number; rewarded: number } }) {
  return <ReferView {...p} onMakeCode={() => referralCodeAction()} />;
}
