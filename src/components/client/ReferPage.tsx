"use client";

import { useState } from "react";
import { ClientShell, ProtoBar } from "./ClientShell";
import { I } from "./icons";
import "./extras.css";
import "./reminders.css";
import "./from-rhys.css";
import { Wordmark } from "@/components/brand/Wordmark";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { Pressable } from "@/components/motion/primitives";
import { useToast } from "@/components/feedback/Toast";
import { referralCode, referralLink, referralSummary } from "@/domain/business/billing";
import * as F from "@/prototype/fixtures";
import { useBusiness } from "@/prototype/business-store";
import { DEMO_CLIENT_ID } from "@/prototype/setup-store";
import { BackLink } from "@/components/ui/BackLink";

const ME = DEMO_CLIENT_ID;

/**
 * Bring a friend. The friend gets money off their first month; the client gets money off a month
 * once the friend's first payment has cleared and their 14 days are up. Counts only, never names.
 */
export function ReferPage() {
  const [b, , hydrated] = useBusiness();
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  if (!hydrated) return <ClientShell active="coach"><div style={{ minHeight: 600 }} /></ClientShell>;
  const first = F.client.firstName;
  const code = referralCode(first, ME);
  const link = referralLink(code);
  const sum = referralSummary(b.referrals, ME);
  const o = b.offer;
  const text = `I train with Rhys at RDH Coaching. Use my link and you get ${o.friendPercentOff}% off your first month: ${link}`;

  const share = async () => {
    if (typeof navigator !== "undefined" && navigator.share) {
      try { await navigator.share({ title: "RDH Coaching", text }); return; } catch { /* closed the sheet */ return; }
    }
    await navigator.clipboard?.writeText(text).catch(() => undefined);
    setCopied(true);
    toast({ title: "Copied", body: "Paste it wherever you like." });
  };

  return (
    <ClientShell active="coach">
      <ProtoBar items={[{ href: "/client/more", label: "← More" }, { href: "/coach/business", label: "Rhys's side →" }]} />
      <BackLink href="/client/more" label="More" />
      <header className="app-top">
        <Wordmark height={20} />
        <div className="right"><ThemeToggle compact /></div>
      </header>
      <section className="section" style={{ paddingBottom: 14 }}>
        <div className="label accent">Bring a friend</div>
        <h1 className="d-xl" style={{ margin: "8px 0 0" }}>Train with a mate</h1>
      </section>
      {!o.on ? <section className="section"><p className="fr-empty">Rhys isn&apos;t running this right now.</p></section> : (
        <>
          <section className="section" aria-label="The offer">
            <div className="xx-week">
              <div className="top"><span className="label">They get</span><span className="label">You get</span></div>
              <div className="top">
                <span className="xx-big num">{o.friendPercentOff}%<small>off month one</small></span>
                <span className="xx-big num" style={{ textAlign: "right" }}>{o.referrerPercentOff}%<small>off a month</small></span>
              </div>
              <p className="t-s muted" style={{ margin: 0 }}>Yours comes off once they&apos;ve paid their first month and been with Rhys two weeks. One per friend.</p>
            </div>
          </section>
          <section className="section" aria-label="Your link" style={{ paddingTop: 18 }}>
            <div className="xx-f"><span>Your code</span><div className="xx-big num" style={{ fontSize: 34 }}>{code}</div></div>
            <div className="t-xs dim" style={{ wordBreak: "break-all", margin: "6px 0 14px" }}>{link}</div>
            <Pressable className="btn btn-accent btn-lg" style={{ width: "100%" }} feedback="confirm" onClick={share}><I.share /> Send it to a friend</Pressable>
            <p className="t-xs dim rm-demo" style={{ marginTop: 10 }}>{copied ? "Copied. " : ""}Demo: the link goes live with the app.</p>
          </section>
          <div className="sec-gap" />
          <section className="section" aria-label="So far">
            <div className="sec-head"><span className="label">So far</span></div>
            <div className="pg-facts">
              <div><div className="v num">{sum.joined}</div><div className="k">signed up</div></div>
              <div><div className="v num">{sum.paid}</div><div className="k">first month paid</div></div>
              <div><div className="v num">{sum.rewarded}</div><div className="k">months off for you</div></div>
            </div>
            <p className="t-xs dim" style={{ marginTop: 10 }}>You won&apos;t see who. That&apos;s up to them to tell you.</p>
          </section>
        </>
      )}
      <div className="sec-gap" />
    </ClientShell>
  );
}
