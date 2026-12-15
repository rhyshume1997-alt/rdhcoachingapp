"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useSafeTransition } from "@/components/feedback/useSafeTransition";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useConfirm } from "@/components/ui/Confirm";
import { removeCallAction, saveCallAction, saveGroupProgrammeAction, setUpShred8Action } from "@/server/actions/coach";
import { callProblem, programmeProblem, EAT_OUT_MAX, PROGRAMME_CAP_MAX, SHRED8 } from "@/domain/coaching/group-programme";
import { FORMULAS } from "@/domain/coaching/strength-test";
import type { Call, Programme } from "@/server/live/group-programme";

/** One tap on the Groups page: Shred 8 with its dates, spaces and four calls. */
export function SetUpShred8() {
  const router = useRouter();
  const { emit } = useFeedback();
  const [err, setErr] = useState<string | null>(null);
  const [busy, start] = useSafeTransition();
  return (
    <div className="gp-form">
      <p className="muted">Makes the group with 8 Feb to 4 Apr 2027, {SHRED8.cap} spaces and the four Tuesday calls. You add the Zoom links and the people after.</p>
      <div className="lv-acts">
        <button className="btn btn-accent" disabled={busy} onClick={() => {
          emit("confirm");
          start(async () => {
            const r = await setUpShred8Action().catch(() => ({ ok: false as const, error: "That didn't save. Try again." }));
            if (!r.ok) { setErr(r.error); return; }
            router.push(`/rhys/groups/${r.id}`);
          });
        }}>{busy ? "Setting up" : "Set up Shred 8"}</button>
        {err && <span className="gp-err" role="alert">{err}</span>}
      </div>
    </div>
  );
}

/** The dated-programme settings and the calls, on a group's page. */
export function GroupProgramme({ groupId, programme, calls, members }: { groupId: string; programme: Programme; calls: Call[]; members: number }) {
  const router = useRouter();
  const { emit } = useFeedback();
  const [ask, confirmNode] = useConfirm();
  const [busy, start] = useSafeTransition();
  const [p, setP] = useState({ startsOn: programme.startsOn, endsOn: programme.endsOn, cap: String(programme.cap), whatsappUrl: programme.whatsappUrl, eatOutGuide: programme.eatOutGuide, e1rmFormula: programme.e1rmFormula, afterNote: programme.afterNote });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const set = (k: keyof typeof p, v: string) => { setP((x) => ({ ...x, [k]: v })); setMsg(null); };

  const save = () => {
    const v = { ...p, cap: Number(p.cap), e1rmFormula: p.e1rmFormula as "epley" | "brzycki" };
    const problem = programmeProblem(v);
    if (problem) { emit("warning"); setMsg({ ok: false, text: problem }); return; }
    emit("confirm");
    start(async () => {
      const r = await saveGroupProgrammeAction(groupId, v).catch(() => ({ ok: false as const, error: "That didn't save. Try again." }));
      setMsg(r.ok ? { ok: true, text: "Saved." } : { ok: false, text: r.error });
      if (r.ok) router.refresh();
    });
  };

  return (
    <>
      <section className="lv-sec">
        <h2 className="d-md">Programme <span className="gp-n">{members} of {programme.cap} spaces</span></h2>
        <form className="gp-form" onSubmit={(e) => { e.preventDefault(); save(); }}>
          <label>Starts<input type="date" value={p.startsOn} onChange={(e) => set("startsOn", e.target.value)} /></label>
          <label>Ends<input type="date" value={p.endsOn} onChange={(e) => set("endsOn", e.target.value)} /></label>
          <label>Spaces <span className="gp-hint">Up to {PROGRAMME_CAP_MAX}. Stops you adding more people than this</span>
            <input type="number" inputMode="numeric" min={1} max={PROGRAMME_CAP_MAX} value={p.cap} onChange={(e) => set("cap", e.target.value)} />
          </label>
          <label>WhatsApp group link <span className="gp-hint">https://chat.whatsapp.com/…</span>
            <input value={p.whatsappUrl} onChange={(e) => set("whatsappUrl", e.target.value)} inputMode="url" autoCapitalize="none" />
          </label>
          <label>Strength test formula <span className="gp-hint">How a heavy set becomes an estimated one rep max</span>
            <select value={p.e1rmFormula} onChange={(e) => set("e1rmFormula", e.target.value)}>
              {(Object.keys(FORMULAS) as ("epley" | "brzycki")[]).map((k) => <option key={k} value={k}>{FORMULAS[k].name}: {FORMULAS[k].sum}</option>)}
            </select>
          </label>
          <label>Note at the end of week 8 <span className="gp-hint">Shown to members from week 8, like the 1:1 offer</span>
            <textarea value={p.afterNote} maxLength={600} onChange={(e) => set("afterNote", e.target.value)} style={{ minHeight: 90 }} />
          </label>
          <label>Eat Out Guide <span className="gp-hint">Members read this on their group page</span>
            <textarea value={p.eatOutGuide} maxLength={EAT_OUT_MAX} onChange={(e) => set("eatOutGuide", e.target.value)} style={{ minHeight: 180 }} />
          </label>
          <div className="lv-acts">
            <button className="btn btn-accent btn-sm" disabled={busy}>{busy ? "Saving" : "Save programme"}</button>
            {msg && <span className={msg.ok ? "gp-ok" : "gp-err"} role={msg.ok ? "status" : "alert"}>{msg.text}</span>}
          </div>
        </form>
      </section>

      <section className="lv-sec">
        <h2 className="d-md">Live calls</h2>
        <ul className="gp-list">
          {calls.map((c) => <CallRow key={c.id} groupId={groupId} call={c} ask={ask} />)}
        </ul>
        <CallRow groupId={groupId} call={null} ask={ask} />
      </section>
      {confirmNode}
    </>
  );
}

function CallRow({ groupId, call, ask }: { groupId: string; call: Call | null; ask: ReturnType<typeof useConfirm>[0] }) {
  const router = useRouter();
  const { emit } = useFeedback();
  const [busy, start] = useSafeTransition();
  const blank = { day: "", atTime: "18:30", title: "", zoomUrl: "" };
  const [c, setC] = useState(call ? { day: call.day, atTime: call.atTime, title: call.title, zoomUrl: call.zoomUrl } : blank);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const set = (k: keyof typeof c, v: string) => { setC((x) => ({ ...x, [k]: v })); setMsg(null); };
  const same = call && c.day === call.day && c.atTime === call.atTime && c.title === call.title && c.zoomUrl === call.zoomUrl;
  const save = () => {
    const problem = callProblem(c);
    if (problem) { emit("warning"); setMsg({ ok: false, text: problem }); return; }
    emit("confirm");
    start(async () => {
      const r = await saveCallAction(groupId, call?.id ?? null, c).catch(() => ({ ok: false as const, error: "That didn't save. Try again." }));
      if (!r.ok) { setMsg({ ok: false, text: r.error }); return; }
      if (!call) setC(blank);
      setMsg({ ok: true, text: "Saved." });
      router.refresh();
    });
  };
  const remove = async () => {
    if (!call || !(await ask({ title: `Remove ${call.title}?`, body: "Members stop seeing it.", yes: "Remove call" }))) return;
    start(async () => { await removeCallAction(groupId, call.id); router.refresh(); });
  };
  return (
    <li className="gp-form" style={{ borderBottom: "1px solid var(--line-2)", padding: "12px 0", listStyle: "none" }}>
      <label>{call ? "Call" : "Add a call"}<input value={c.title} maxLength={80} onChange={(e) => set("title", e.target.value)} placeholder="Live call" /></label>
      <label>Day<input type="date" value={c.day} onChange={(e) => set("day", e.target.value)} /></label>
      <label>Time (London)<input type="time" value={c.atTime} onChange={(e) => set("atTime", e.target.value)} /></label>
      <label>Zoom link<input value={c.zoomUrl} onChange={(e) => set("zoomUrl", e.target.value)} inputMode="url" autoCapitalize="none" placeholder="https://…" /></label>
      <div className="lv-acts">
        <button type="button" className="btn btn-accent btn-sm" onClick={save} disabled={busy || !!same}>{call ? "Save call" : "Add call"}</button>
        {call && <button type="button" className="btn btn-ghost btn-sm" onClick={remove} disabled={busy}>Remove</button>}
        {msg && <span className={msg.ok ? "gp-ok" : "gp-err"} role={msg.ok ? "status" : "alert"}>{msg.text}</span>}
      </div>
    </li>
  );
}
