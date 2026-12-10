"use client";

import Link from "next/link";
import { CoachSetup } from "@/components/coach/CoachSetup";
import type { CoachSetup as Setup } from "@/domain/coaching/plans";
import { saveSetupAction } from "@/server/actions/coach";
import { staleTweakCountAction } from "@/server/actions/questions";
import { RhysRail } from "./RhysRail";

export function LiveSetup({ initial, names }: { initial: Setup; names: Record<string, string> }) {
  const extra = <Link className="btn btn-line" href="/rhys/setup/intake">Initial Q&amp;A</Link>;
  return <CoachSetup live={{ initial, names, save: saveSetupAction, rail: <RhysRail />, extra, staleCount: staleTweakCountAction }} />;
}
