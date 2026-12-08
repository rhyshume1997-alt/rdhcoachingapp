"use client";

import { useRouter } from "next/navigation";
import { GoalsView } from "@/components/client/GoalsView";
import { proposeGoalAction, withdrawGoalAction } from "@/server/actions/client";
import type { MyGoals } from "@/server/live/goals";

/** Live goals: the client proposes, Rhys agrees. Routes come from their own logged sets. */
export function LiveGoals({ data }: { data: MyGoals }) {
  const router = useRouter();
  return (
    <GoalsView
      {...data} hydrated live
      onPropose={async (g) => {
        const r = await proposeGoalAction({ kind: g.kind, title: g.title, why: g.why ?? null, exerciseId: g.exerciseId ?? null, targetKg: g.targetKg ?? null, reps: g.reps ?? null, perWeek: g.perWeek ?? null, by: g.by ?? null });
        router.refresh();
        return r.ok ? null : r.error;
      }}
      onWithdraw={async (g) => {
        const r = await withdrawGoalAction(g.id);
        router.refresh();
        return r.ok ? null : r.error;
      }}
    />
  );
}
