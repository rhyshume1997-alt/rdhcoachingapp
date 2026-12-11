"use client";

import Link from "next/link";
import { useState } from "react";
import { motion } from "motion/react";
import { useSafeTransition } from "@/components/feedback/useSafeTransition";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useToast } from "@/components/feedback/Toast";
import { spring } from "@/lib/motion/tokens";
import { setClientTourAction } from "@/server/actions/walkthrough";
import "./questions.css";

/** "Show me round again" for Rhys, opening on his Today. */
export function ShowMeRound() {
  return <Link href="/rhys?tour=1" className="btn btn-line" style={{ textDecoration: "none" }}>Show me round again</Link>;
}

/**
 * Whether new clients get the walkthrough by themselves on their first couple of logins. On unless
 * Rhys switches it off; clients can always open it again from More.
 */
export function ClientTourSwitch({ initial }: { initial: boolean }) {
  const [on, setOn] = useState(initial);
  const [pending, start] = useSafeTransition();
  const { emit, reduced } = useFeedback();
  const toast = useToast();
  const flip = () => {
    const next = !on;
    emit("selection");
    setOn(next);
    start(async () => {
      const r = await setClientTourAction(next);
      if (!r.ok) { setOn(!next); return; }
      toast({ title: next ? "Clients get shown round" : "Clients won't be shown round", body: next ? "On their first two logins, on Today. They can skip it." : "They can still open it from More." });
    });
  };
  return (
    <div className="qe-switch">
      <button role="switch" aria-checked={on} aria-label="Show clients round the app" onClick={flip} disabled={pending}>
        <motion.span initial={false} animate={{ x: on ? 18 : 0 }} transition={reduced ? { duration: 0 } : spring.press} />
      </button>
      <span>
        <b>Show clients round the app</b>
        <span className="t-xs muted">A quick look at Today, their habits, Food, Progress and More, on their first two logins. They can skip it, and open it again from More.</span>
      </span>
    </div>
  );
}
