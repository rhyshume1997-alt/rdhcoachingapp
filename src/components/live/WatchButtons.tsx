"use client";

import { useSafeTransition } from "@/components/feedback/useSafeTransition";
import { useState } from "react";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useToast } from "@/components/feedback/Toast";
import { markTap } from "@/lib/motion/caused";
import { dismissPatternAction, hidePastAction, markContactedAction, snoozeRiskAction, undismissPatternAction, unhidePastAction, unsnoozeRiskAction } from "@/server/actions/watch";

type Undoable = () => Promise<{ ok: boolean }>;
/** Runs Rhys's tap, then offers Undo on the toast; Undo goes back through the server and RLS. */
function useUndoable() {
  const toast = useToast();
  const [pending, start] = useSafeTransition();
  const run = (job: Undoable, undo: Undoable, done: { title: string; body: string }, undone: string) => start(async () => {
    const r = await job().catch(() => ({ ok: false }));
    if (!r.ok) { toast({ title: "That didn't go", body: "Try again.", tone: "problem" }); return; }
    toast({ ...done, action: { label: "Undo", onClick: () => start(async () => {
      const u = await undo().catch(() => ({ ok: false }));
      toast(u.ok ? { title: "Undone", body: undone } : { title: "Couldn't undo that", body: "Try again.", tone: "problem" });
    }) } });
  });
  return { pending, run };
}

/** "Spoke to them": off At risk for 14 days. */
export function SpokeButton({ clientId, name }: { clientId: string; name: string }) {
  const { emit } = useFeedback();
  const { pending, run } = useUndoable();
  return (
    <button type="button" className="btn btn-line btn-sm" disabled={pending} aria-label={`Spoke to ${name}`}
      onClick={() => { emit("selection"); markTap("today"); run(() => snoozeRiskAction(clientId), () => unsnoozeRiskAction(clientId), { title: "Noted", body: `${name}'s off At risk for 2 weeks.` }, `${name} can show on At risk again.`); }}>
      Spoke to them
    </button>
  );
}

/** "Got it": hides one pattern for this client for 21 days. */
export function GotItButton({ clientId, patternKey, label }: { clientId: string; patternKey: string; label: string }) {
  const { emit } = useFeedback();
  const { pending, run } = useUndoable();
  return (
    <button type="button" className="btn btn-ghost btn-sm" disabled={pending} aria-label={`Got it: ${label}`}
      onClick={() => { emit("selection"); markTap("today"); run(() => dismissPatternAction(clientId, patternKey), () => undismissPatternAction(clientId, patternKey), { title: "Got it", body: "Hidden for 3 weeks." }, "It can show again."); }}>
      Got it
    </button>
  );
}

/** "Mark as contacted" (today, with a few words) and "Not now" (hidden for 60 days). */
export function PastActions({ clientId, name }: { clientId: string; name: string }) {
  const { emit } = useFeedback();
  const toast = useToast();
  const [pending, start] = useSafeTransition();
  const undoable = useUndoable();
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
      <button type="button" className="btn btn-ghost btn-sm" disabled={pending || undoable.pending}
        onClick={() => { emit("selection"); undoable.run(() => hidePastAction(clientId), () => unhidePastAction(clientId), { title: "Not now", body: `${name}'s hidden for 60 days.` }, `${name}'s back on Past clients.`); }}>
        Not now
      </button>
    </>
  );
}
