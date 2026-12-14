"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { g1, portion, type Per100 } from "@/domain/nutrition/barcode";
import { kcalOf, type FoodEntry } from "@/domain/nutrition/food-left";
import { amountChips, foodKey, offSearchTerm, searchLocal, startAmount, type PickFood } from "@/domain/nutrition/food-search";
import { addSourcedFoodAction, lookupBarcodeAction, searchOffAction } from "@/server/actions/client";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { SubmitButton, useSubmitState } from "@/components/feedback/Submit";

const newId = () => (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : null);
const fmt = (n: number) => n.toLocaleString("en-GB");
const per100Line = (f: Pick<PickFood, "per100" | "unit">) => (f.per100 ? `Per 100${f.unit}: ${g1(f.per100.proteinG)} protein · ${g1(f.per100.carbsG)} carbs · ${g1(f.per100.fatG)} fat` : null);

type Off = { k: "idle" } | { k: "looking"; term: string } | { k: "done"; term: string; foods: PickFood[] } | { k: "failed"; term: string; why: string };

/**
 * Search by name. As they type it looks through their own past foods, then UK CoFID foods, all on
 * the phone. Open Food Facts (packets) is only searched when they tap for it, never as they type.
 * Pick a food, pick or type how much, add it: the server works the numbers out from the source.
 */
export function FoodSearch({ past, cofid, onAdded }: { past: PickFood[]; cofid: PickFood[]; onAdded: (e: FoodEntry) => void }) {
  const { emit } = useFeedback();
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<PickFood | null>(null);
  const [off, setOff] = useState<Off>({ k: "idle" });
  const found = useMemo(() => searchLocal(q, past, cofid), [q, past, cofid]);
  const term = offSearchTerm(q);
  const offShown = off.k !== "idle" && off.term === term;

  const lookOff = async () => {
    if (!term) return;
    setOff({ k: "looking", term });
    const r = await searchOffAction(term).catch(() => ({ ok: false as const, reason: "offline" as const }));
    if (r.ok) setOff({ k: "done", term, foods: r.foods });
    else setOff({ k: "failed", term, why: r.reason === "busy" ? "Lots of searches right now. Try again in a minute, or scan the barcode." : r.reason === "short" ? "Type a bit more first." : "Couldn't reach Open Food Facts. Check your signal and try again." });
  };

  if (picked) return <HowMuch food={picked} onAdded={(e) => { setPicked(null); setQ(""); setOff({ k: "idle" }); onAdded(e); }} back={() => setPicked(null)} />;

  const pick = (f: PickFood) => { emit("selection"); setPicked(f); };
  const showCofid = found.cofid.length > 0;
  const yours = q.trim() === "" ? found.past.slice(0, 8) : found.past;

  return (
    <div className="fs">
      <form role="search" onSubmit={(e) => { e.preventDefault(); if (term && found.past.length + found.cofid.length === 0) { emit("selection"); void lookOff(); } }}>
        <label className="st-field"><span>Search foods</span>
          <input name="food-search" type="search" enterKeyHint="search" autoComplete="off" placeholder="Oats, chicken, Greek yoghurt" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
      </form>

      {yours.length > 0 && (
        <FoodList label={q.trim() === "" ? "You've had lately" : "Yours"} foods={yours} pick={pick} />
      )}
      {showCofid && <FoodList label="Everyday foods" foods={found.cofid} pick={pick} />}
      {q.trim() !== "" && yours.length === 0 && !showCofid && !offShown && <p className="fs-none">Nothing here for that. Try Open Food Facts for packets.</p>}

      {term && (
        offShown && off.k === "done" ? (
          off.foods.length ? <FoodList label="Open Food Facts" foods={off.foods} pick={pick} /> : <p className="fs-none">Open Food Facts has nothing with protein, carbs and fat for that. Scan the barcode, or type it in from the pack.</p>
        ) : offShown && off.k === "looking" ? <p className="fs-none" role="status">Searching Open Food Facts…</p>
          : (
            <>
              {offShown && off.k === "failed" && <p className="lv-err" role="alert">{off.why}</p>}
              <button type="button" className="btn btn-lg btn-block fs-off" onClick={() => { emit("selection"); void lookOff(); }}>Search Open Food Facts for &ldquo;{term}&rdquo;</button>
            </>
          )
      )}

      <p className="scan-src">
        {showCofid || yours.some((f) => f.source === "cofid") ? <>Everyday foods from UK CoFID 2021 (Open Government Licence). </> : null}
        {offShown || yours.some((f) => f.source === "off") ? <>Food data from <a href="https://world.openfoodfacts.org" target="_blank" rel="noreferrer">Open Food Facts</a> (ODbL). Only what you type is sent.</> : null}
      </p>
    </div>
  );
}

function FoodList({ label, foods, pick }: { label: string; foods: PickFood[]; pick: (f: PickFood) => void }) {
  return (
    <div className="fs-sec">
      <div className="fs-h">{label}</div>
      <ul className="fs-list" aria-label={label}>
        {foods.map((f) => (
          <li key={foodKey(f)}>
            <button type="button" className="fs-row" onClick={() => pick(f)}>
              <span className="n">{f.name}</span>
              <span className="s">{f.lastAmount ? `Last time ${f.lastAmount}${f.unit}` : f.brand ? f.brand : f.per100 ? `${g1(f.per100.proteinG)} P · ${g1(f.per100.carbsG)} C · ${g1(f.per100.fatG)} F per 100${f.unit}` : ""}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** How much they had: chips for the usual amounts (and last time), or type it. Then add. */
function HowMuch({ food, onAdded, back }: { food: PickFood; onAdded: (e: FoodEntry) => void; back: () => void }) {
  const { emit } = useFeedback();
  const [amount, setAmount] = useState(String(startAmount(food)));
  const [per100, setPer100] = useState<Per100 | null>(food.per100);
  const [err, setErr] = useState<string | null>(null);
  const sub = useSubmitState();
  const attempt = useRef<{ key: string; id: string | null } | null>(null);
  // a packet they've had before: its numbers come from Open Food Facts (usually already kept on the server)
  useEffect(() => {
    if (food.per100 || food.source !== "off") return;
    let live = true;
    void lookupBarcodeAction(food.ref).then((r) => { if (live && r.ok) setPer100(r.product.per100); }).catch(() => {});
    return () => { live = false; };
  }, [food]);
  const n = amount.trim() === "" ? 0 : Number(amount);
  const m = per100 && Number.isFinite(n) && n > 0 ? portion(per100, n) : null;
  const chips = amountChips(food.lastAmount);

  const add = async () => {
    if (sub.busy) return;
    const key = `${foodKey(food)}:${amount}`;
    if (attempt.current?.key !== key) attempt.current = { key, id: newId() };
    const r = await sub.run(() => addSourcedFoodAction({ id: attempt.current!.id, source: food.source, ref: food.ref, amount: amount.trim() === "" ? null : Number(amount) }).catch(() => ({ ok: false as const, error: "Couldn't add that. Try again." })));
    if (!r) return;
    if (r.ok) { attempt.current = null; setErr(null); onAdded(r.entry); }
    else { emit("warning"); setErr(r.error); }
  };

  return (
    <form className="scan-found" onSubmit={(e) => { e.preventDefault(); void add(); }}>
      <button type="button" className="fs-back" onClick={() => { emit("selection"); back(); }}>Back to search</button>
      <div className="scan-name"><b>{food.name}</b>{food.brand && <span>{food.brand}</span>}</div>
      {per100Line({ per100, unit: food.unit }) && <p className="scan-per">{per100Line({ per100, unit: food.unit })}</p>}
      <div className="fs-chips" role="group" aria-label="How much">
        {chips.map((c) => (
          <button key={c} type="button" className="fl-chip" aria-pressed={amount === String(c)} onClick={() => { emit("selection"); setAmount(String(c)); setErr(null); }}>
            <span className="a num">{c}{food.unit}</span>{c === food.lastAmount && <span className="n">last time</span>}
          </button>
        ))}
      </div>
      <label className="st-field"><span>How much you had ({food.unit})</span><input name="amount" inputMode="numeric" pattern="[0-9]*" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
      {m && <p className="fl-sum">That&apos;s <b className="num">{m.proteinG}g</b> protein, <b className="num">{m.carbsG}g</b> carbs, <b className="num">{m.fatG}g</b> fat, <b className="num">{fmt(kcalOf(m.proteinG, m.carbsG, m.fatG))}</b> kcal.</p>}
      {err && <p className="lv-err" role="alert">{err}</p>}
      <SubmitButton phase={sub.phase} className="btn btn-accent btn-lg btn-block" busyLabel="Adding…" doneLabel="Added">Add it</SubmitButton>
      <p className="scan-src">{food.source === "cofid" ? <>From UK CoFID 2021 (Open Government Licence), code {food.ref}.</> : <>Food data from <a href="https://world.openfoodfacts.org" target="_blank" rel="noreferrer">Open Food Facts</a> (ODbL).</>}</p>
    </form>
  );
}
