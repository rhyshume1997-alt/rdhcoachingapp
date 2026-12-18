"use client";

import { useEffect, useState } from "react";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { milestones, type Badge } from "@/domain/engagement/game";

const labels: Record<string, string> = {
  days: "Habit days", session: "Planned sessions", plan: "Weeks on plan", checkin: "Check-ins",
};

export function Milestone({ badges, owner }: { badges: Badge[]; owner: string }) {
  const key = "rdh:focus:" + owner;
  const [focus, setFocus] = useState("");
  const { emit } = useFeedback();
  useEffect(() => {
    try { setFocus(localStorage.getItem(key) ?? ""); } catch { /* Use the closest goal. */ }
  }, [key]);
  const choices = milestones(badges);
  const next = choices.find(b => b.track === focus) ?? choices[0];
  if (!next) return null;
  const choose = (track: string) => {
    emit("selection");
    setFocus(track);
    try { localStorage.setItem(key, track); } catch { /* Still works in this view. */ }
  };
  return <section aria-label="Next milestone" className="gm-focus">
    <div className="gm-focus-title">
      <span>Next badge</span>
      {choices.length > 1 && <select aria-label="Track a milestone" value={choices.some(b => b.track === focus) ? focus : ""}
        onChange={e => choose(e.target.value)}>
        <option value="">Closest</option>
        {choices.map(b => <option key={b.track} value={b.track}>{labels[b.track]}</option>)}
      </select>}
    </div>
    <div aria-live="polite" aria-atomic="true">
      <div className="gm-focus-title"><strong>{next.title}</strong><span className="num">{next.have} of {next.need}</span></div>
      <div className="gm-track" aria-hidden="true">
        <i style={{transform:"scaleX(" + next.have / next.need + ")"}} />
      </div>
      <p>{next.track === "days" ? "One completed habit counts for the day. Gaps are fine." : next.how}</p>
    </div>
  </section>;
}
