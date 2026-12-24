"use client";

import { useState } from "react";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useToast } from "@/components/feedback/Toast";
import { Lock } from "@/components/coach/CoachAutomationsView";
import {
  AUTO_META, AUTO_PLACEHOLDERS, buildMessage, EXAMPLE_VARS, HABIT_DAYS, lineProblems, MAX_LINE, MAX_LINES,
  type AutoRule, type AutoTrigger,
} from "@/domain/coaching/auto-messages";
import type { Automation } from "@/domain/coaching/automations";
import { saveAutoMessagesAction } from "@/server/actions/coach";

/**
 * Rhys's automatic messages: write the lines once, see them as a client would, switch the milestone
 * on. Nothing changes until Save.
 */
export function AutoMessages({ rules: saved, lock, whatsappOn }: { rules: AutoRule[]; lock: Automation; whatsappOn: boolean }) {
  const { emit } = useFeedback();
  const toast = useToast();
  const [rules, setRules] = useState(saved);
  const [base, setBase] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const dirty = JSON.stringify(rules) !== JSON.stringify(base);
  const patch = (t: AutoTrigger, p: Partial<AutoRule>) => { setErr(null); setRules((xs) => xs.map((x) => (x.trigger === t ? { ...x, ...p } : x))); };
  const bad = rules.some((r) => r.enabled && r.lines.some((l) => lineProblems(r.trigger, l).length));
  const save = async () => {
    setBusy(true); setErr(null);
    const r = await saveAutoMessagesAction(rules).catch(() => ({ ok: false as const, error: "That didn't go. Your words are still here; try again." }));
    setBusy(false);
    if (!r.ok) { emit("warning"); setErr(r.error); return; }
    emit("success"); setBase(rules);
    toast({ title: "Saved", body: "Milestones from now on use these." });
  };
  return (
    <div className="am">
      <p className="t-s muted am-lede">Write the words once. When a client reaches one of these, it goes by itself, marked automatic. Paused clients get nothing, quiet hours keep it in the app, and anyone can switch them off.</p>
      {!lock.on && <p className="lv-banner" role="note">Automatic messages are switched off on the To clients tab, so none of these go.</p>}
      <ul className="au-list">
        {rules.map((r) => <Rule key={r.trigger} r={r} lock={lock} patch={(p) => patch(r.trigger, p)} />)}
      </ul>
      <ul className="au-rules am-rules">
        <li>One message per workout. If a PB finishes off their week, the PB comes first in the same message.</li>
        <li>If they mention pain or a setback, nothing goes. You get a private note in Activity.</li>
        <li>{whatsappOn ? "Each one has a Reply to Rhys link that opens WhatsApp." : <>There&apos;s no way to reply from a message until your WhatsApp link is on. <a className="cs-link" href="/rhys/bookings?settings#whatsapp">Add your number</a></>}</li>
      </ul>
      {err && <p className="lv-msg err" role="alert">{err}</p>}
      <div className="am-save">
        <button type="button" className="btn btn-accent" disabled={!dirty || busy || bad} onClick={() => void save()}>{busy ? "Saving…" : dirty ? "Save messages" : "Saved"}</button>
        {dirty && <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => { setRules(base); setErr(null); }}>Undo changes</button>}
      </div>
    </div>
  );
}

function Rule({ r, lock, patch }: { r: AutoRule; lock: Automation; patch: (p: Partial<AutoRule>) => void }) {
  const { emit } = useFeedback();
  const [open, setOpen] = useState(false);
  const m = AUTO_META[r.trigger];
  const setLine = (i: number, v: string) => patch({ lines: r.lines.map((l, j) => (j === i ? v : l)) });
  return (
    <li className={`au-row${r.enabled ? "" : " off"}`}>
      <div className="au-head">
        <label className="cs-check"><input type="checkbox" checked={r.enabled} aria-label={`Send "${m.name}" by itself`} onChange={(e) => { emit("selection"); patch({ enabled: e.target.checked }); if (e.target.checked) setOpen(true); }} /></label>
        <div><b>{m.name}</b><div className="t-xs muted">{m.rule}</div></div>
        <button type="button" className="btn btn-line btn-sm" aria-expanded={open} aria-label={`${open ? "Close" : "Words for"} ${m.name}`} onClick={() => setOpen((x) => !x)}>{open ? "Close" : "Words"}</button>
      </div>
      {open && (
        <div className="au-edit am-edit">
          {r.trigger === "habit_milestone" && (
            <label className="cs-field inline"><span>Days in a week</span>
              <select value={r.days} onChange={(e) => patch({ days: Number(e.target.value) })}>
                {Array.from({ length: HABIT_DAYS.max - HABIT_DAYS.min + 1 }, (_, i) => HABIT_DAYS.min + i).map((d) => <option key={d}>{d}</option>)}
              </select>
            </label>
          )}
          {r.lines.map((l, i) => {
            const p = lineProblems(r.trigger, l);
            return (
              <div key={i} className="am-line">
                <label className="cs-field wide"><span>{r.lines.length > 1 ? `Message ${i + 1}` : "Message"} ({l.length}/{MAX_LINE})</span>
                  <textarea rows={3} value={l} aria-label={`${m.name}: message ${i + 1}`} aria-invalid={p.length > 0} onChange={(e) => setLine(i, e.target.value)} />
                </label>
                {p.length > 0 ? <ul className="cu-problems" role="alert">{p.map((x) => <li key={x}>{x}</li>)}</ul> : (
                  <figure className="am-prev" aria-label="What Sam would read">
                    <figcaption className="t-xs dim">In the app, with a made-up client</figcaption>
                    <b>{lock.title}</b>
                    <p>{buildMessage([{ trigger: r.trigger, line: l }], { ...EXAMPLE_VARS, days: r.days })}</p>
                  </figure>
                )}
                {r.lines.length > 1 && <button type="button" className="btn btn-ghost btn-sm" onClick={() => patch({ lines: r.lines.filter((_, j) => j !== i) })}>Take this one out</button>}
              </div>
            );
          })}
          {r.lines.length < MAX_LINES && <button type="button" className="btn btn-line btn-sm am-add" onClick={() => patch({ lines: [...r.lines, ""] })}>Add another version</button>}
          <p className="t-xs dim">You can use {m.placeholders.map((p, i) => <span key={p}>{i ? ", " : ""}<code>{`{${p}}`}</code> ({AUTO_PLACEHOLDERS[p]})</span>)}.</p>
          <Lock title={lock.title} body={lock.body} example={false} />
          <p className="t-xs dim">The lock screen never shows the message itself.</p>
        </div>
      )}
    </li>
  );
}
