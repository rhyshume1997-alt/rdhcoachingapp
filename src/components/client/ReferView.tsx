"use client";

import { useState } from "react";
import { I } from "./icons";
import "./extras.css";
import "./reminders.css";
import "./from-rhys.css";
import { Pressable } from "@/components/motion/primitives";
import { useToast } from "@/components/feedback/Toast";

export interface ReferViewProps {
  on: boolean;
  friendPercentOff: number;
  referrerPercentOff: number;
  /** Their code, if it's been made. */
  code: string | null;
  counts: { joined: number; paid: number; rewarded: number };
  demo?: boolean;
  /** Makes the code (in Stripe, live). */
  onMakeCode?: () => Promise<{ code?: string; error?: string }>;
}

/**
 * Bring a friend. The friend gets money off their first month; the client gets money off a month
 * once the friend's first payment has cleared and their 14 days are up. Counts only, never names.
 */
export function ReferView(p: ReferViewProps) {
  const toast = useToast();
  const [code, setCode] = useState(p.code);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const text = (c: string) => `I train with Rhys at RDH Coaching. Use my code ${c} when you pay for your first month and you get ${p.friendPercentOff}% off it.`;

  const make = async () => {
    if (!p.onMakeCode) return;
    setBusy(true); setErr(null);
    const r = await p.onMakeCode().catch(() => ({ error: "Couldn't make your code. Try again in a minute." }) as { code?: string; error?: string });
    setBusy(false);
    if (r.code) setCode(r.code); else setErr(r.error ?? "Couldn't make your code.");
  };
  const share = async () => {
    if (!code) return;
    if (typeof navigator !== "undefined" && navigator.share) {
      try { await navigator.share({ title: "RDH Coaching", text: text(code) }); } catch { /* closed the sheet */ }
      return;
    }
    await navigator.clipboard?.writeText(text(code)).catch(() => undefined);
    toast({ title: "Copied", body: "Paste it wherever you like." });
  };

  return (
    <>
      <section className="section" style={{ paddingBottom: 14 }}>
        <div className="label accent">Bring a friend</div>
        <h1 className="d-xl" style={{ margin: "8px 0 0" }}>Train with a mate</h1>
      </section>
      {!p.on ? <section className="section"><p className="fr-empty">Rhys isn&apos;t running this right now.</p></section> : (
        <>
          <section className="section" aria-label="The offer">
            <div className="xx-week">
              <div className="top"><span className="label">They get</span><span className="label">You get</span></div>
              <div className="top">
                <span className="xx-big num">{p.friendPercentOff}%<small>off month one</small></span>
                <span className="xx-big num" style={{ textAlign: "right" }}>{p.referrerPercentOff}%<small>off a month</small></span>
              </div>
              <p className="t-s muted" style={{ margin: 0 }}>Yours comes off once they&apos;ve paid their first month and been with Rhys two weeks. One per friend. They need an invite from Rhys to join, so tell Rhys too.</p>
            </div>
          </section>
          <section className="section" aria-label="Your code" style={{ paddingTop: 18 }}>
            {code ? (
              <>
                <div className="xx-f"><span>Your code</span><div className="xx-big num" style={{ fontSize: 34 }}>{code}</div></div>
                <p className="t-xs dim" style={{ margin: "6px 0 14px" }}>They type it on the payment page when they pay for their first month.</p>
                <Pressable className="btn btn-accent btn-lg" style={{ width: "100%" }} feedback="confirm" onClick={share}><I.share /> Send it to a friend</Pressable>
              </>
            ) : (
              <Pressable className="btn btn-accent btn-lg" style={{ width: "100%" }} feedback="confirm" onClick={make} disabled={busy}>Get my code</Pressable>
            )}
            {err && <p className="t-s" role="alert" style={{ marginTop: 10, color: "var(--attention)" }}>{err}</p>}
            {p.demo && <p className="t-xs dim rm-demo" style={{ marginTop: 10 }}>Demo: codes go live with the app.</p>}
          </section>
          <div className="sec-gap" />
          <section className="section" aria-label="So far">
            <div className="sec-head"><span className="label">So far</span></div>
            <div className="pg-facts">
              <div><div className="v num">{p.counts.joined}</div><div className="k">signed up</div></div>
              <div><div className="v num">{p.counts.paid}</div><div className="k">first month paid</div></div>
              <div><div className="v num">{p.counts.rewarded}</div><div className="k">months off for you</div></div>
            </div>
            <p className="t-xs dim" style={{ marginTop: 10 }}>You won&apos;t see who. That&apos;s up to them to tell you.</p>
          </section>
        </>
      )}
      <div className="sec-gap" />
    </>
  );
}
