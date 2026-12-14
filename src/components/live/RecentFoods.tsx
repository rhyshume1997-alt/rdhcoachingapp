"use client";

import { useRef, useState } from "react";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useToast } from "@/components/feedback/Toast";
import type { FoodEntry } from "@/domain/nutrition/food-left";
import { recentLabel, type RecentFood } from "@/domain/nutrition/recent-foods";
import { addScannedFoodAction } from "@/server/actions/client";

const newId = () => (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : null);

/**
 * What they've scanned lately, one tap each: the same barcode and amount again. Only the barcode and
 * amount go to the server, which looks the packet up and works the numbers out itself, like any scan.
 */
export function RecentChips({ foods, onAdded }: { foods: RecentFood[]; onAdded: (e: FoodEntry) => void }) {
  const { emit } = useFeedback();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  // one id per chip while it's being retried, so a lost reply never adds it twice
  const ids = useRef(new Map<string, string | null>());
  if (foods.length === 0) return null;

  const add = async (f: RecentFood) => {
    if (busy) return;
    emit("confirm"); // in the tap, before anything's awaited
    setBusy(f.code);
    const key = `${f.code}:${f.amount}`;
    if (!ids.current.has(key)) ids.current.set(key, newId());
    const r = await addScannedFoodAction({ id: ids.current.get(key) ?? null, code: f.code, amount: f.amount }).catch(() => null);
    setBusy(null);
    if (r?.ok) { ids.current.delete(key); onAdded(r.entry); }
    else toast({ title: "Couldn't add that", body: r && !r.ok ? r.error : "Try again in a moment.", tone: "problem" });
  };

  return (
    <div className="fl-recent" role="group" aria-label="Scanned lately">
      <span className="fl-recent-h">Scanned lately · one tap adds it again</span>
      <div className="fl-recent-row">
        {foods.map((f) => (
          <button key={f.code} type="button" className="fl-chip" onClick={() => void add(f)} disabled={busy != null} aria-busy={busy === f.code || undefined}
            aria-label={`Add ${recentLabel(f)} again`}>
            <span className="n">{f.name}</span><span className="a num">{f.amount}{f.unit}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
