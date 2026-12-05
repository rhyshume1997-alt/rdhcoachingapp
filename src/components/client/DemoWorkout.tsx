"use client";

import { ActiveWorkout } from "./ActiveWorkout";
import { useDemoWorkoutSource } from "@/prototype/workout-source";

export function DemoWorkout() {
  return <ActiveWorkout source={useDemoWorkoutSource()} />;
}
