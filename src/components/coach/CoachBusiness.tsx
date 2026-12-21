"use client";

import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import "./coach.css";
import "./setup.css";
import "./updates.css";
import "./automations.css";
import "./goals.css";
import { CoachRail } from "./CoachRail";
import { spring } from "@/lib/motion/tokens";
import { gbp, offerProblems, paymentLinkFor, paymentLinkProblem, rewardDue, stripeFee, ukMobile, type Subscription } from "@/domain/business/billing";
import { coachClients, TODAY } from "@/prototype/fixtures";
import { resetBusiness, useBusiness } from "@/prototype/business-store";
import { useCoachSetup } from "@/prototype/setup-store";

const nameOf = (id: string) => coachClients.find((c) => c.id === id)?.name ?? "Client";
const fmt = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const STATUS: Record<Subscription["status"], string> = { active: "Active", past_due: "Payment failed", ending: "Ending", paused: "Paused", ended: "Ended" };

/**
 * Rhys's money page: prices and Stripe payment links per tier, who's paid, who's ending, fees, and
 * the bring-a-friend offer. Nothing here moves money: Stripe does, once it's connected in Phase 1.
 */
export function CoachBusiness() {
  const [b, setB, hydrated] = useBusiness();
  const [setup] = useCoachSetup();
  const [toast, setToast] = useState<string | null>(null);
  const flash = (t: string) => { setToast(t); setTimeout(() => setToast((v) => (v === t ? null : v)), 2600); };
  const [links, setLinks] = useState<Record<string, string>>({});
  const tierName = (id: string) => setup.tiers.find((t) => t.id === id)?.name ?? id;
  const ending = b.subs.filter((s) => s.status === "ending");
  const failed = b.subs.filter((s) => s.status === "past_due");
  const monthly = b.subs.filter((s) => s.status === "active" || s.status === "past_due" || s.status === "ending").reduce((a, s) => a + s.amountPence, 0);
  const fees = b.subs.filter((s) => s.status !== "paused" && s.status !== "ended").reduce((a, s) => a + stripeFee(s.amountPence, s.method.kind), 0);
  const offerBad = offerProblems(b.offer);
  const waOk = !!ukMobile(b.whatsapp);

  return (
    <div className="cw cs cu au cg">
      <CoachRail current="business" />
      <main className="main">
        <div className="mh">
          <div>
            <div className="label">Business</div>
            <h1 className="d-xl" style={{ margin: "8px 0 0" }}>Payments & referrals</h1>
            <div className="sub">Synthetic numbers. Stripe isn&apos;t connected yet, so nothing here charges anyone.</div>
          </div>
          <button className="btn btn-ghost t-xs" onClick={() => { resetBusiness(); flash("Demo reset"); }}>Reset demo</button>
        </div>
        {!hydrated ? <div style={{ minHeight: 400 }} /> : (
          <div className="au-cols">
            <div>
              <div className="pn-facts" style={{ display: "flex", gap: 32, marginTop: 18 }}>
                <div><div className="d-l num">{gbp(monthly)}</div><div className="t-xs muted">a month, before fees</div></div>
                <div><div className="d-l num">{gbp(fees)}</div><div className="t-xs muted">card and Direct Debit fees</div></div>
                <div><div className="d-l num">{failed.length}</div><div className="t-xs muted">failed payments</div></div>
                <div><div className="d-l num">{ending.length}</div><div className="t-xs muted">ending</div></div>
              </div>

              {ending.length > 0 && (
                <>
                  <h2 className="label au-h" style={{ marginTop: 28 }}>Notices</h2>
                  {ending.map((s) => (
                    <div key={s.clientId} className="cg-goal">
                      <div className="h"><b>{nameOf(s.clientId)}</b><span className="au-tag">Ends {fmt(s.endsOn!)}</span></div>
                      <div className="t-s muted">Notice given {fmt(s.noticeGivenOn!)}{s.endReason ? `, ${s.endReason}` : ""}. No more payments will be taken. Worth a message, never a hard sell.</div>
                    </div>
                  ))}
                </>
              )}

              <h2 className="label au-h" style={{ marginTop: 28 }}>Clients</h2>
              <table className="cg-table">
                <thead><tr><th>Client</th><th>Tier</th><th>Amount</th><th>Paid by</th><th>Next</th><th>Status</th></tr></thead>
                <tbody>
                  {b.subs.map((s) => (
                    <tr key={s.clientId}>
                      <td><b>{nameOf(s.clientId)}</b></td>
                      <td>{tierName(s.tierId)}</td>
                      <td className="num">{gbp(s.amountPence)}</td>
                      <td>{s.method.kind === "card" ? `Card ending in ${s.method.last4}` : `Direct Debit ending in ${s.method.last4}`}</td>
                      <td className="num">{s.status === "ending" ? "N/A" : fmt(s.nextPaymentOn)}</td>
                      <td>{s.status === "past_due" ? <span className="cg-flag">{STATUS[s.status]}</span> : STATUS[s.status]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <h2 className="label au-h" style={{ marginTop: 28 }}>Prices and payment links</h2>
              <p className="t-s muted" style={{ margin: "0 0 10px" }}>Make a payment link in Stripe for each tier and paste it here. The app adds the client&apos;s id to it so the payment lands on the right person.</p>
              <table className="cg-table">
                <thead><tr><th>Tier</th><th>£ a month</th><th>You keep (card / Direct Debit)</th><th>Stripe payment link</th></tr></thead>
                <tbody>
                  {setup.tiers.map((t) => {
                    const p = b.prices[t.id] ?? 0;
                    const v = links[t.id] ?? b.paymentLinks[t.id] ?? "";
                    const bad = paymentLinkProblem(v);
                    return (
                      <tr key={t.id}>
                        <td><b>{t.name}</b></td>
                        <td><input type="number" min={0} step={1} aria-label={`${t.name} price`} value={p / 100} onChange={(e) => setB((x) => ({ ...x, prices: { ...x.prices, [t.id]: Math.round((Number(e.target.value) || 0) * 100) } }))} /></td>
                        <td className="num t-s">{gbp(p - stripeFee(p, "card"))} / {gbp(p - stripeFee(p, "bacs"))}</td>
                        <td>
                          <input style={{ width: "100%" }} aria-label={`${t.name} payment link`} placeholder="https://buy.stripe.com/…" value={v} onChange={(e) => setLinks((l) => ({ ...l, [t.id]: e.target.value }))}
                            onBlur={() => { if (links[t.id] === undefined || bad) return; setB((x) => ({ ...x, paymentLinks: { ...x.paymentLinks, [t.id]: v.trim() } })); flash(`${t.name}: link saved.`); }} />
                          {bad ? <div className="au-bad t-xs">{bad}</div> : v ? (
                            <button className="cg-link" style={{ padding: 0, minHeight: 28 }} onClick={() => { navigator.clipboard?.writeText(paymentLinkFor(v, "CLIENT_ID")).catch(() => undefined); flash("Copied, with a space for the client's id."); }}>Copy link for a client</button>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <p className="t-xs dim" style={{ marginTop: 8 }}>Stripe&apos;s UK pricing: cards 1.5% + 20p, Bacs Direct Debit 1% (20p to £4). Direct Debit is cheaper on every tier here. Stripe Billing may add a small percentage on subscriptions, not counted here.</p>

              <h2 className="label au-h" style={{ marginTop: 28 }}>Bring a friend</h2>
              <div className="cu-compose" style={{ marginTop: 0 }}>
                <div className="cu-grid">
                  <label className="au-email cs-field wide"><input type="checkbox" checked={b.offer.on} onChange={(e) => setB((x) => ({ ...x, offer: { ...x.offer, on: e.target.checked } }))} /><span>Offer is on</span></label>
                  <label className="cs-field"><span>Friend gets % off their first month</span><input type="number" min={0} max={50} value={b.offer.friendPercentOff} onChange={(e) => setB((x) => ({ ...x, offer: { ...x.offer, friendPercentOff: Number(e.target.value) } }))} /></label>
                  <label className="cs-field"><span>Client gets % off one month</span><input type="number" min={0} max={100} value={b.offer.referrerPercentOff} onChange={(e) => setB((x) => ({ ...x, offer: { ...x.offer, referrerPercentOff: Number(e.target.value) } }))} /></label>
                </div>
                {offerBad.length > 0 && <ul className="cu-problems">{offerBad.map((p) => <li key={p}>{p}</li>)}</ul>}
              </div>
              <table className="cg-table" style={{ marginTop: 12 }}>
                <thead><tr><th>Referred by</th><th>Signed up</th><th>First payment</th><th>Their reward</th></tr></thead>
                <tbody>
                  {b.referrals.map((r) => (
                    <tr key={r.id}>
                      <td><b>{nameOf(r.referrerId)}</b></td>
                      <td className="num">{fmt(r.joinedOn)}</td>
                      <td className="num">{r.paidOn ? fmt(r.paidOn) : "Not yet"}</td>
                      <td>{r.status === "rewarded" ? "Applied" : rewardDue(r, TODAY) ? "Due now" : r.status === "paid" ? "After their 14 days" : r.status === "blocked" ? "Blocked" : "Waiting"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <aside className="au-side">
              <section className="au-box" aria-label="WhatsApp">
                <div className="label">WhatsApp</div>
                <label className="cs-field" style={{ marginTop: 10 }}><span>Your number</span><input value={b.whatsapp} onChange={(e) => setB((x) => ({ ...x, whatsapp: e.target.value }))} /></label>
                {!waOk && <div className="au-bad t-xs">Use a UK mobile.</div>}
                <label className="au-email" style={{ marginTop: 10 }}><input type="checkbox" checked={b.whatsappOn} onChange={(e) => setB((x) => ({ ...x, whatsappOn: e.target.checked }))} />Show &quot;Message Rhys on WhatsApp&quot;</label>
                <p className="t-xs dim" style={{ margin: "8px 0 0" }}>A plain link that opens WhatsApp. Free, nothing to connect. Clients are told to keep health details and photos in the check-in.</p>
              </section>
              <section className="au-box" aria-label="Stripe customer portal">
                <div className="label">What clients can do in Stripe</div>
                <ul className="au-rules">
                  <li>Change card, or switch to Direct Debit: on</li>
                  <li>See and download invoices: on</li>
                  <li>Change plan: off (that&apos;s a chat with you)</li>
                  <li>Cancel: off in Stripe. They end it in the app instead, one step, and you&apos;re told straight away.</li>
                </ul>
                <p className="t-xs dim" style={{ margin: "8px 0 0" }}>UK rules due from January 2027 say people who sign up online must be able to end online, easily. Making them go through you could break that. See the decision note in the docs.</p>
              </section>
            </aside>
          </div>
        )}
      </main>
      <AnimatePresence>
        {toast && <motion.div className="cs-toast" role="status" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} transition={spring.snap}>{toast}</motion.div>}
      </AnimatePresence>
    </div>
  );
}
