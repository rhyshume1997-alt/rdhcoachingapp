"use client";

import { useLayoutEffect, useState } from "react";
import { Drawing, type DrawingSize } from "@/components/brand/Drawing";
import { DrawLine, Reveal } from "@/components/motion/primitives";
import { takeTap } from "@/lib/motion/caused";
import { moment } from "@/lib/motion/tokens";

const hhmm = (t: number | string) => new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });

/**
 * Whether Rhys's own tap just cleared the list (a note written by that tap, `lib/motion/caused.ts`).
 * Decided before the first paint, so a still version never flashes up and then restarts.
 */
function useCleared(what: string): number | null {
  const [at, setAt] = useState<number | null>(null);
  useLayoutEffect(() => setAt(takeTap(what)), [what]);
  return at;
}

/**
 * The waiting list on Check-ins is empty. When Rhys's reply to the last one did it, the notebook
 * wipes in and a hairline draws under "All replied at 18:42"; any other time it's just there, still.
 */
export function AllReplied({ lastReplyAt }: { lastReplyAt: string | null }) {
  const tapped = useCleared("replied");
  const play = tapped != null;
  const at = tapped ?? lastReplyAt;
  return (
    <div className="lv-quiet" key={play ? "play" : "still"}>
      <Reveal play={play} from="left" duration={moment.settle}><Drawing name="notebook" size={96} /></Reveal>
      <p className="lv-quiet-t">All replied{at ? <> at <span className="num">{hhmm(at)}</span></> : null}</p>
      <DrawLine play={play} origin="left" duration={moment.settle} delay={moment.settle} className="lv-quiet-line" />
    </div>
  );
}

/**
 * Rhys's Today with nobody needing him: the notebook. If his own tap just dealt with the last thing
 * on the list (Spoke to them, Got it), it wipes in once; otherwise it's still.
 */
export function QuietNow({ size, className }: { size: DrawingSize; className?: string }) {
  const play = useCleared("today") != null;
  return (
    <Reveal key={play ? "play" : "still"} play={play} from="left" duration={moment.settle} className={className}>
      <Drawing name="notebook" size={size} />
    </Reveal>
  );
}
