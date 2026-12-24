"use client";

import { useState } from "react";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useSafeTransition } from "@/components/feedback/useSafeTransition";
import { ukMobile, ukMobileShown } from "@/domain/business/billing";
import { saveWhatsappAction } from "@/server/actions/calendar";
import type { WhatsAppContact } from "@/server/live/contact";

/** Rhys's WhatsApp number and the switch for the link clients get. A plain wa.me link, nothing connected. */
export function WhatsAppBox({ contact }: { contact: WhatsAppContact }) {
  const { emit } = useFeedback();
  const [pending, start] = useSafeTransition();
  const [saved, setSaved] = useState(contact);
  const [number, setNumber] = useState(contact.number ? ukMobileShown(contact.number) : "");
  const [on, setOn] = useState(contact.on);
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const typed = number.trim(), digits = typed ? ukMobile(typed) : null;
  const dirty = (typed ? digits ?? typed : null) !== saved.number || on !== saved.on;

  const save = () => start(async () => {
    const r = await saveWhatsappAction(number, on).catch(() => ({ ok: false as const, error: "That didn't save. Your number's still here; try again." }));
    if (!r.ok) { emit("warning"); setMsg({ error: r.error }); return; }
    emit("success");
    setSaved(r.saved); setOn(r.saved.on); setNumber(r.saved.number ? ukMobileShown(r.saved.number) : "");
    setMsg({ ok: r.saved.on ? "Saved. Clients have the link now." : "Saved. Clients don't see a link." });
  });

  return (
    <section className="au-box av-box" aria-label="WhatsApp" id="whatsapp">
      <div className="label">WhatsApp</div>
      <p className="t-xs dim" style={{ margin: "6px 0 10px" }}>Clients get a link that opens a chat with you. It&apos;s under automatic messages, and shows when it&apos;s too late to move a booking in the app.</p>
      <div className="av-form">
        <label className="cs-field wide"><span>Your mobile number</span><input type="tel" inputMode="tel" autoComplete="tel" maxLength={40} placeholder="07700 900123" value={number} onChange={(e) => { setNumber(e.target.value); if (!e.target.value.trim()) setOn(false); setMsg({}); }} /></label>
        <label className="au-email wide"><input type="checkbox" checked={on} disabled={!typed} onChange={(e) => { setOn(e.target.checked); setMsg({}); }} /><span>Show clients the link</span></label>
      </div>
      <div className="lv-acts" style={{ marginTop: 10, alignItems: "center" }}>
        <button type="button" className="btn btn-accent" disabled={pending || !dirty} onClick={save}>{pending ? "Saving…" : "Save number"}</button>
        {saved.number && !dirty && <a className="cs-link" href={`https://wa.me/${saved.number}`} target="_blank" rel="noopener noreferrer">Check it opens</a>}
      </div>
      {msg.ok && <p className="lv-msg ok" role="status">{msg.ok}</p>}
      {msg.error && <p className="lv-msg err" role="alert">{msg.error}</p>}
    </section>
  );
}
