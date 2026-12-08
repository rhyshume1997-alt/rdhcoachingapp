"use client";

import { ProtoBar } from "./ClientShell";
import { GoalsView } from "./GoalsView";
import type { ClientGoal } from "@/domain/engagement/goals";
import { TODAY } from "@/prototype/fixtures";
import { GOALS, LIFT_HISTORY } from "@/prototype/from-rhys";
import { ROADMAPS } from "@/prototype/plans";
import { useExtras } from "@/prototype/extras-store";
import { DEMO_CLIENT_ID } from "@/prototype/setup-store";
import { logActivity } from "@/prototype/activity-store";

const ME = DEMO_CLIENT_ID;
/** Jamie's programme has 4 sessions a week. Live reads it from the assigned programme. */
const PLANNED_PER_WEEK = 4;

/** The demo goals screen: the shared view, kept in this browser. */
export function GoalsPage() {
  const [x, setX, hydrated] = useExtras();
  const rhys: ClientGoal[] = GOALS.map((g) => ({ id: g.id, clientId: ME, kind: "lift", title: g.label, exerciseId: g.exerciseId, targetKg: g.targetKg, reps: g.reps, status: "rhys", rhysNote: g.note, createdAt: TODAY }));
  const phases = (ROADMAPS[ME]?.phases ?? []).map((p) => ({ title: p.title, startsOn: p.startsOn, weeks: p.weeks }));
  return (
    <GoalsView
      today={TODAY} rhys={rhys} mine={x.goals.filter((g) => g.clientId === ME)} lifts={LIFT_HISTORY} plannedPerWeek={PLANNED_PER_WEEK} phases={phases} hydrated={hydrated}
      protoBar={<ProtoBar items={[{ href: "/client/progress", label: "← Progress" }, { href: "/coach/goals", label: "Rhys's side →" }]} />}
      onPropose={async (g) => {
        setX((s) => ({ ...s, goals: [...s.goals, { ...g, id: `cg_${Date.now().toString(36)}`, clientId: ME, status: "proposed", createdAt: TODAY }] }));
        logActivity("You set a goal", g.title);
        return null;
      }}
      onWithdraw={async (g) => { setX((s) => ({ ...s, goals: s.goals.filter((y) => y.id !== g.id) })); return null; }}
    />
  );
}
