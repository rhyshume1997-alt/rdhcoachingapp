"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { CoachRail } from "./CoachRail";
import { CoachAutomationsView, type AutoTab } from "./CoachAutomationsView";
import type { Automation, AutomationId } from "@/domain/coaching/automations";
import { coachClients } from "@/prototype/fixtures";
import { clientFacts, coachFacts, DEMO_NOW, resetAutomations, useAutomations } from "@/prototype/automations-store";
import { useOnboarding } from "@/prototype/onboarding-store";
import { useCoachSetup } from "@/prototype/setup-store";

export type { AutoTab } from "./CoachAutomationsView";

/** Demo: Rhys's automations, kept in this browser. */
export function CoachAutomations({ tab, clientId }: { tab: AutoTab; clientId: string }) {
  const router = useRouter();
  const [toast, setToast] = useState<string | null>(null);
  const flash = (t: string) => { setToast(t); setTimeout(() => setToast((x) => (x === t ? null : x)), 2600); };
  const go = (t: AutoTab, c = clientId) => router.replace(`/coach/automations?tab=${t}&client=${c}`);
  const [autos, setAutos, hydrated] = useAutomations();
  const [setup] = useCoachSetup();
  const [onb] = useOnboarding();
  const patch = (id: AutomationId, p: Partial<Automation>) => setAutos((xs) => xs.map((x) => (x.id === id ? { ...x, ...p } : x)));
  const client = coachClients.find((c) => c.id === clientId) ?? coachClients[0]!;
  return (
    <CoachAutomationsView
      tab={tab} onTab={(t) => go(t)} autos={autos} patch={patch} hydrated={hydrated} today={DEMO_NOW.date}
      clients={coachClients.map((c) => ({ id: c.id, name: c.name }))} clientId={client.id} onPick={(c) => go("clients", c)}
      facts={hydrated ? clientFacts(client.id, setup, onb) : null}
      coachFacts={hydrated ? coachFacts(setup, onb) : []}
      clientHref={(id, lines) => (lines.some((l) => /invite|Start here/.test(l)) ? `/coach/onboarding?client=${id}` : "/coach")}
      rail={<CoachRail current="automations" />}
      headerAction={<button className="btn btn-ghost t-xs" onClick={() => { resetAutomations(); flash("Demo reset"); }}>Reset demo</button>}
      toast={toast}
    />
  );
}
