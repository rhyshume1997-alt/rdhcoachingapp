"use client";

import Link from "next/link";
import { CoachSetup } from "@/components/coach/CoachSetup";
import type { CoachSetup as Setup } from "@/domain/coaching/plans";
import { saveSetupAction } from "@/server/actions/coach";
import { staleTweakCountAction } from "@/server/actions/questions";
import { RhysRail } from "./RhysRail";

type Counts = { today?: number; checkins?: number; goals?: number };

export function LiveSetup({ initial, names, counts }: { initial: Setup; names: Record<string, string>; counts?: Counts }) {
  const extra = <Link className="btn btn-line" href="/rhys/setup/intake">Initial Q&amp;A</Link>;
  return <CoachSetup live={{ initial, names, save: saveSetupAction, rail: <RhysRail counts={counts} />, extra, staleCount: staleTweakCountAction }} />;
}
