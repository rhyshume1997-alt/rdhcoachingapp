"use client";

import { CoachSetup } from "@/components/coach/CoachSetup";
import type { CoachSetup as Setup } from "@/domain/coaching/plans";
import { saveSetupAction } from "@/server/actions/coach";
import { RhysRail } from "./RhysRail";

export function LiveSetup({ initial, names }: { initial: Setup; names: Record<string, string> }) {
  return <CoachSetup live={{ initial, names, save: saveSetupAction, rail: <RhysRail /> }} />;
}
