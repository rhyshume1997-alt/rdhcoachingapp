"use client";

import { CoachSetup } from "@/components/coach/CoachSetup";
import type { CoachSetup as Setup } from "@/domain/coaching/plans";
import { saveSetupAction } from "@/server/actions/coach";
import { RhysRail } from "./RhysRail";

type Counts = { today?: number; checkins?: number; goals?: number };

export function LiveSetup({ initial, names, counts }: { initial: Setup; names: Record<string, string>; counts?: Counts }) {
  return <CoachSetup live={{ initial, names, save: saveSetupAction, rail: <RhysRail counts={counts} /> }} />;
}
