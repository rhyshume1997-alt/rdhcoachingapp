import Link from "next/link";
import { gbp } from "@/domain/business/billing";
import { fmtDate } from "@/lib/dates";
import type { Who } from "@/server/db";
import { londonDate } from "@/server/env";
import { clientPayments } from "@/server/live/payments";
import { noticeLines } from "./notice-lines";
import { PriceRow } from "./PaymentsRhys";
import "./payments.css";

const STATUS: Record<string, string> = { active: "Paying", past_due: "Last payment failed", ending: "Paying until their notice ends", paused: "Paused in Stripe", ended: "Subscription ended" };

/** The "Payments" section on a client's page: their price and link to set, what Stripe says, and any notice. */
export async function PaymentsSection({ coach, clientId }: { coach: Who; clientId: string }) {
  const d = await clientPayments(coach, clientId);
  if (!d) return null;
  const today = londonDate();
  return (
    <section className="lv-sec" id="payments" aria-label="Payments">
      <h2 className="d-s">Payments</h2>
      <PriceRow client={d.price} single />
      <p className="lv-msg" style={{ margin: 0 }}>
        {d.price.other
          ? `${d.price.pence != null ? `${gbp(d.price.pence)} a month, paid` : "Pays"} another way, not through Stripe.`
          : d.subscription
          ? `${STATUS[d.subscription.status] ?? d.subscription.status}. Paid up to ${fmtDate(d.subscription.periodEnd, "year")}.`
          : d.linked ? "Stripe knows them, with no subscription yet." : "Not linked to Stripe."}
        {" "}<Link className="lv-link" href="/rhys/payments">Everyone&apos;s prices</Link>
      </p>
      {d.notices.map((n) => {
        const l = noticeLines(n, today);
        return (
          <div key={n.id} className="lv-row" style={{ gridTemplateColumns: "1fr" }}>
            <div>
              <div className="t">{n.withdrawnAt ? "Notice withdrawn" : n.endsOn < today ? "Coaching ended" : "Given notice"}</div>
              <div className="s">{l.main}{n.reason ? ` They said: ${n.reason}.` : ""}</div>
              {l.stripe && <div className={`pay-state${l.warn ? " warn" : ""}`}>{l.stripe}</div>}
            </div>
          </div>
        );
      })}
    </section>
  );
}
