"use client";

import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import "@/components/coach/setup.css";
import "@/components/coach/updates.css";
import "@/components/coach/automations.css";
import "@/components/coach/goals.css";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { spring } from "@/lib/motion/tokens";
import { gbp, offerProblems, paymentLinkProblem, stripeFee, ukMobile } from "@/domain/business/billing";
import { saveReferralOfferAction, savePaymentLinkAction, saveWhatsAppAction } from "@/server/actions/billing";
import type { BusinessData } from "@/server/live/billing";

const fmt = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const STATUS: Record<string, string> = { active: "Active", past_due: "Payment failed", ending: "Ending", paused: "Paused", ended: "Ended" };
const EVENTS = ["checkout.session.completed", "customer.subscription.updated", "customer.subscription.deleted", "invoice.paid", "invoice.payment_failed", "charge.refunded"];

/**
 * Rhys's money page, live. Stripe holds the money; this shows what Stripe has told us, takes
 * payment links per tier, and runs the bring-a-friend offer. Each save goes straight away.
 */
export function LiveBusiness({ data: d, today }: { data: BusinessData; today: string }) {
  const router = useRouter();
  const { emit } = useFeedback();
  const [toast, setToast] = useState<string | null>(null);
  const flash = (t: string) => { setToast(t); setTimeout(() => setToast((v) => (v === t ? null : v)), 2600); };
  const [links, setLinks] = useState<Record<string, string>>({});
  const [linkErr, setLinkErr] = useState<Record<string, string>>({});
  const [offer, setOffer] = useState({ on: d.offer.on, friendPercentOff: d.offer.friendPercentOff, referrerPercentOff: d.offer.referrerPercentOff });
  const [offerErr, setOfferErr] = useState<string | null>(null);
  const [wa, setWa] = useState({ number: d.whatsapp ? `0${d.whatsapp.slice(2)}` : "", on: d.whatsappOn });
  const [waErr, setWaErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const live = d.clients.filter((c) => c.status !== "ended");
  const ending = d.clients.filter((c) => c.status === "ending");
  const failed = d.clients.filter((c) => c.status === "past_due");
  const monthly = d.clients.filter((c) => c.status === "active" || c.status === "past_due" || c.status === "ending").reduce((a, c) => a + c.amountPence, 0);
  const fees = live.filter((c) => c.status !== "paused").reduce((a, c) => a + stripeFee(c.amountPence, c.methodKind === "bacs" ? "bacs" : "card"), 0);
  const offerBad = offerProblems(offer);
  const offerDirty = offer.on !== d.offer.on || offer.friendPercentOff !== d.offer.friendPercentOff || offer.referrerPercentOff !== d.offer.referrerPercentOff;
  const waDirty = wa.on !== d.whatsappOn || (wa.number.trim() ? ukMobile(wa.number) : "") !== (d.whatsapp || "");

  const saveLink = async (tierId: string, name: string) => {
    const v = links[tierId];
    if (v === undefined) return;
    const bad = paymentLinkProblem(v);
    if (bad) { setLinkErr((e) => ({ ...e, [tierId]: bad })); return; }
    setBusy(true);
    const r = await savePaymentLinkAction(tierId, v);
    setBusy(false);
    if (r.error) { emit("warning"); setLinkErr((e) => ({ ...e, [tierId]: r.error! })); return; }
    setLinkErr((e) => { const { [tierId]: _, ...rest } = e; return rest; });
    setLinks((l) => { const { [tierId]: _, ...rest } = l; return rest; });
    emit("success"); flash(v.trim() ? `${name}: link saved.` : `${name}: link taken off.`); router.refresh();
  };
  const saveOffer = async () => {
    setBusy(true); setOfferErr(null);
    const r = await saveReferralOfferAction(offer);
    setBusy(false);
    if (r.error) { emit("warning"); setOfferErr(r.error); return; }
    emit("success"); flash(offer.on ? "Offer saved and on." : "Offer saved. It's off."); router.refresh();
  };
  const saveWa = async () => {
    setBusy(true); setWaErr(null);
    const r = await saveWhatsAppAction(wa.number, wa.on);
    setBusy(false);
    if (r.error) { emit("warning"); setWaErr(r.error); return; }
    emit("success"); flash("WhatsApp saved."); router.refresh();
  };

  return (
    <div className="cs cu au cg">
      <div className="mh">
        <div>
          <div className="label">Business</div>
          <h1 className="d-xl" style={{ margin: "8px 0 0" }}>Payments &amp; referrals</h1>
          <div className="sub">
            {d.stripe === "test" ? "Stripe is in test mode: nothing real is charged." : d.stripe === "live" ? "Stripe is live. Payments here are real." : "Stripe isn't connected yet, so nothing here charges anyone."}
            {d.stripe && !d.webhook ? " The webhook isn't set up, so payments won't show here yet." : ""}
          </div>
        </div>
      </div>
      <div className="au-cols">
        <div>
          <div className="pn-facts" style={{ display: "flex", gap: 32, marginTop: 18, flexWrap: "wrap" }}>
            <div><div className="d-l num">{gbp(monthly)}</div><div className="t-xs muted">a month, before fees</div></div>
            <div><div className="d-l num">{gbp(fees)}</div><div className="t-xs muted">card and Direct Debit fees</div></div>
            <div><div className="d-l num">{failed.length}</div><div className="t-xs muted">failed payments</div></div>
            <div><div className="d-l num">{ending.length}</div><div className="t-xs muted">ending</div></div>
          </div>

          {ending.length > 0 && (
            <>
              <h2 className="label au-h" style={{ marginTop: 28 }}>Notices</h2>
              {ending.map((s) => (
                <div key={s.id} className="cg-goal">
                  <div className="h"><b><Link href={`/rhys/clients/${s.id}`} style={{ color: "var(--ink)" }}>{s.name}</Link></b><span className="au-tag">Ends {s.endsOn ? fmt(s.endsOn) : "soon"}</span></div>
                  <div className="t-s muted">{s.noticeOn ? `Notice given ${fmt(s.noticeOn)}` : "Cancelled in Stripe"}{s.reason ? ` · ${s.reason}` : ""}. No more payments will be taken.{s.syncing ? " Stripe hasn't caught up yet; it'll be retried." : ""} Worth a message, never a hard sell.</div>
                </div>
              ))}
            </>
          )}

          <h2 className="label au-h" style={{ marginTop: 28 }}>Clients</h2>
          {d.clients.length === 0 ? <p className="t-s muted">Nobody&apos;s paid through Stripe yet. Once a client pays with one of your links, they show up here.</p> : (
            <table className="cg-table" aria-label="Client payments">
              <thead><tr><th>Client</th><th>Tier</th><th>Amount</th><th>Paid by</th><th>Next</th><th>Status</th></tr></thead>
              <tbody>
                {d.clients.map((s) => (
                  <tr key={s.id}>
                    <td><b>{s.name}</b></td>
                    <td>{s.tier ?? "—"}</td>
                    <td className="num">{gbp(s.amountPence)}</td>
                    <td>{s.methodKind === "card" ? `Card ·${s.last4 ?? ""}` : s.methodKind === "bacs" ? `Direct Debit ·${s.last4 ?? ""}` : "—"}</td>
                    <td className="num">{s.status === "ending" || s.status === "ended" ? "—" : fmt(s.nextPaymentOn)}</td>
                    <td>{s.status === "past_due" ? <span className="cg-flag">{STATUS[s.status]}</span> : STATUS[s.status] ?? s.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {d.unpaid.length > 0 && <p className="t-xs dim" style={{ marginTop: 8 }}>No plan running yet: {d.unpaid.map((u) => u.name).join(", ")}. They see a Start button in the app once their tier has a payment link.</p>}

          <h2 className="label au-h" style={{ marginTop: 28 }}>Payment links</h2>
          <p className="t-s muted" style={{ margin: "0 0 10px" }}>Make a payment link in Stripe for each tier (a monthly price, promotion codes allowed) and paste it here. The app adds the client&apos;s id and email so the payment lands on the right person.</p>
          <table className="cg-table" aria-label="Payment links">
            <thead><tr><th>Tier</th><th>Price</th><th>You keep (card / Direct Debit)</th><th>Stripe payment link</th></tr></thead>
            <tbody>
              {d.tiers.map((t) => {
                const v = links[t.id] ?? t.link ?? "";
                const p = t.amountPence;
                return (
                  <tr key={t.id}>
                    <td><b>{t.name}</b></td>
                    <td className="num">{p != null ? `${gbp(p)}${t.interval && t.interval !== "month" ? ` a ${t.interval}` : ""}` : "—"}</td>
                    <td className="num t-s">{p != null ? `${gbp(p - stripeFee(p, "card"))} / ${gbp(p - stripeFee(p, "bacs"))}` : "—"}</td>
                    <td>
                      <div style={{ display: "flex", gap: 8 }}>
                        <input style={{ flex: 1 }} aria-label={`${t.name} payment link`} placeholder="https://buy.stripe.com/…" value={v} onChange={(e) => setLinks((l) => ({ ...l, [t.id]: e.target.value }))} />
                        {links[t.id] !== undefined && links[t.id] !== (t.link ?? "") && <button className="btn btn-line t-xs" disabled={busy} onClick={() => saveLink(t.id, t.name)}>Save</button>}
                      </div>
                      {linkErr[t.id] && <div className="au-bad t-xs" role="alert">{linkErr[t.id]}</div>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {d.tiers.length === 0 && <p className="t-s muted">Make your tiers under Questions &amp; habits first.</p>}
          <p className="t-xs dim" style={{ marginTop: 8 }}>Stripe&apos;s UK pricing: cards 1.5% + 20p, Bacs Direct Debit 1% (20p to £4). Stripe Billing may add a small percentage on subscriptions, not counted here.</p>

          <h2 className="label au-h" style={{ marginTop: 28 }}>Bring a friend</h2>
          <div className="cu-compose" style={{ marginTop: 0 }}>
            <div className="cu-grid">
              <label className="au-email cs-field wide"><input type="checkbox" checked={offer.on} onChange={(e) => setOffer((o) => ({ ...o, on: e.target.checked }))} /><span>Offer is on</span></label>
              <label className="cs-field"><span>Friend gets % off their first month</span><input type="number" min={0} max={50} value={offer.friendPercentOff} onChange={(e) => setOffer((o) => ({ ...o, friendPercentOff: Number(e.target.value) }))} /></label>
              <label className="cs-field"><span>Client gets % off one month</span><input type="number" min={0} max={100} value={offer.referrerPercentOff} onChange={(e) => setOffer((o) => ({ ...o, referrerPercentOff: Number(e.target.value) }))} /></label>
            </div>
            {(offerBad.length > 0 || offerErr) && <ul className="cu-problems" role="alert">{(offerErr ? [offerErr] : offerBad).map((p) => <li key={p}>{p}</li>)}</ul>}
            <div style={{ display: "flex", gap: 12, alignItems: "center", marginTop: 10 }}>
              <button className="btn btn-accent" disabled={busy || !offerDirty || offerBad.length > 0} onClick={saveOffer}>Save offer</button>
              {d.offer.on && d.stripe && !d.offer.ready && <span className="t-xs muted">Setting up the discount in Stripe…</span>}
            </div>
          </div>
          {d.referrals.length > 0 && (
            <table className="cg-table" style={{ marginTop: 12 }} aria-label="Referrals">
              <thead><tr><th>Referred by</th><th>Friend</th><th>Signed up</th><th>First payment</th><th>Their reward</th></tr></thead>
              <tbody>
                {d.referrals.map((r) => {
                  const due = r.paidOn && (Date.parse(today) - Date.parse(r.paidOn)) / 86_400_000 >= 14;
                  return (
                    <tr key={r.id}>
                      <td><b>{r.referrer}</b></td>
                      <td>{r.friend}</td>
                      <td className="num">{fmt(r.joinedOn)}</td>
                      <td className="num">{r.paidOn ? fmt(r.paidOn) : r.status === "blocked" ? "—" : "Not yet"}</td>
                      <td>{r.status === "rewarded" ? `Applied ${r.rewardedOn ? fmt(r.rewardedOn) : ""}` : r.status === "blocked" ? `Doesn't count (${r.reason === "same_card" ? "same card" : r.reason === "self" ? "same person" : "returning client"})` : r.status === "paid" ? (due ? "Going on now" : "After their 14 days") : "Waiting"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          <p className="t-xs dim" style={{ marginTop: 8 }}>Each client gets their own code in the app. The friend types it on the payment page. Their discount comes off the first month; the client&apos;s comes off their next payment once the friend&apos;s first payment is 14 days old and they&apos;re still with you. Same person, same card or a returning client doesn&apos;t count. Clients see counts, never names.</p>
        </div>

        <aside className="au-side">
          <section className="au-box" aria-label="WhatsApp">
            <div className="label">WhatsApp</div>
            <label className="cs-field" style={{ marginTop: 10 }}><span>Your number</span><input value={wa.number} placeholder="07700 900123" onChange={(e) => setWa((w) => ({ ...w, number: e.target.value }))} /></label>
            {wa.number.trim() && !ukMobile(wa.number) && <div className="au-bad t-xs">Use a UK mobile.</div>}
            <label className="au-email" style={{ marginTop: 10 }}><input type="checkbox" checked={wa.on} onChange={(e) => setWa((w) => ({ ...w, on: e.target.checked }))} />Show &quot;message Rhys&quot; on clients&apos; plan page</label>
            {waErr && <div className="au-bad t-xs" role="alert">{waErr}</div>}
            <button className="btn btn-line t-xs" style={{ marginTop: 10 }} disabled={busy || !waDirty} onClick={saveWa}>Save</button>
            <p className="t-xs dim" style={{ margin: "8px 0 0" }}>A plain wa.me link that opens WhatsApp. Nothing to connect. Health details and photos stay in the check-in.</p>
          </section>
          <section className="au-box" aria-label="Setting up Stripe">
            <div className="label">Setting up Stripe</div>
            <ul className="au-rules">
              <li>Keys: <code>STRIPE_SECRET_KEY</code> and <code>STRIPE_WEBHOOK_SECRET</code> in the server&apos;s .env. A live key only works with <code>STRIPE_LIVE=1</code> as well.</li>
              <li>Webhook: <code style={{ wordBreak: "break-all" }}>{d.webhookUrl}</code>, sending {EVENTS.join(", ")}.</li>
              <li>Customer portal: card and Direct Debit changes on, invoices on, plan changes off, cancel off. Clients end it in the app, one step, and you&apos;re told straight away.</li>
            </ul>
            <p className="t-xs dim" style={{ margin: "8px 0 0" }}>UK rules due from January 2027 say people who sign up online must be able to end online, easily. Making them go through you could break that.</p>
          </section>
        </aside>
      </div>
      <AnimatePresence>
        {toast && <motion.div className="cs-toast" role="status" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} transition={spring.snap}>{toast}</motion.div>}
      </AnimatePresence>
    </div>
  );
}
