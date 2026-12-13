"use client";

import { useSafeTransition } from "@/components/feedback/useSafeTransition";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { RoadmapEditorView, type LiftOption } from "@/components/coach/RoadmapEditorView";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { roadmapProblems, type Roadmap } from "@/domain/coaching/roadmap";
import { saveRoadmapAction } from "@/server/actions/coach";
import type { RoadmapStatus } from "@/server/live/roadmap";

/** Rhys edits a copy; nothing reaches the client's phone until Save. */
export function LiveRoadmapEditor({ clientId, first, saved, lifts }: { clientId: string; first: string; saved: RoadmapStatus; lifts: LiftOption[] }) {
  const router = useRouter();
  const { emit } = useFeedback();
  const [draft, setDraft] = useState<Roadmap | null>(saved.roadmap);
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [pending, start] = useSafeTransition();
  const change = (r: Roadmap) => { setDraft(r); setDirty(true); setMsg({}); };
  // a roadmap sheet brought in below replaces the phases: show them, unless Rhys is mid-edit
  useEffect(() => { if (!dirty) setDraft(saved.roadmap); }, [saved.roadmap]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = () => start(async () => {
    const r = await saveRoadmapAction(clientId, draft);
    if (!r.ok) { emit("warning"); setMsg({ error: r.error }); return; }
    emit("success");
    setDirty(false);
    setMsg({ ok: `Saved. ${first} sees it now.` });
    router.refresh();
  });
  const blocked = !draft || roadmapProblems(draft).length > 0;
  return (
    <RoadmapEditorView
      value={draft} onChange={change} onStart={change} today={saved.today} first={first} lifts={lifts}
      status={saved} note={dirty ? "Not saved yet." : `What ${first} sees.`}
      footer={
        <div className="lv-acts" style={{ marginTop: 20, alignItems: "center" }}>
          <button className="btn btn-accent" disabled={pending || !dirty || blocked} onClick={save}>{pending ? "Saving…" : "Save roadmap"}</button>
          {msg.ok && <span className="lv-msg ok" role="status">{msg.ok}</span>}
          {msg.error && <span className="lv-msg err" role="alert">{msg.error}</span>}
        </div>
      }
    />
  );
}
