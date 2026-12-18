"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Tour } from "@/components/client/Tour";
import type { WalkStep } from "@/domain/coaching/walkthrough";
import { walkEndAction, walkShownAction } from "@/server/actions/walkthrough";

/**
 * The first-login walkthrough on Today (the client's and Rhys's). `auto`: the server worked out it
 * should start by itself on this visit (src/domain/coaching/walkthrough.ts); it counts the visit
 * when it actually starts. `replay`: "Show me round again" (?tour=1), which never counts. Done or
 * Skip ends it for good; either way it's gone from the page and nothing is left blocking it.
 */
export function Walkthrough({ steps, auto, replay, home, label = "Tour of the app" }: { steps: WalkStep[]; auto: boolean; replay: boolean; home: string; label?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState<"auto" | "manual" | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current || !(auto || replay)) return;
    started.current = true;
    // after the page has laid out, so the steps can find what's on screen
    setTimeout(() => setOpen(replay ? "manual" : "auto"), 0);
    if (auto && !replay) void walkShownAction().catch(() => {});
  }, [auto, replay]);

  const close = (how: "done" | "skipped") => {
    setOpen(null);
    if (replay) router.replace(home, { scroll: false });
    else if (open === "auto") void walkEndAction(how).catch(() => {});
  };

  return <>
    {home === "/rhys" && (
      <button type="button" className="btn btn-line" onClick={() => setOpen("manual")}>Coach tour</button>
    )}
    {open && <Tour steps={steps} label={label} onDone={() => close("done")} onSkip={() => close("skipped")} />}
  </>;
}
