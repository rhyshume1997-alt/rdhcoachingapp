"use client";

import { useState, useTransition } from "react";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useToast } from "@/components/feedback/Toast";
import { dismissPatternAction, hidePastAction, markContactedAction, snoozeRiskAction } from "@/server/actions/watch";

/** "Spoke to them": off At risk for 14 days. */
export function SpokeButton({ clientId, name }: { clientId: string; name: string }) {
  const { emit } = useFeedback();
  const toast = useToast();
  const [pending, start] = useTransition();
  return (
    <button type="button" className="btn btn-line btn-sm" disabled={pending} aria-label={`Spoke to ${name}`}
      onClick={() => { emit("selection"); start(async () => { const r = await snoozeRiskAction(clientId); if (r.ok) toast({ title: "Noted", body: `${name}'s off At risk for 2 weeks.` }); }); }}>
      Spoke to them
    </button>
  );
}

/** "Got it": hides one pattern for this client for 21 days. */
export function GotItButton({ clientId, patternKey, label }: { clientId: string; patternKey: string; label: string }) {
  const { emit } = useFeedback();
  const [pending, start] = useTransition();
  return (
    <button type="button" className="btn btn-ghost btn-sm" disabled={pending} aria-label={`Got it: ${label}`}
      onClick={() => { emit("selection"); start(async () => { await dismissPatternAction(clientId, patternKey); }); }}>
      Got it
    </button>
  );
}

/** "Mark as contacted" (today, with a few words) and "Not now" (hidden for 60 days). */
export function PastActions({ clientId, name }: { clientId: string; name: string }) {
  const { emit } = useFeedback();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const save = () => {
    emit("confirm");
    start(async () => {
      const r = await markContactedAction(clientId, note);
      if (!r.ok) { emit("warning"); setError(r.error ?? "That didn't save."); return; }
      setOpen(false); setNote(""); setError(null);
      toast({ title: "Marked as contacted", body: `Today's date is on ${name}'s row.` });
    });
  };
  if (open) {
    return (
      <div className="wb-note">
        <label className="sr-only" htmlFor={`wb-n-${clientId}`}>Note about getting in touch with {name}</label>
        <input id={`wb-n-${clientId}`} value={note} maxLength={140} placeholder="A few words, if you like" onChange={(e) => setNote(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); save(); } }} autoFocus />
        <button type="button" className="btn btn-accent btn-sm" disabled={pending} onClick={save}>Save</button>
        <button type="button" className="btn btn-ghost btn-sm" disabled={pending} onClick={() => { setOpen(false); setError(null); }}>Cancel</button>
        {error && <span className="lv-msg err">{error}</span>}
      </div>
    );
  }
  return (
    <>
      <button type="button" className="btn btn-line btn-sm" onClick={() => { emit("selection"); setOpen(true); }}>Mark as contacted</button>
      <button type="button" className="btn btn-ghost btn-sm" disabled={pending}
        onClick={() => { emit("selection"); start(async () => { const r = await hidePastAction(clientId); if (r.ok) toast({ title: "Not now", body: `${name}'s hidden for 60 days.` }); }); }}>
        Not now
      </button>
    </>
  );
}
