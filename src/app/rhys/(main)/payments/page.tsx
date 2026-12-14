import Link from "next/link";
import { PageHead, SETUP } from "@/components/live/PageHead";
import { BACK_TO_SETUP } from "@/components/live/setup-pages";
import { PriceRows, PortalForm } from "@/components/live/PaymentsRhys";
import { noticeLines } from "@/components/live/notice-lines";
import { requireCoach } from "@/server/auth";
import { paymentsBoard } from "@/server/live/payments";

export const metadata = { title: "Payments" };

/**
 * Rhys's payments: who's given notice, each client's own monthly price and Stripe payment link (or
 * that they pay another way), and the one customer portal link. Money and card details stay in Stripe.
 */
export default async function Page() {
  const s = await requireCoach();
  const b = await paymentsBoard(s);
  const open = b.notices.filter((n) => !n.withdrawnAt && n.endsOn >= b.today);
  const past = b.notices.filter((n) => !open.includes(n));
  return (
    <>
      <PageHead back={BACK_TO_SETUP} eyebrow={SETUP} title="Payments"
        sub="What each client pays and the Stripe link they pay with. Each client only sees their own." />

      <section className="lv-sec" aria-label="Given notice">
        <h2 className="d-s">Given notice</h2>
        <p className="sub" style={{ marginTop: -6 }}>Notice is a month. It ends at the end of the first paid month that&apos;s at least a month from the day they gave it. With no billing date in the app, it&apos;s a calendar month.</p>
        {open.length === 0 && <p className="sub">Nobody&apos;s given notice.</p>}
        {open.map((n) => {
          const l = noticeLines(n, b.today);
          return (
            <Link key={n.id} href={`/rhys/clients/${n.clientId}`} prefetch={false} className="lv-row">
              <div>
                <div className="t">{n.name}</div>
                <div className="s">{l.main}{n.reason ? ` They said: ${n.reason}.` : ""}</div>
                {l.stripe && <div className={`pay-state${l.warn ? " warn" : ""}`}>{l.stripe}</div>}
              </div>
              <span />
            </Link>
          );
        })}
        {past.length > 0 && (
          <details className="pay-past">
            <summary>Ended or withdrawn in the last 60 days ({past.length})</summary>
            {past.map((n) => (
              <Link key={n.id} href={`/rhys/clients/${n.clientId}`} prefetch={false} className="lv-row">
                <div><div className="t">{n.name}</div><div className="s">{noticeLines(n, b.today).main}</div></div>
                <span />
              </Link>
            ))}
          </details>
        )}
      </section>

      <section className="lv-sec" aria-label="Prices and links">
        <h2 className="d-s">Prices and links</h2>
        <p className="sub" style={{ marginTop: -6 }}>Make a payment link in Stripe for each client, then paste it here with their price. The app adds their id to it, so you can see who paid. Tick &ldquo;Pays another way&rdquo; for bank transfer or cash: they see their price, with no Pay button. Anyone with no price sees only how to give notice.</p>
        <PriceRows clients={b.clients} noticeIds={open.map((n) => n.clientId)} />
      </section>

      <section className="lv-sec" aria-label="Customer portal">
        <h2 className="d-s">Customer portal</h2>
        <p className="sub" style={{ marginTop: -6 }}>Where clients change their card or bank details and get receipts. In Stripe, turn off cancelling in the portal, so notice always comes through the app and you hear about it.</p>
        <PortalForm initial={b.portalUrl} />
      </section>

      <section className="lv-sec" aria-label="Stripe">
        <h2 className="d-s">Stripe</h2>
        <p className="sub">
          {b.stripe.webhook
            ? "Stripe sends the app each payment and subscription, matched to clients by email."
            : "Stripe isn't connected yet, so the app doesn't know anyone's billing date. Payments still work through the links."}
          {" "}
          {b.stripe.api
            ? "When someone gives notice, the app tells Stripe to stop on their end date."
            : "When someone gives notice, stop their payment in Stripe yourself."}
        </p>
      </section>
    </>
  );
}
