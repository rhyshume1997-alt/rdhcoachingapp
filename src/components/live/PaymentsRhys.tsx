"use client";

import { useState } from "react";
import { useSafeTransition } from "@/components/feedback/useSafeTransition";
import { savePlanAction, savePortalAction } from "@/server/actions/payments";
import type { PayPlan } from "@/server/live/payments";
import "./payments.css";

/** One row per tier: the monthly price and the Stripe payment link clients pay with. */
export function PlanRows({ plans }: { plans: PayPlan[] }) {
  if (!plans.length) return <p className="sub">No tiers yet. Add them in Questions &amp; habits.</p>;
  return <div className="pay-tiers">{plans.map((p) => <PlanRow key={p.tierId} plan={p} />)}</div>;
}

const pounds = (pence: number | null) => (pence == null ? "" : (pence / 100).toFixed(pence % 100 ? 2 : 0));

function PlanRow({ plan }: { plan: PayPlan }) {
  const [price, setPrice] = useState(pounds(plan.pence));
  const [url, setUrl] = useState(plan.url ?? "");
  const [saved, setSaved] = useState({ price: pounds(plan.pence), url: plan.url ?? "" });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, go] = useSafeTransition();
  const id = `plan-${plan.tierId}`;
  const same = price.trim() === saved.price && url.trim() === saved.url;
  return (
    <form
      className="pay-tier"
      aria-label={plan.name}
      onSubmit={(e) => {
        e.preventDefault();
        go(async () => {
          const r = await savePlanAction(plan.tierId, price, url);
          if (r.ok) { setSaved({ price: price.trim(), url: url.trim() }); setMsg({ ok: true, text: "Saved. Clients on this tier see it now." }); }
          else setMsg({ ok: false, text: r.error });
        });
      }}
    >
      <div><div className="t">{plan.name}</div><div className="s">{plan.clients} {plan.clients === 1 ? "client" : "clients"}</div></div>
      <label className="lv-f" htmlFor={`${id}-p`}>Price a month
        <span className="pay-pound"><span aria-hidden>£</span><input id={`${id}-p`} inputMode="decimal" autoComplete="off" placeholder="0" value={price} onChange={(e) => { setPrice(e.target.value); setMsg(null); }} /></span>
      </label>
      <label className="lv-f pay-link" htmlFor={`${id}-u`}>Stripe payment link
        <input id={`${id}-u`} type="url" inputMode="url" autoComplete="off" spellCheck={false} placeholder="https://buy.stripe.com/…" value={url} onChange={(e) => { setUrl(e.target.value); setMsg(null); }} />
      </label>
      <button className="btn btn-line btn-sm" disabled={busy || same}>{busy ? "Saving" : "Save"}</button>
      <p className={`lv-msg ${msg?.ok ? "ok" : "err"}`} role="status">{msg?.text ?? ""}</p>
    </form>
  );
}

/** Rhys's one Stripe customer portal link, where clients change card or bank details. */
export function PortalForm({ initial }: { initial: string | null }) {
  const [url, setUrl] = useState(initial ?? "");
  const [saved, setSaved] = useState(initial ?? "");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, go] = useSafeTransition();
  return (
    <form
      className="pay-portal"
      onSubmit={(e) => {
        e.preventDefault();
        go(async () => {
          const r = await savePortalAction(url);
          if (r.ok) { setSaved(url.trim()); setMsg({ ok: true, text: url.trim() ? "Saved." : "Cleared." }); }
          else setMsg({ ok: false, text: r.error });
        });
      }}
    >
      <label className="lv-f" htmlFor="portal-url">Customer portal link
        <input id="portal-url" type="url" inputMode="url" autoComplete="off" spellCheck={false} placeholder="https://billing.stripe.com/p/login/…" value={url} onChange={(e) => { setUrl(e.target.value); setMsg(null); }} />
      </label>
      <button className="btn btn-line btn-sm" disabled={busy || url.trim() === saved}>{busy ? "Saving" : "Save"}</button>
      <p className={`lv-msg ${msg?.ok ? "ok" : "err"}`} role="status">{msg?.text ?? ""}</p>
    </form>
  );
}
