"use client";

import { useRouter } from "next/navigation";
import { CardioView } from "@/components/client/CardioView";
import { logCardioAction, removeCardioAction } from "@/server/actions/client";
import type { MyCardio } from "@/server/live/goals";

/** Live cardio log: saved as the client, Postgres keeps it to the last week. */
export function LiveCardio({ data }: { data: MyCardio }) {
  const router = useRouter();
  return (
    <CardioView
      today={data.today} target={data.target} entries={data.entries} hydrated live
      onLog={async (e) => {
        const r = await logCardioAction({ date: e.date, kind: e.kind, minutes: e.minutes, distanceKm: e.distanceKm ?? null, effort: e.effort, note: e.note ?? null });
        router.refresh();
        return r.ok ? null : r.error;
      }}
      onRemove={async (e) => {
        const r = await removeCardioAction(e.id);
        router.refresh();
        return r.ok ? null : r.error;
      }}
    />
  );
}
