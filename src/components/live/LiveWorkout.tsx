"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ActiveWorkout, type WorkoutSource } from "@/components/client/ActiveWorkout";
import { ClientShell } from "@/components/client/ClientShell";
import { openOfflineDB } from "@/lib/offline/db";
import { findActiveSession } from "@/lib/offline/workout-store";
import { fitBaseOf, plannedMinutesOf } from "@/domain/training/session-plan";
import type { WorkoutData } from "@/server/live/client";

/**
 * The real workout screen: the same one as the demo, fed from the server. If this phone has a
 * session running on a different workout, it goes there first, so two can't run at once.
 */
export function LiveWorkout({ data, ownerKey }: { data: WorkoutData; ownerKey: string }) {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let alive = true;
    (async () => {
      const db = openOfflineDB(ownerKey);
      const s = await findActiveSession(db);
      if (s && s.workoutId !== data.workout.id) { router.replace(`/app/workout/${s.workoutId}`); return; }
      // notes saved on another phone
      if (data.notes) for (const [exerciseId, text] of Object.entries(data.notes)) if (!(await db.notes.get(exerciseId))) await db.notes.put({ exerciseId, text, updatedAt: new Date().toISOString() });
      if (alive) setReady(true);
    })();
    return () => { alive = false; };
  }, [ownerKey, data, router]);

  const source = useMemo<WorkoutSource>(() => ({
    ownerKey,
    workout: data.workout,
    library: data.library,
    altHistory: data.altHistory,
    history: data.history,
    swapRules: data.swapRules,
    timeFit: data.timeFit,
    fitBase: fitBaseOf(data.workout.exercises),
    plannedMinutes: plannedMinutesOf(data.workout.exercises),
    demos: {},
    notes: data.notes,
    paths: { today: "/app", complete: (id) => `/app/workout/done?s=${id}`, checkIn: "/app/check-in" },
    demo: false,
  }), [data, ownerKey]);

  if (!ready) return <ClientShell active="train" hideTabs live><div /></ClientShell>;
  return <ActiveWorkout source={source} />;
}
