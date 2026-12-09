"use client";

import { keepForm } from "./keep-form";
import { useActionState, useState, useTransition } from "react";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { codeAction, createClientAction, inviteAction, replyAction, saveTargetsAction, signOutClientAction, updateClientAction } from "@/server/actions/coach";
import type { ClientStatus, Targets } from "@/server/live/coach";

export function AddClient({ tiers }: { tiers: { id: string; name: string }[] }) {
  const [s, act, pending] = useActionState(createClientAction, {});
  return (
    <form onSubmit={keepForm(act)} className="lv-card">
      <div className="lv-fields">
        <label>First name<input name="name" required maxLength={60} autoComplete="off" /></label>
        <label>Email<input name="email" type="email" required autoComplete="off" /></label>
        <label>Tier<select name="tierId" defaultValue={tiers[0]?.id}>{tiers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
        <button className="btn btn-accent" disabled={pending}>{pending ? "Adding…" : "Add client"}</button>
      </div>
      {s.error && <p className="lv-msg err">{s.error}</p>}
    </form>
  );
}

/** Invite link or sign-in code, depending on whether they've joined. Send it on WhatsApp yourself. */
export function AccessPanel({ id, joined, name, inviteLive, inviteExpires, canEmail = false, email = "" }: { id: string; joined: boolean; name: string; inviteLive: boolean; inviteExpires: string | null; canEmail?: boolean; email?: string }) {
  const { emit } = useFeedback();
  const [pending, start] = useTransition();
  const [out, setOut] = useState<{ link?: string; emailed?: boolean; emailError?: string; code?: string; error?: string; signedOut?: boolean }>({});
  const copy = (t: string) => { void navigator.clipboard?.writeText(t); emit("confirm"); };
  return (
    <div className="lv-card">
      {!joined ? (
        <>
          <p className="lv-msg" style={{ marginTop: 0 }}>{inviteLive ? `There's a live invite link (runs out ${inviteExpires}). Making a new one stops the old one working.` : `${name} hasn't got a working invite link yet.`}</p>
          <div className="lv-acts">
            {canEmail && <button className="btn btn-accent" disabled={pending} onClick={() => start(async () => { const r = await inviteAction(id, true); if (r.emailed) emit("success"); setOut(r); })}>{inviteLive ? `Email a new link to ${name}` : `Email the invite to ${name}`}</button>}
            <button className={canEmail ? "btn btn-line" : "btn btn-accent"} disabled={pending} onClick={() => start(async () => setOut(await inviteAction(id)))}>{inviteLive ? "Make a new invite link" : "Make invite link"}</button>
          </div>
          {out.emailed && <p className="lv-msg ok">Sent to {email || name}. It works once, for 7 days. The link&apos;s below too if they can&apos;t find it.</p>}
          {out.emailError && <p className="lv-msg err">{out.emailError}</p>}
          {out.link && (
            <>
              {!out.emailed && <p className="lv-msg">Send this to {name} yourself (WhatsApp is fine). It works once, for 7 days.</p>}
              <div className="lv-copy">{out.link}</div>
              <div className="lv-acts" style={{ marginTop: 8 }}>
                <button className="btn btn-line" onClick={() => copy(out.link!)}>Copy link</button>
                <a className="btn btn-line" href={`https://wa.me/?text=${encodeURIComponent(`Here's your link to the RDH app: ${out.link}`)}`} target="_blank" rel="noopener noreferrer">Open WhatsApp</a>
              </div>
            </>
          )}
        </>
      ) : (
        <>
          <p className="lv-msg" style={{ marginTop: 0 }}>New phone, or signing in on the home-screen app? Make a sign-in code. It works once, for 24 hours.</p>
          <div className="lv-acts">
            <button className="btn btn-line" disabled={pending} onClick={() => start(async () => setOut(await codeAction(id)))}>Make sign-in code</button>
            <button className="btn btn-ghost" disabled={pending} onClick={() => start(async () => { await signOutClientAction(id); setOut({ signedOut: true }); })}>Sign them out everywhere</button>
          </div>
          {out.code && <div className="lv-copy" style={{ fontSize: 22, marginTop: 10, display: "inline-block" }}>{out.code}</div>}
          {out.signedOut && <p className="lv-msg ok">Signed out on every phone.</p>}
        </>
      )}
      {out.error && <p className="lv-msg err">{out.error}</p>}
    </div>
  );
}

export function ClientSettings({ id, tierId, status, tiers, joined }: { id: string; tierId: string | null; status: ClientStatus; tiers: { id: string; name: string }[]; joined: boolean }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok?: boolean; error?: string }>({});
  const run = (patch: Parameters<typeof updateClientAction>[1], confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    start(async () => { const r = await updateClientAction(id, patch); setMsg(r.ok ? { ok: true } : { error: r.error }); });
  };
  return (
    <div className="lv-fields">
      <label>Tier
        <select value={tierId ?? ""} disabled={pending} onChange={(e) => run({ tierId: e.target.value })}>
          {!tierId && <option value="">Pick a tier</option>}
          {tiers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </label>
      <label>Status
        <select value={status} disabled={pending} onChange={(e) => run({ status: e.target.value as ClientStatus }, e.target.value === "archived" ? "Archive them? They're signed out and can't sign back in. Their data is kept for a year." : undefined)}>
          {!joined && <option value="invited">Invited</option>}
          {joined && <option value="active">Active</option>}
          <option value="paused">Paused</option>
          <option value="archived">Archived</option>
        </select>
      </label>
      {msg.error && <p className="lv-msg err">{msg.error}</p>}
      {msg.ok && <p className="lv-msg ok">Saved.</p>}
    </div>
  );
}

export function TargetsForm({ id, initial }: { id: string; initial: Targets | null }) {
  const [t, setT] = useState<Targets>(initial ?? { training: { proteinG: 160, carbsG: 250, fatG: 70, daysPerWeek: 4 }, rest: { proteinG: 160, carbsG: 180, fatG: 70, daysPerWeek: 3 } });
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok?: boolean; error?: string }>({});
  const set = (k: keyof Targets, f: keyof Targets["training"], v: string) => setT((x) => ({ ...x, [k]: { ...x[k], [f]: Number(v) } }));
  const kcal = (d: Targets["training"]) => d.proteinG * 4 + d.carbsG * 4 + d.fatG * 9;
  return (
    <div>
      {(["training", "rest"] as const).map((k) => (
        <div key={k} className="lv-fields" style={{ marginBottom: 10 }}>
          <div className="lv-f"><span>{k === "training" ? "Training day" : "Rest day"}</span><span className="num" style={{ color: "var(--ink)", fontSize: 15 }}>{kcal(t[k]).toLocaleString("en-GB")} kcal</span></div>
          <label>Protein g<input inputMode="numeric" value={t[k].proteinG} onChange={(e) => set(k, "proteinG", e.target.value)} /></label>
          <label>Carbs g<input inputMode="numeric" value={t[k].carbsG} onChange={(e) => set(k, "carbsG", e.target.value)} /></label>
          <label>Fat g<input inputMode="numeric" value={t[k].fatG} onChange={(e) => set(k, "fatG", e.target.value)} /></label>
          <label>Days a week<input inputMode="numeric" value={t[k].daysPerWeek} onChange={(e) => set(k, "daysPerWeek", e.target.value)} /></label>
        </div>
      ))}
      <div className="lv-acts">
        <button className="btn btn-accent" disabled={pending} onClick={() => start(async () => { const r = await saveTargetsAction(id, t, ""); setMsg(r.ok ? { ok: true } : { error: r.error }); })}>{initial ? "Publish new targets" : "Publish targets"}</button>
        {msg.error && <span className="lv-msg err">{msg.error}</span>}
        {msg.ok && <span className="lv-msg ok">Published. They&apos;ll see them next time they open the app.</span>}
      </div>
    </div>
  );
}

export function ReplyBox({ checkinId, clientId, initial }: { checkinId: string; clientId: string; initial: string | null }) {
  const [text, setText] = useState(initial ?? "");
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok?: boolean; error?: string }>({});
  return (
    <div>
      <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Your reply. They see it on Today." aria-label="Reply" maxLength={4000} />
      <div className="lv-acts" style={{ marginTop: 8 }}>
        <button className="btn btn-accent" disabled={pending || !text.trim()} onClick={() => start(async () => { const r = await replyAction(checkinId, text, clientId); setMsg(r.ok ? { ok: true } : { error: r.error }); })}>{initial ? "Update reply" : "Send reply"}</button>
        {msg.error && <span className="lv-msg err">{msg.error}</span>}
        {msg.ok && <span className="lv-msg ok">Sent.</span>}
      </div>
    </div>
  );
}
