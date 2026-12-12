"use client";

import { useState, useTransition } from "react";
import { setTierPriceAction } from "@/server/actions/insights";

/** One row per tier: Rhys types what a month costs on it. The same price clients on that tier see on Payments. */
export function TierPrices({ tiers }: { tiers: { id: string; name: string; pence: number | null; active: number }[] }) {
  if (!tiers.length) return <p className="dim">No tiers yet. Add them in Questions &amp; habits.</p>;
  return <div className="ins-prices">{tiers.map((t) => <PriceRow key={t.id} tier={t} />)}</div>;
}

function PriceRow({ tier }: { tier: { id: string; name: string; pence: number | null; active: number } }) {
  const start = tier.pence == null ? "" : (tier.pence / 100).toFixed(tier.pence % 100 ? 2 : 0);
  const [value, setValue] = useState(start);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, go] = useTransition();
  const id = `price-${tier.id}`;
  return (
    <form
      className="ins-price"
      onSubmit={(e) => {
        e.preventDefault();
        go(async () => {
          const r = await setTierPriceAction(tier.id, value);
          setMsg(r.ok ? { ok: true, text: value.trim() ? "Saved." : "Cleared." } : { ok: false, text: r.error ?? "That didn't save. Try again." });
        });
      }}
    >
      <label htmlFor={id}><span className="t">{tier.name}</span><span className="s">{tier.active} active</span></label>
      <span className="ins-pound">
        <span aria-hidden>£</span>
        <input id={id} inputMode="decimal" autoComplete="off" placeholder="0" value={value} onChange={(e) => { setValue(e.target.value); setMsg(null); }} aria-describedby={`${id}-m`} />
        <span className="dim">a month</span>
      </span>
      <button className="btn btn-line btn-sm" disabled={busy || value === start}>{busy ? "Saving" : "Save"}</button>
      <span id={`${id}-m`} className={`lv-msg ${msg?.ok ? "ok" : "err"}`} role="status">{msg?.text ?? ""}</span>
    </form>
  );
}
