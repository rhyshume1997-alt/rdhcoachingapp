"use client";

import { ProtoBar } from "./ClientShell";
import { CardioView } from "./CardioView";
import { KIND_LABEL } from "@/domain/engagement/cardio";
import { TODAY } from "@/prototype/fixtures";
import { useExtras } from "@/prototype/extras-store";
import { DEMO_CLIENT_ID } from "@/prototype/setup-store";
import { logActivity } from "@/prototype/activity-store";

const ME = DEMO_CLIENT_ID;

/** The demo cardio log: the shared screen, kept in this browser. */
export function CardioPage() {
  const [x, setX, hydrated] = useExtras();
  return (
    <CardioView
      today={TODAY} target={x.cardioTarget[ME] ?? 0} entries={x.cardio.filter((e) => e.clientId === ME)} hydrated={hydrated}
      protoBar={<ProtoBar items={[{ href: "/client/more", label: "← More" }, { href: "/coach/goals", label: "What Rhys sees →" }]} />}
      onLog={async (e) => {
        setX((s) => ({ ...s, cardio: [...s.cardio, { ...e, id: `cd_${Date.now().toString(36)}`, clientId: ME }] }));
        logActivity(`You logged a ${KIND_LABEL[e.kind].toLowerCase()}`, `${e.minutes} min`);
        return null;
      }}
      onRemove={async (e) => { setX((s) => ({ ...s, cardio: s.cardio.filter((y) => y.id !== e.id) })); return null; }}
    />
  );
}
