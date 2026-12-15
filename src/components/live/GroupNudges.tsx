"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useSafeTransition } from "@/components/feedback/useSafeTransition";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { saveNudgeAction } from "@/server/actions/coach";
import { NUDGE_INFO, nudgeProblem, nudgeWording, type NudgeSetting } from "@/domain/coaching/group-nudges";

/** Rhys's nudges for the group: words, hour and on/off for each. They go out as notifications. */
export function GroupNudges({ groupId, nudges }: { groupId: string; nudges: NudgeSetting[] }) {
  return (
    <section className="lv-sec">
      <h2 className="d-md">Nudges</h2>
      <p className="muted">Short notifications that go out on their own, only to people who've allowed them, never in their quiet hours, and at most 2 a day with your other reminders. Put {"{name}"} where the first name goes. The weekly check-in reminder and the missed check-in nudge are in your Reminders already.</p>
      {nudges.map((n) => <Nudge key={n.kind} groupId={groupId} n={n} />)}
    </section>
  );
}

function Nudge({ groupId, n }: { groupId: string; n: NudgeSetting }) {
  const router = useRouter();
  const { emit } = useFeedback();
  const [busy, start] = useSafeTransition();
  const [v, setV] = useState(n);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const set = <K extends keyof NudgeSetting>(k: K, x: NudgeSetting[K]) => { setV((p) => ({ ...p, [k]: x })); setMsg(null); };
  const warn = nudgeWording(v);
  const same = JSON.stringify(v) === JSON.stringify(n);
  const save = () => {
    const problem = nudgeProblem(v);
    if (problem) { emit("warning"); setMsg({ ok: false, text: problem }); return; }
    emit("confirm");
    start(async () => {
      const r = await saveNudgeAction(groupId, v).catch(() => ({ ok: false as const, error: "That didn't save. Try again." }));
      setMsg(r.ok ? { ok: true, text: "Saved." } : { ok: false, text: r.error });
      if (r.ok) router.refresh();
    });
  };
  return (
    <div className="nz-item">
      <div><strong>{NUDGE_INFO[v.kind].name}</strong><div className="muted">{NUDGE_INFO[v.kind].when}</div></div>
      <label className="nz-on"><input type="checkbox" checked={v.enabled} onChange={(e) => set("enabled", e.target.checked)} /> On</label>
      <label>Title<input value={v.title} maxLength={60} onChange={(e) => set("title", e.target.value)} /></label>
      <label>Message<textarea value={v.body} maxLength={200} onChange={(e) => set("body", e.target.value)} style={{ minHeight: 80 }} /></label>
      <div className="nz-row">
        <label>Hour it goes<select value={v.hour} onChange={(e) => set("hour", Number(e.target.value))}>{Array.from({ length: 14 }, (_, i) => i + 7).map((h) => <option key={h} value={h}>{h}:00</option>)}</select></label>
        {v.kind === "stopped" && <>
          <label>Days without tracking<input type="number" min={1} max={14} value={v.gapDays} onChange={(e) => set("gapDays", Number(e.target.value))} /></label>
          <label>Days before another<input type="number" min={1} max={14} value={v.repeatDays} onChange={(e) => set("repeatDays", Number(e.target.value))} /></label>
        </>}
      </div>
      {warn.length > 0 && <ul className="muted" aria-label="Wording to check">{warn.map((w) => <li key={w}>{w}</li>)}</ul>}
      <div className="lv-acts">
        <button type="button" className="btn btn-accent btn-sm" onClick={save} disabled={busy || same}>{busy ? "Saving" : "Save"}</button>
        {msg && <span className={msg.ok ? "gp-ok" : "gp-err"} role={msg.ok ? "status" : "alert"}>{msg.text}</span>}
      </div>
    </div>
  );
}
