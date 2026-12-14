"use client";

import { useState } from "react";
import { useSafeTransition } from "@/components/feedback/useSafeTransition";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { saveClientPriceAction, savePortalAction } from "@/server/actions/payments";
import type { ClientPrice } from "@/server/live/payments";
import "./payments.css";

type Filter = "all" | "none" | "other" | "notice";
const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "All" }, { id: "none", label: "No price" }, { id: "other", label: "Pays another way" }, { id: "notice", label: "Notice given" },
];

/**
 * Every client on the books, one row each: their price, their Stripe payment link, or that they pay
 * another way. Chips narrow the list; `noticeIds` are the clients with notice running.
 */
export function PriceRows({ clients, noticeIds = [] }: { clients: ClientPrice[]; noticeIds?: string[] }) {
  const { emit } = useFeedback();
  const [filter, setFilter] = useState<Filter>("all");
  if (!clients.length) return <p className="sub">No clients yet. Add them on Clients.</p>;
  const set = clients.filter((c) => c.pence != null).length;
  const notice = new Set(noticeIds);
  const test: Record<Filter, (c: ClientPrice) => boolean> = {
    all: () => true, none: (c) => c.pence == null, other: (c) => c.other, notice: (c) => notice.has(c.clientId),
  };
  const shown = clients.filter(test[filter]);
  const empty: Record<Filter, string> = { all: "", none: "Everyone has a price.", other: "Nobody pays another way.", notice: "Nobody's given notice." };
  return (
    <>
      <p className="sub">{set} of {clients.length} have a price.</p>
      <div className="pay-chips" role="group" aria-label="Show">
        {FILTERS.map((f) => {
          const n = clients.filter(test[f.id]).length;
          return (
            <button key={f.id} type="button" className="pay-chip" aria-pressed={filter === f.id} onClick={() => { emit("selection"); setFilter(f.id); }}>
              {f.label}<span className="num">{n}</span>
            </button>
          );
        })}
      </div>
      {shown.length === 0 ? <p className="sub">{empty[filter]}</p> : (
        <>
          <div className="pay-head" aria-hidden><span>Client</span><span>A month</span><span>Stripe payment link</span><span>Bank transfer or cash</span><span /></div>
          <div className="pay-rows">{shown.map((c) => <PriceRow key={c.clientId} client={c} />)}</div>
        </>
      )}
    </>
  );
}

const pounds = (pence: number | null) => (pence == null ? "" : (pence / 100).toFixed(pence % 100 ? 2 : 0));
const STATUS: Record<string, string> = { invited: "Invited", onboarding: "Starting", active: "Active", paused: "Paused" };

/** One client's price, link and "pays another way", with its own Save. Also used on the client's page. */
export function PriceRow({ client, single = false }: { client: ClientPrice; single?: boolean }) {
  const start = { price: pounds(client.pence), url: client.url ?? "", other: client.other };
  const [price, setPrice] = useState(start.price);
  const [url, setUrl] = useState(start.url);
  const [other, setOther] = useState(start.other);
  const [saved, setSaved] = useState(start);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, go] = useSafeTransition();
  const id = `pr-${client.clientId}`;
  const same = price.trim() === saved.price && url.trim() === saved.url && other === saved.other;
  const touch = () => setMsg(null);
  return (
    <form
      className={`pay-row${single ? " single" : ""}`}
      aria-label={client.name}
      onSubmit={(e) => {
        e.preventDefault();
        go(async () => {
          const r = await saveClientPriceAction(client.clientId, price, url, other);
          if (r.ok) { setSaved({ price: price.trim(), url: url.trim(), other }); setMsg({ ok: true, text: "Saved." }); }
          else setMsg({ ok: false, text: r.error });
        });
      }}
    >
      {!single && (
        <div className="pay-who">
          <span className="t">{client.name}</span>
          <span className="s">{[client.tier, STATUS[client.status]].filter(Boolean).join(" · ")}</span>
        </div>
      )}
      <label className="pay-f pay-f-price" htmlFor={`${id}-p`}>
        <span className="l">A month</span>
        <span className="pay-pound"><span aria-hidden>£</span><input id={`${id}-p`} inputMode="decimal" enterKeyHint="next" autoComplete="off" placeholder="0" value={price} onChange={(e) => { setPrice(e.target.value); touch(); }} /><span className="pay-per" aria-hidden>a month</span></span>
      </label>
      <label className="pay-f pay-f-link" htmlFor={`${id}-u`}>
        <span className="l">Stripe payment link</span>
        <input id={`${id}-u`} type="url" inputMode="url" enterKeyHint="done" autoComplete="off" spellCheck={false} placeholder={other ? "Not needed" : "https://buy.stripe.com/…"} disabled={other} value={other ? "" : url} onChange={(e) => { setUrl(e.target.value); touch(); }} />
      </label>
      <label className="pay-other" htmlFor={`${id}-o`}>
        <input id={`${id}-o`} type="checkbox" checked={other} onChange={(e) => { setOther(e.target.checked); touch(); }} />
        <span>Pays another way</span>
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
