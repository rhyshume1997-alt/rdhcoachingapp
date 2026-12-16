"use client";

import { useEffect, useRef, useState } from "react";
import { cleanBarcode, g1, portion, type ScannedProduct } from "@/domain/nutrition/barcode";
import { kcalOf, type FoodEntry } from "@/domain/nutrition/food-left";
import { addScannedFoodAction, lookupBarcodeAction } from "@/server/actions/client";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { SubmitButton, useSubmitState } from "@/components/feedback/Submit";

type Phase = { k: "camera" } | { k: "blocked" } | { k: "looking"; code: string } | { k: "found"; p: ScannedProduct } | { k: "missing"; code: string; why: string };

const newId = () => (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : null);
const fmt = (n: number) => n.toLocaleString("en-GB");

/**
 * Scan a packet's barcode (or type it), look it up on Open Food Facts, say how much you had, add it.
 * The camera only runs while this is on screen and stops the moment a barcode's read. Phones with a
 * built-in barcode reader use it; the rest (iPhones) use zxing, loaded only when someone scans.
 */
export function ScanFood({ onAdded, onTypeInstead }: { onAdded: (e: FoodEntry) => void; onTypeInstead: () => void }) {
  const { emit } = useFeedback();
  const [phase, setPhase] = useState<Phase>({ k: "camera" });
  const [typed, setTyped] = useState("");
  const [typedErr, setTypedErr] = useState<string | null>(null);
  const video = useRef<HTMLVideoElement>(null);

  const look = async (code: string) => {
    setPhase({ k: "looking", code });
    const r = await lookupBarcodeAction(code).catch(() => ({ ok: false as const, reason: "offline" as const }));
    if (r.ok) setPhase({ k: "found", p: r.product });
    else setPhase({ k: "missing", code, why: r.reason === "offline" ? "Couldn't reach the food database. Check your signal and try again." : r.reason === "no_numbers" ? "Open Food Facts has this one, but not its protein, carbs and fat. Type them in from the pack." : r.reason === "bad_code" ? "That barcode doesn't look right." : "Open Food Facts doesn't have this one yet. Type it in from the pack." });
  };

  useEffect(() => {
    if (phase.k !== "camera") return;
    let cancelled = false;
    const stops: (() => void)[] = [];
    const hit = (raw: string) => {
      const code = cleanBarcode(raw);
      if (!code || cancelled) return false;
      cancelled = true;
      stops.forEach((s) => s());
      void look(code);
      return true;
    };
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("no camera");
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
        stops.push(() => stream.getTracks().forEach((t) => t.stop()));
        if (cancelled) { stops.forEach((s) => s()); return; }
        const v = video.current!;
        v.srcObject = stream;
        await v.play().catch(() => {});
        type Native = { new (o: { formats: string[] }): { detect(s: HTMLVideoElement): Promise<{ rawValue: string }[]> }; getSupportedFormats?: () => Promise<string[]> };
        const Native = (window as unknown as { BarcodeDetector?: Native }).BarcodeDetector;
        const formats = Native ? await Native.getSupportedFormats?.().catch(() => []) ?? [] : [];
        if (Native && formats.includes("ean_13")) {
          const det = new Native({ formats: ["ean_13", "ean_8", "upc_a"].filter((f) => formats.includes(f)) });
          let timer: ReturnType<typeof setTimeout> | undefined;
          stops.push(() => clearTimeout(timer));
          const loop = async () => {
            if (cancelled) return;
            try { for (const r of await det.detect(v)) if (hit(r.rawValue)) return; } catch { /* next frame */ }
            timer = setTimeout(loop, 200);
          };
          void loop();
        } else {
          const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([import("@zxing/browser"), import("@zxing/library")]);
          if (cancelled) return;
          const hints = new Map([[DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A]]]);
          const reader = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 300 });
          const controls = await reader.decodeFromVideoElement(v, (res) => { if (res) hit(res.getText()); });
          stops.unshift(() => controls.stop());
          if (cancelled) controls.stop();
        }
      } catch {
        if (!cancelled) setPhase({ k: "blocked" });
      }
    })();
    return () => { cancelled = true; stops.forEach((s) => s()); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase.k]);

  const lookTyped = () => {
    const code = cleanBarcode(typed);
    if (!code) { emit("warning"); setTypedErr("That barcode doesn't look right. It's the 8 or 13 numbers under the lines."); return; }
    setTypedErr(null);
    void look(code);
  };

  return (
    <div className="scan">
      {(phase.k === "camera" || phase.k === "blocked") && (
        <>
          {phase.k === "camera" ? (
            <div className="scan-cam">
              <video ref={video} muted playsInline aria-hidden="true" />
              <div className="scan-guide" aria-hidden="true" />
              <p className="scan-tip">Hold the barcode inside the box.</p>
            </div>
          ) : (
            <p className="scan-note" role="status">The camera&apos;s off for this app. Type the barcode instead, or switch the camera on for this site in your phone&apos;s settings.</p>
          )}
          <form className="scan-typed" onSubmit={(e) => { e.preventDefault(); lookTyped(); }}>
            <label className="st-field"><span>Or type the barcode</span><input name="barcode" inputMode="numeric" pattern="[0-9 ]*" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} /></label>
            <button type="submit" className="btn btn-lg">Look up</button>
          </form>
          {typedErr && <p className="lv-err" role="alert">{typedErr}</p>}
        </>
      )}
      {phase.k === "looking" && <p className="scan-note" role="status">Looking up {phase.code}…</p>}
      {phase.k === "missing" && (
        <div className="scan-miss" role="status">
          <p className="scan-note">{phase.why}</p>
          <div className="scan-acts">
            <button type="button" className="btn btn-accent btn-lg" onClick={() => { emit("selection"); onTypeInstead(); }}>Type it in</button>
            <button type="button" className="btn btn-lg" onClick={() => { emit("selection"); setPhase({ k: "camera" }); }}>Scan another</button>
          </div>
        </div>
      )}
      {phase.k === "found" && <Found p={phase.p} onAdded={onAdded} again={() => setPhase({ k: "camera" })} />}
      <p className="scan-src">Food data from <a href="https://world.openfoodfacts.org" target="_blank" rel="noreferrer">Open Food Facts</a> (ODbL). Only the barcode is sent.</p>
    </div>
  );
}

function Found({ p, onAdded, again }: { p: ScannedProduct; onAdded: (e: FoodEntry) => void; again: () => void }) {
  const { emit } = useFeedback();
  const [amount, setAmount] = useState(String(p.servingAmount ?? 100));
  const [err, setErr] = useState<string | null>(null);
  const sub = useSubmitState();
  const attempt = useRef<{ key: string; id: string | null } | null>(null);
  const n = amount.trim() === "" ? 0 : Number(amount);
  const m = Number.isFinite(n) && n > 0 ? portion(p.per100, n) : { proteinG: 0, carbsG: 0, fatG: 0 };
  const kcal = kcalOf(m.proteinG, m.carbsG, m.fatG);

  const add = async () => {
    if (sub.busy) return;
    const key = `${p.code}:${amount}`;
    if (attempt.current?.key !== key) attempt.current = { key, id: newId() };
    const r = await sub.run(() => addScannedFoodAction({ id: attempt.current!.id, code: p.code, amount: amount.trim() === "" ? null : Number(amount) }).catch(() => ({ ok: false as const, error: "Couldn't add that. Try again." })));
    if (!r) return;
    if (r.ok) { attempt.current = null; setErr(null); onAdded(r.entry); }
    else { emit("warning"); setErr(r.error); }
  };

  return (
    <form className="scan-found" onSubmit={(e) => { e.preventDefault(); void add(); }}>
      <div className="scan-name"><b>{p.name}</b>{p.brand && <span>{p.brand}</span>}</div>
      <p className="scan-per">Per 100{p.unit}: {g1(p.per100.proteinG)} protein · {g1(p.per100.carbsG)} carbs · {g1(p.per100.fatG)} fat</p>
      <label className="st-field"><span>How much you had ({p.unit})</span><input name="amount" inputMode="numeric" pattern="[0-9]*" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
      <p className="fl-sum">That&apos;s <b className="num">{m.proteinG}g</b> protein, <b className="num">{m.carbsG}g</b> carbs, <b className="num">{m.fatG}g</b> fat, <b className="num">{fmt(kcal)}</b> kcal.</p>
      <p className="scan-check">Check it matches the pack. If it doesn&apos;t, type it in instead.</p>
      {err && <p className="lv-err" role="alert">{err}</p>}
      <SubmitButton phase={sub.phase} className="btn btn-accent btn-lg btn-block" busyLabel="Adding…" doneLabel="Added">Add it</SubmitButton>
      <button type="button" className="btn btn-lg btn-block scan-again" onClick={() => { emit("selection"); again(); }}>Scan another</button>
    </form>
  );
}
