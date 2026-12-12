"use client";

import { useEffect, useState } from "react";
import { ClientShell } from "@/components/client/ClientShell";
import { PageHeader, backTo } from "@/components/client/ui/Ui";
import { Pressable } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useToast } from "@/components/feedback/Toast";
import { useSafeTransition } from "@/components/feedback/useSafeTransition";
import { END_REASONS, gbp } from "@/domain/business/billing";
import { giveNoticeAction, withdrawNoticeAction } from "@/server/actions/payments";
import type { MyNotice, MyPayments } from "@/server/live/payments";
import "./payments.css";

/** "Sunday 14 February", with the year when it isn't this year's. */
export function endDate(iso: string, today: string): string {
  const d = new Date(`${iso}T12:00:00Z`);
  const words = d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  return iso.slice(0, 4) === today.slice(0, 4) ? words : `${words} ${iso.slice(0, 4)}`;
}

/**
 * The client's payments. Their own price and Stripe link, Stripe's own page for card or bank
 * details, and notice in one tap. Paying another way (bank transfer or cash) shows the price with
 * no links; no price set shows only the notice section. The end date shows before they tap and after. Nothing here
 * holds a card or bank number, and nothing asks them to contact Rhys first.
 */
export function LivePayments({ p }: { p: MyPayments }) {
  const toast = useToast();
  const { emit } = useFeedback();
  const [, start] = useSafeTransition();
  const [busy, setBusy] = useState<"give" | "withdraw" | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  // what the tap just did, shown at once; the server's own answer takes over when the page refreshes
  const [local, setLocal] = useState<{ notice: MyNotice | null } | null>(null);
  useEffect(() => { setLocal(null); }, [p]);
  const notice = local ? local.notice : p.notice;
  const when = (iso: string) => endDate(iso, p.today);
  const paying = p.subscription && p.subscription.status !== "ended";
  const open = notice && !notice.ended ? notice : null;
  // how they pay: through Stripe, another way (bank transfer or cash), or no price set yet
  const how: "stripe" | "other" | "none" = p.other ? "other" : p.pence != null || paying ? "stripe" : "none";
  const carryOn = how === "other" ? "Pay Rhys as normal until then." : how === "stripe" ? "Rhys will stop your payments in Stripe from then." : null;

  const give = () => {
    emit("confirm");
    setError(null);
    setBusy("give");
    start(async () => {
      try {
        const r = await giveNoticeAction(reason);
        if (!r.ok) { emit("warning"); setError(r.error); return; }
        setLocal({ notice: { givenOn: p.today, endsOn: r.endsOn, rule: r.rule, ended: false } });
        toast({ title: "Notice given", body: `Your coaching ends on ${when(r.endsOn)}. Rhys has been told.` });
      } finally { setBusy(null); }
    });
  };
  const withdraw = () => {
    emit("confirm");
    setError(null);
    setBusy("withdraw");
    start(async () => {
      try {
        const r = await withdrawNoticeAction();
        if (!r.ok) { emit("warning"); setError(r.error); return; }
        setLocal({ notice: null });
        setReason("");
        toast({ title: "Notice withdrawn", body: "Your coaching carries on as normal. Rhys has been told." });
      } finally { setBusy(null); }
    });
  };

  return (
    <ClientShell active="more" live>
      <PageHeader back={backTo("more", true)} title="Payments"
        lede={how === "stripe" ? "Payments go through Stripe. Your card and bank details stay with Stripe, and never reach this app or Rhys." : undefined} />

      {how === "other" && (
        <section className="section" aria-label="Your plan">
          <div className="pay-plan">
            <span className="label">{p.tier ?? "Your plan"}</span>
            {p.pence != null && <div className="pay-price num">{gbp(p.pence)}<small>a month</small></div>}
            <p className="t-s muted">You pay Rhys by bank transfer or cash, so there&apos;s nothing to do here.</p>
          </div>
        </section>
      )}

      {how === "stripe" && (
        <>
          <section className="section" aria-label="Your plan">
            <div className="pay-plan">
              <span className="label">{p.tier ?? "Your plan"}</span>
              {p.pence != null
                ? <div className="pay-price num">{gbp(p.pence)}<small>a month</small></div>
                : <p className="t-s muted">Rhys hasn&apos;t put your price in the app yet.</p>}
              {p.subscription?.status === "past_due" && <p className="t-s pay-warn">Your last payment didn&apos;t go through. Check your card or bank details below.</p>}
              {paying && p.subscription!.status !== "past_due" && !open && <p className="t-s muted">Your payments are set up in Stripe.</p>}
            </div>
            {!paying && p.payUrl && (
              <div className="pay-go">
                <a className="btn btn-accent btn-lg btn-block" href={p.payUrl} target="_blank" rel="noopener noreferrer">Pay with Stripe</a>
                <p className="t-xs dim">Opens Stripe&apos;s page. Use the email you sign in with, so your payment lands on your account.</p>
              </div>
            )}
            {!paying && !p.payUrl && p.pence != null && <p className="t-s muted pay-note">Rhys hasn&apos;t added your payment link yet.</p>}
          </section>

          <div className="sec-gap" />
          <section className="section" aria-label="Card or bank details">
            <div className="sec-head"><span className="label">Card or bank details</span></div>
            {p.portalUrl ? (
              <>
                <a className="btn btn-line btn-block" href={p.portalUrl} target="_blank" rel="noopener noreferrer">Change card or bank details</a>
                <p className="t-xs dim pay-note">Opens Stripe&apos;s page, where you can also get your receipts.</p>
              </>
            ) : <p className="t-s muted">The link for this isn&apos;t set up yet.</p>}
          </section>
        </>
      )}

      {how !== "none" && <div className="sec-gap" />}
      <section className="section" aria-label="Ending your coaching">
        <div className="sec-head"><span className="label">Ending your coaching</span></div>
        {notice?.ended ? (
          <div className="pay-notice">
            <b>Your coaching ended on {when(notice.endsOn)}.</b>
          </div>
        ) : open ? (
          <div className="pay-notice" data-testid="notice-given">
            <span className="label">Notice given on {when(open.givenOn)}</span>
            <b className="pay-ends">Your coaching ends on {when(open.endsOn)}.</b>
            <p className="t-s muted">
              {open.rule === "period"
                ? "Payments carry on as normal until then, and nothing's taken after it. Rhys has been told."
                : `Rhys has been told.${carryOn ? ` ${carryOn}` : ""}`}
            </p>
            {open.endsOn > p.today ? (
              <>
                <p className="t-s muted">Changed your mind? You can withdraw it any time before {when(open.endsOn)}.</p>
                <Pressable className="btn btn-line" feedback={null} disabled={busy != null} onClick={withdraw}>{busy === "withdraw" ? "Withdrawing…" : "Withdraw notice"}</Pressable>
              </>
            ) : <p className="t-s muted">Today&apos;s your last day.</p>}
          </div>
        ) : (
          <div className="pay-notice">
            <p className="t-s" style={{ margin: 0 }}>Notice is one month. If you give it today, your coaching ends on</p>
            <b className="pay-ends" data-testid="notice-preview">{when(p.preview.endsOn)}.</b>
            {(p.preview.fromBillingDate || carryOn) && (
              <p className="t-s muted">
                {p.preview.fromBillingDate
                  ? "That's the end of the first month you've paid for that's at least a month away. Nothing's taken after it."
                  : carryOn}
              </p>
            )}
            <label className="xx-f pay-why"><span>Why (optional)</span>
              <select value={reason} onChange={(e) => setReason(e.target.value)}>
                <option value="">Rather not say</option>
                {END_REASONS.filter((r) => r !== "Rather not say").map((r) => <option key={r}>{r}</option>)}
              </select>
            </label>
            <Pressable className="btn btn-line" feedback={null} disabled={busy != null} onClick={give}>{busy === "give" ? "Giving notice…" : "Give notice"}</Pressable>
            <p className="t-xs dim">Rhys gets told straight away. You keep everything in the app until then.</p>
          </div>
        )}
        {error && <p className="pay-err" role="alert">{error}</p>}
      </section>
      <div className="sec-gap" />
    </ClientShell>
  );
}
