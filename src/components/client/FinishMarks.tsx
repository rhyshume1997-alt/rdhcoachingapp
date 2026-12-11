"use client";

import { useEffect, useState } from "react";
import { Drawing } from "@/components/brand/Drawing";
import { DrawLine, Reveal, Stamp } from "@/components/motion/primitives";
import { moment } from "@/lib/motion/tokens";
import { sessionNumber, type FinishMarks } from "@/domain/engagement/session-marks";

/**
 * Whether the finish screen's marks play: only on the first arrival straight after Finish (the tap
 * that caused it). A reload, or coming back later, shows them still. Null until it's known, so the
 * marks never flash still and then jump.
 */
export function useFinishPlay(key: string | null): boolean | null {
  const [play, setPlay] = useState<boolean | null>(null);
  useEffect(() => {
    if (!key) return;
    const k = `rdh:marks:${key}`;
    let first = false;
    try { first = !sessionStorage.getItem(k); sessionStorage.setItem(k, "1"); } catch { /* private mode: still */ }
    setPlay(first);
  }, [key]);
  return play;
}

/**
 * The top of the finish screen: the barbell drawing wipes in left to right, then a small "Session
 * complete" stamp settles beside it. The stamp is only for a planned session (`finishMarks.counts`):
 * off-plan sessions and sessions past the week's plan get the drawing and nothing else.
 */
export function FinishHead({ marks, play }: { marks: FinishMarks; play: boolean | null }) {
  if (play === null) return <div className="fm-head" aria-hidden="true" />;
  return (
    <div className="fm-head">
      <Reveal play={play} from="left" duration={moment.wipe} className="fm-bar"><Drawing name="barbell" size={48} /></Reveal>
      {marks.counts && <Stamp play={play} delay={moment.wipe + moment.gap} className="fm-stamp" style={{ rotate: "-4deg" }}>Session complete</Stamp>}
    </div>
  );
}

/** "Session 01" with a hairline drawing under it: the client's first ever planned session. */
export function FirstSession({ marks, play }: { marks: FinishMarks; play: boolean | null }) {
  if (!marks.first || play === null) return null;
  return (
    <div className="fm-first" role="note">
      <div className="fm-first-n">{sessionNumber(1)}</div>
      <DrawLine play={play} origin="left" duration={moment.underline} delay={moment.wipe} className="fm-first-line" />
      <div className="fm-first-s">Your first planned session. The rest build on this one.</div>
    </div>
  );
}

/**
 * The last planned session of the week: this week's sessions as day markers, joined by one 2px line
 * that draws across them, and "Week done". Only planned sessions are on it, never more than planned,
 * and rest days aren't markers at all, so they can't count against it.
 */
export function WeekDone({ marks, play }: { marks: FinishMarks; play: boolean | null }) {
  if (!marks.weekDone || play === null) return null;
  const n = marks.week.length;
  return (
    <section className="fm-week" aria-label="Week done">
      <div className="fm-week-h"><span className="fm-week-t">Week done</span><span className="fm-week-s num">{n} of {marks.planned} planned</span></div>
      <div className="fm-days" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
        <span className="fm-join" style={{ left: `${50 / n}%`, right: `${50 / n}%` }}>
          <DrawLine play={play} origin="left" duration={moment.join} delay={moment.wipe} className="fm-join-line" />
        </span>
        {marks.week.map((d) => (
          <span key={d.day} className="fm-day"><i aria-hidden="true" /><span>{d.label}</span></span>
        ))}
      </div>
      <p className="fm-week-say">Every planned session this week. Rest days are part of it.</p>
    </section>
  );
}
