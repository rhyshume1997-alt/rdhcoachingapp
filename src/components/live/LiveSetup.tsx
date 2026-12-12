"use client";

import Link from "next/link";
import { CoachSetup } from "@/components/coach/CoachSetup";
import type { CoachSetup as Setup } from "@/domain/coaching/plans";
import { saveSetupAction } from "@/server/actions/coach";
import { staleTweakCountAction } from "@/server/actions/questions";
import { BackLink } from "@/components/ui/BackLink";
import { RhysRail } from "./RhysRail";
import { BACK_TO_SETUP } from "./setup-pages";

type Counts = { today?: number; checkins?: number; goals?: number };

export function LiveSetup({ initial, names, counts }: { initial: Setup; names: Record<string, string>; counts?: Counts }) {
  // CoachSetup draws the header; the back link rides in its extra slot and CSS (rhys.css, .mh-lead)
  // puts it on its own line above the title, where every other Set up page has it
  const extra = (
    <>
      <div className="mh-lead"><BackLink {...BACK_TO_SETUP} className="mh-back" /></div>
      <Link className="btn btn-line" href="/rhys/setup/intake">Initial Q&amp;A</Link>
    </>
  );
  return <CoachSetup live={{ initial, names, save: saveSetupAction, rail: <RhysRail counts={counts} />, extra, staleCount: staleTweakCountAction }} />;
}
