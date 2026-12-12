"use client";

import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { ClientShell, ProtoBar } from "./ClientShell";
import "./extras.css";
import "./book.css";
import "./reminders.css";
import "./onboarding.css";
import "./from-rhys.css";
import { Wordmark } from "@/components/brand/Wordmark";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { Pressable } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useToast } from "@/components/feedback/Toast";
import { spring } from "@/lib/motion/tokens";
import { END_REASONS, gbp, giveNotice, noticeEndDate, withdrawNotice } from "@/domain/business/billing";
import { TODAY } from "@/prototype/fixtures";
import { useBusiness } from "@/prototype/business-store";
import { DEMO_CLIENT_ID, useCoachSetup } from "@/prototype/setup-store";
import { logActivity } from "@/prototype/activity-store";
import { BackLink } from "@/components/ui/BackLink";

const ME = DEMO_CLIENT_ID;
const fmt = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/**
 * The client's plan. Card and bank details are changed in Stripe's own secure page (the app never
 * sees them). Ending coaching is one step, right here, and goes straight to Rhys.
 */
export function BillingPage() {
  const [b, setB, hydrated] = useBusiness();
  const [setup] = useCoachSetup();
  const { emit } = useFeedback();
  const toast = useToast();
  const [portalNote, setPortalNote] = useState(false);
  const [ending, setEnding] = useState(false);
  const [reason, setReason] = useState("");
  if (!hydrated) return <ClientShell active="more"><div style={{ minHeight: 600 }} /></ClientShell>;
  const sub = b.subs.find((s) => s.clientId === ME);
  if (!sub) return <ClientShell active="more"><p className="section">No plan found.</p></ClientShell>;
  const tier = setup.tiers.find((t) => t.id === sub.tierId);
  const invoices = b.invoices.filter((i) => i.clientId === ME);
  const setSub = (s: typeof sub) => setB((x) => ({ ...x, subs: x.subs.map((y) => (y.clientId === ME ? s : y)) }));

  const end = () => {
    const r = giveNotice(sub, TODAY, reason || undefined);
    emit("confirm");
    setSub(r.sub);
    setEnding(false);
    toast({ title: "Notice sent to Rhys", body: r.confirmation.replace(r.sub.endsOn!, fmt(r.sub.endsOn!)) });
    logActivity("You ended your coaching", `Ends ${fmt(r.sub.endsOn!)}. Confirmation sent to your email.`);
  };

  return (
    <ClientShell active="more">
      <ProtoBar items={[{ href: "/client/more", label: "← More" }, { href: "/coach/business", label: "Rhys's side →" }]} />
      <BackLink href="/client/more" label="More" />
      <header className="app-top">
        <Wordmark height={20} />
        <div className="right"><ThemeToggle compact /></div>
      </header>
      <section className="section" style={{ paddingBottom: 14 }}>
        <div className="label accent">Account</div>
        <h1 className="d-xl" style={{ margin: "8px 0 0" }}>Plan & payments</h1>
      </section>

      <section className="section" aria-label="Your plan">
        <div className="xx-week">
          <div className="top"><span className="label">{tier?.name ?? "Your plan"}</span><span className={`xx-tag ${sub.status === "active" ? "ok" : "wait"}`}>{sub.status === "ending" ? "Ending" : sub.status === "past_due" ? "Payment failed" : sub.status === "paused" ? "Paused" : "Active"}</span></div>
          <div className="xx-big num">{gbp(sub.amountPence)}<small>a month</small></div>
          <div className="t-s muted">
            {sub.status === "ending" && sub.endsOn ? `Ends on ${fmt(sub.endsOn)}. No more payments.` : `Next payment ${fmt(sub.nextPaymentOn)}`}
            {" · "}{sub.method.kind === "card" ? `${sub.method.brand} ending ${sub.method.last4}` : `Direct Debit ending ${sub.method.last4}`}
          </div>
        </div>
      </section>

      <section className="section" aria-label="Payment details" style={{ paddingTop: 12 }}>
        <Pressable className="btn btn-line" style={{ width: "100%" }} feedback="selection" onClick={() => setPortalNote((v) => !v)}>Change card or bank details</Pressable>
        <AnimatePresence>
          {portalNote && (
            <motion.div className="rm-phone" style={{ marginTop: 10 }} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={spring.snap} role="note">
              <b>This opens Stripe&apos;s secure page</b>
              <p className="t-s muted">Change your card or bank details, and download receipts. Your details go to Stripe, never to this app or to Rhys.</p>
              <p className="t-xs dim rm-demo">Demo: no payment account is connected yet, so nothing opens.</p>
            </motion.div>
          )}
        </AnimatePresence>
      </section>

      <div className="sec-gap" />
      <section className="section" aria-label="Payments">
        <div className="sec-head"><span className="label">Payments</span></div>
        <ul className="xx-list">
          {invoices.map((i) => (
            <li key={i.id}><div><div className="t num">{gbp(i.amountPence)}</div><div className="s">{fmt(i.date)}</div></div><span className="t-xs muted">{i.status === "paid" ? "Paid" : i.status === "failed" ? "Failed" : "Refunded"}</span></li>
          ))}
        </ul>
      </section>

      <div className="sec-gap" />
      <section className="section" aria-label="Ending your coaching">
        <div className="sec-head"><span className="label">Ending your coaching</span></div>
        {sub.status === "ending" ? (
          <div className="rm-phone">
            <b>Your coaching ends on {fmt(sub.endsOn!)}</b>
            <p className="t-s muted">Rhys has your notice. Payments carry on until then and stop after it. Your logs stay yours, and you can ask for a copy.</p>
            <button className="btn btn-line" onClick={() => { setSub(withdrawNotice(sub)); emit("confirm"); toast({ title: "You're staying on", body: "Payments carry on as normal. Rhys has been told." }); logActivity("You kept your coaching", "Notice withdrawn"); }}>Keep my coaching</button>
          </div>
        ) : ending ? (
          <motion.div className="bk-confirm" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={spring.snap}>
            <div className="rm-ol">End on {fmt(noticeEndDate(TODAY, sub.nextPaymentOn).endsOn)}</div>
            <p className="t-s muted" style={{ margin: 0 }}>Notice is one month, so that&apos;s the end of the first month you&apos;ve paid for that&apos;s at least a month away. No more payments after it.</p>
            <label className="xx-f"><span>Why (optional)</span>
              <select value={reason} onChange={(e) => setReason(e.target.value)}><option value="">Skip</option>{END_REASONS.map((r) => <option key={r}>{r}</option>)}</select>
            </label>
            <div className="st-go" style={{ display: "flex", gap: 12, alignItems: "center" }}>
              <Pressable className="btn btn-line btn-lg" feedback={null} onClick={end}>End my coaching</Pressable>
              <button className="st-later" onClick={() => setEnding(false)}>Not now</button>
            </div>
          </motion.div>
        ) : (
          <>
            <p className="t-s muted" style={{ margin: "0 0 10px" }}>You can end it here any time. Notice is one month, and Rhys gets told. You can also just <Link href="/client/message" style={{ color: "var(--ink)" }}>message Rhys</Link>.</p>
            <button className="btn btn-line" onClick={() => setEnding(true)}>End my coaching</button>
          </>
        )}
      </section>
      <div className="sec-gap" />
    </ClientShell>
  );
}
