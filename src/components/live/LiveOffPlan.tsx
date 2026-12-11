"use client";

import { useRouter } from "next/navigation";
import { OffPlanSheet } from "@/components/client/OffPlanSheet";
import { logOffPlanAction } from "@/server/actions/calendar";

/** "Add a session" on Train, live: saved as the client on the cardio log, Postgres keeps it to the last week. */
export function LiveOffPlan({ today }: { today: string }) {
  const router = useRouter();
  return (
    <OffPlanSheet
      today={today}
      onSave={async (e) => {
        const r = await logOffPlanAction(e);
        router.refresh();
        return r.ok ? null : r.error;
      }}
    />
  );
}
