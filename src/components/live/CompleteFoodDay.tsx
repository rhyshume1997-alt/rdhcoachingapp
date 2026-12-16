"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useToast } from "@/components/feedback/Toast";
import { completeFoodDayAction } from "@/server/actions/client";

/**
 * "Complete the day": the client says today's food is all in. Two taps so it can't happen by accident,
 * and it can be reopened the same day. Entries save as they're added, so there's nothing else to save.
 * It never praises or judges what was eaten.
 */
export function CompleteFoodDay({ complete, hasEntries }: { complete: boolean; hasEntries: boolean }) {
  const router = useRouter();
  const { emit } = useFeedback();
  const toast = useToast();
  const [sure, setSure] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => {
    if (!sure) return;
    const t = setTimeout(() => setSure(false), 4000);
    return () => clearTimeout(t);
  }, [sure]);

  const run = (done: boolean) => start(async () => {
    // no signal or a server error must show a message, never throw out of the transition into the error screen
    const r = await completeFoodDayAction(done).catch(() => ({ ok: false as const, error: "Couldn't save that. Check your signal and try again." }));
    if (!r.ok) { emit("warning"); setError(r.error); setSure(false); return; }
    setError(null); setSure(false);
    emit(done ? "success" : "confirm");
    toast({ title: done ? "Day complete" : "Day reopened", body: done ? "Everything's saved." : "Add or change what you need." });
    router.refresh();
  });

  if (complete) {
    return (
      <div className="cd-box" role="status">
        <div><b>Day complete</b><span className="t-xs dim" style={{ display: "block" }}>Today&apos;s food is saved and sent to Rhys as finished.</span></div>
        <button type="button" className="btn btn-line" disabled={pending} onClick={() => run(false)}>Reopen</button>
      </div>
    );
  }
  return (
    <div className="cd-box">
      <div className="t-xs dim" style={{ flex: "1 1 180px" }}>Everything you add saves straight away. When today&apos;s food is all in, complete the day.</div>
      <button
        type="button"
        className={`btn ${sure ? "btn-accent" : "btn-line"}`}
        disabled={pending || !hasEntries}
        onClick={() => { if (!sure) { emit("selection"); setSure(true); return; } run(true); }}
      >
        {pending ? "Saving…" : sure ? "Tap again to complete" : "Complete the day"}
      </button>
      {!hasEntries && <span className="t-xs dim" style={{ flexBasis: "100%" }}>Add something first.</span>}
      {error && <span className="t-xs" role="alert" style={{ flexBasis: "100%", color: "var(--attention)" }}>{error}</span>}
    </div>
  );
}
