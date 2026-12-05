"use client";

import { useMemo } from "react";
import type { WorkoutSource } from "@/components/client/ActiveWorkout";
import type { ExercisePlan } from "@/domain/training/session-plan";
import { fitBaseOf, plannedMinutesOf } from "@/domain/training/session-plan";
import * as F from "./fixtures";
import { ALT_HISTORY, LIBRARY } from "./library";
import { useContent } from "./content-store";
import { useSwapRules } from "./swap-store";
import { DEMO_OWNER } from "./demo";

/** The demo workout (synthetic Jamie), with Rhys's swap picks and demo links from this browser. */
export function useDemoWorkoutSource(): WorkoutSource {
  const [swapRules] = useSwapRules();
  const [content] = useContent();
  return useMemo(() => {
    const exercises = F.workout.exercises as unknown as ExercisePlan[];
    return {
      ownerKey: DEMO_OWNER,
      workout: { id: F.workout.id, version: F.workout.version, title: F.workout.title, subtitle: F.workout.subtitle, exercises },
      library: LIBRARY,
      altHistory: ALT_HISTORY,
      history: F.historyWithSwaps,
      swapRules,
      timeFit: F.timeFit,
      fitBase: fitBaseOf(exercises),
      plannedMinutes: plannedMinutesOf(exercises),
      demos: content.demos,
      paths: { today: "/client", complete: (id) => `/client/workout/complete?s=${id}`, checkIn: "/client/check-in" },
      demo: true,
    };
  }, [swapRules, content.demos]);
}
