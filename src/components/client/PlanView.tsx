"use client";

import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import "./extras.css";
import "./book.css";
import "./reminders.css";
import "./onboarding.css";
import "./from-rhys.css";
import { Pressable } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useToast } from "@/components/feedback/Toast";
import { spring } from "@/lib/motion/tokens";
import { END_REASONS, gbp } from "@/domain/business/billing";

export type PlanStatus = "active" | "past_due" | "ending" | "paused" | "ended";
export interface PlanSub { status: PlanStatus; amountPence: number; nextPaymentOn: string; endsOn: string | null; methodKind: "card" | "bacs" | null; last4: string | null; brand?: string }
export interface PlanInvoice { id: string; date: string; amountPence: number; status: "paid" | "failed" | "refunded" }

export interface PlanViewProps {
  sub: PlanSub | null;
  invoices: PlanInvoice[];
  today: string;
  tierName?: string | null;
  /** Rhys's Stripe payment link for their tier, when there's no plan running. */
  startLink?: string | null;
  /** Can open Stripe's page for card and bank details. */
  canManage: boolean;
  /** Prototype: say nothing's connected. */
  demo?: boolean;
  /** Stripe's test mode: say nothing real is charged. */
  testMode?: boolean;
  onPortal: () => Promise<{ url?: string; error?: string }>;
  onEnd: (reason: string) => Promise<{ endsOn?: string; error?: string }>;
  onKeep: () => Promise<{ ok: boolean }>;
  /** Where "message Rhys" goes: the app's messages, or a WhatsApp link. */
  messageHref?: string | null;
  referHref?: string | null;
}

export const fmtLong = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const STATUS: Record<PlanStatus, string> = { active: "Active", past_due: "Payment failed", ending: "Ending", paused: "Paused", ended: "Ended" };

/**
 * The client's plan. Card and bank details are changed on Stripe's own page (the app never sees
 * them). Ending coaching is one step, right here, and goes straight to Rhys. No retention screens.
 */
export function PlanView(p: PlanViewProps) {
  const { emit } = useFeedback();
  const toast = useToast();
  const [portalNote, setPortalNote] = useState(false);
  const [ending, setEnding] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const sub = p.sub;
  const running = sub && sub.status !== "ended";
  const method = sub?.methodKind === "card" ? `${sub.brand ?? "Card"} ending ${sub.last4 ?? "····"}` : sub?.methodKind === "bacs" ? `Direct Debit ending ${sub.last4 ?? "····"}` : null;
  const endsOn = sub ? (sub.nextPaymentOn > p.today ? sub.nextPaymentOn : p.today) : p.today;

  const portal = async () => {
    if (p.demo) { setPortalNote((v) => !v); return; }
    setBusy(true); setErr(null);
    const r: { url?: string; error?: string } = await p.onPortal().catch(() => ({ error: "Couldn't reach the payment page. Try again in a minute." }));
    if (r.url) { window.location.assign(r.url); return; }
    setBusy(false); setErr(r.error ?? "Couldn't open it.");
  };
  const end = async () => {
    setBusy(true); setErr(null);
    const r = await p.onEnd(reason).catch(() => ({ error: "Couldn't send that. Try again." }) as { endsOn?: string; error?: string });
    setBusy(false);
    if (!r.endsOn) { setErr(r.error ?? "Couldn't send that."); return; }
    emit("confirm");
    setEnding(false);
    toast({ title: "Notice sent to Rhys", body: `Your coaching ends on ${fmtLong(r.endsOn)}. No more payments after that.` });
  };
  const keep = async () => {
    setBusy(true);
    const r = await p.onKeep().catch(() => ({ ok: false }));
    setBusy(false);
    if (!r.ok) { setErr("Couldn't change that. Try again."); return; }
    emit("confirm");
    toast({ title: "You're staying on", body: "Payments carry on as normal. Rhys has been told." });
  };

  return (
    <>
      <section className="section" style={{ paddingBottom: 14 }}>
        <div className="label accent">Account</div>
        <h1 className="d-xl" style={{ margin: "8px 0 0" }}>Plan &amp; payments</h1>
        {p.testMode && <p className="t-xs dim rm-demo" style={{ marginTop: 8 }}>Test mode: payments here aren&apos;t real and nothing is charged.</p>}
      </section>

      {!running ? (
        <section className="section" aria-label="Your plan">
          <div className="rm-phone">
            <b>{sub?.status === "ended" ? "Your coaching has ended" : "No plan running yet"}</b>
            {p.startLink ? (
              <>
                <p className="t-s muted">Pay for your first month on Stripe&apos;s secure page. Your card or bank details go to Stripe, never to this app or to Rhys. It then renews monthly until you end it here.</p>
                <a className="btn btn-accent btn-lg" style={{ textDecoration: "none", width: "100%" }} href={p.startLink} rel="noopener">{sub?.status === "ended" ? "Start again" : "Start my coaching"}</a>
              </>
            ) : (
              <p className="t-s muted">Rhys hasn&apos;t set up payments for your plan yet. Nothing to do for now.</p>
            )}
          </div>
        </section>
      ) : (
        <>
          <section className="section" aria-label="Your plan">
            <div className="xx-week">
              <div className="top"><span className="label">{p.tierName ?? "Your plan"}</span><span className={`xx-tag ${sub.status === "active" ? "ok" : "wait"}`}>{STATUS[sub.status]}</span></div>
              <div className="xx-big num">{gbp(sub.amountPence)}<small>a month</small></div>
              <div className="t-s muted">
                {sub.status === "ending" && sub.endsOn ? `Ends on ${fmtLong(sub.endsOn)}. No more payments.` : sub.status === "paused" ? "Paused. No payments while it is." : `Next payment ${fmtLong(sub.nextPaymentOn)}`}
                {method ? ` · ${method}` : ""}
              </div>
              {sub.status === "past_due" && <p className="t-s" style={{ margin: "8px 0 0" }}>Your last payment didn&apos;t go through. Stripe will try again; you can update your card below.</p>}
            </div>
          </section>

          {(p.canManage || p.demo) && (
            <section className="section" aria-label="Payment details" style={{ paddingTop: 12 }}>
              <Pressable className="btn btn-line" style={{ width: "100%" }} feedback="selection" onClick={portal} disabled={busy}>Change card or bank details</Pressable>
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
          )}
        </>
      )}
      {err && <section className="section" style={{ paddingTop: 8 }}><p className="t-s" role="alert" style={{ margin: 0, color: "var(--attention)" }}>{err}</p></section>}

      {p.invoices.length > 0 && (
        <>
          <div className="sec-gap" />
          <section className="section" aria-label="Payments">
            <div className="sec-head"><span className="label">Payments</span></div>
            <ul className="xx-list">
              {p.invoices.map((i) => (
                <li key={i.id}><div><div className="t num">{gbp(i.amountPence)}</div><div className="s">{fmtLong(i.date)}</div></div><span className="t-xs muted">{i.status === "paid" ? "Paid" : i.status === "failed" ? "Failed" : "Refunded"}</span></li>
              ))}
            </ul>
          </section>
        </>
      )}

      {p.referHref && (
        <>
          <div className="sec-gap" />
          <section className="section"><Link href={p.referHref} className="btn btn-line" style={{ width: "100%", textDecoration: "none" }}>Bring a friend</Link></section>
        </>
      )}

      {running && (
        <>
          <div className="sec-gap" />
          <section className="section" aria-label="Ending your coaching">
            <div className="sec-head"><span className="label">Ending your coaching</span></div>
            {sub.status === "ending" && sub.endsOn ? (
              <div className="rm-phone">
                <b>Your coaching ends on {fmtLong(sub.endsOn)}</b>
                <p className="t-s muted">Rhys has your notice. You keep everything until then. Your logs stay yours, and you can ask for a copy.</p>
                <button className="btn btn-line" onClick={keep} disabled={busy}>Keep my coaching</button>
              </div>
            ) : ending ? (
              <motion.div className="bk-confirm" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={spring.snap}>
                <div className="rm-ol">End on {fmtLong(endsOn)}</div>
                <p className="t-s muted" style={{ margin: 0 }}>That&apos;s the end of what you&apos;ve paid for. No more payments after it.</p>
                <label className="xx-f"><span>Why (optional)</span>
                  <select value={reason} onChange={(e) => setReason(e.target.value)}><option value="">Skip</option>{END_REASONS.map((r) => <option key={r}>{r}</option>)}</select>
                </label>
                <div className="st-go" style={{ display: "flex", gap: 12, alignItems: "center" }}>
                  <Pressable className="btn btn-line btn-lg" feedback={null} onClick={end} disabled={busy}>End my coaching</Pressable>
                  <button className="st-later" onClick={() => setEnding(false)}>Not now</button>
                </div>
              </motion.div>
            ) : (
              <>
                <p className="t-s muted" style={{ margin: "0 0 10px" }}>
                  You can end it here any time. It stops at the end of the month you&apos;ve paid for, and Rhys gets told.
                  {p.messageHref ? <> You can also just <a href={p.messageHref} style={{ color: "var(--ink)" }} {...(p.messageHref.startsWith("https://") ? { target: "_blank", rel: "noopener noreferrer" } : {})}>message Rhys</a>.</> : null}
                </p>
                <button className="btn btn-line" onClick={() => setEnding(true)}>End my coaching</button>
              </>
            )}
          </section>
        </>
      )}
      <div className="sec-gap" />
    </>
  );
}
