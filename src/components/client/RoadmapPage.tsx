"use client";

import { ProtoBar } from "./ClientShell";
import { RoadmapView } from "./RoadmapView";
import { assessPhase, overall, position } from "@/domain/coaching/roadmap";
import { TODAY } from "@/prototype/fixtures";
import { LIFT_HISTORY } from "@/prototype/from-rhys";
import { WEEKS } from "@/prototype/plans";
import { useRoadmaps } from "@/prototype/plans-store";
import { DEMO_CLIENT_ID } from "@/prototype/setup-store";

export { fmtShort } from "./RoadmapView";

/** The demo roadmap: Jamie's synthetic phases and weeks from localStorage. */
export function RoadmapPage() {
  const [all, , hydrated] = useRoadmaps();
  const r = all[DEMO_CLIENT_ID] ?? null;
  const pos = r ? position(r, TODAY) : null;
  const current = pos?.state === "in" ? pos.phase : null;
  const results = r && current ? assessPhase(current, WEEKS[DEMO_CLIENT_ID] ?? [], { today: TODAY, lifts: LIFT_HISTORY, showWeight: r.showWeight, forClient: true }) : [];
  return (
    <RoadmapView
      roadmap={r} current={current} week={pos?.week ?? 0} results={results} overall={overall(results)} today={TODAY} hydrated={hydrated}
      progressHref="/client/progress"
      protoBar={<ProtoBar items={[{ href: "/client", label: "← Today" }, { href: "/client/progress", label: "Progress" }, { href: "/coach/plans", label: "Rhys edits it →" }]} />}
    />
  );
}
