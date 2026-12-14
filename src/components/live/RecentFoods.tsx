"use client";

import { useRef, useState } from "react";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useToast } from "@/components/feedback/Toast";
import type { FoodEntry } from "@/domain/nutrition/food-left";
import { recentLabel, type RecentFood } from "@/domain/nutrition/recent-foods";
import { itemLabel, mealSummary, type SavedMeal } from "@/domain/nutrition/saved-meals";
import { addSavedMealAction, addSourcedFoodAction, deleteSavedMealAction } from "@/server/actions/client";

const newId = () => (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : null);

/**
 * What they've had lately, one tap each: the same food and amount again. Only the food (barcode or
 * CoFID code) and amount go to the server, which looks it up and works the numbers out itself.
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
    const key = `${f.source}:${f.code}:${f.amount}`;
    setBusy(key);
    if (!ids.current.has(key)) ids.current.set(key, newId());
    const r = await addSourcedFoodAction({ id: ids.current.get(key) ?? null, source: f.source, ref: f.code, amount: f.amount }).catch(() => null);
    setBusy(null);
    if (r?.ok) { ids.current.delete(key); onAdded(r.entry); }
    else toast({ title: "Couldn't add that", body: r && !r.ok ? r.error : "Try again in a moment.", tone: "problem" });
  };

  return (
    <div className="fl-recent" role="group" aria-label="Had lately">
      <span className="fl-recent-h">Had lately · one tap adds it again</span>
      <div className="fl-recent-row">
        {foods.map((f) => {
          const key = `${f.source}:${f.code}:${f.amount}`;
          return (
            <button key={`${f.source}:${f.code}`} type="button" className="fl-chip" onClick={() => void add(f)} disabled={busy != null} aria-busy={busy === key || undefined}
              aria-label={`Add ${recentLabel(f)} again`}>
              <span className="n">{f.name}</span><span className="a num">{f.amount}{f.unit}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Their saved meals, one tap adds the lot. Foods from CoFID or Open Food Facts are worked out again
 * on the server; numbers they typed are added as they typed them. "Edit" lets them remove one.
 */
export function SavedMealChips({ meals, onAdded, onRemoved }: { meals: SavedMeal[]; onAdded: (entries: FoodEntry[], skipped: number, name: string) => void; onRemoved: (id: string) => void }) {
  const { emit } = useFeedback();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const batches = useRef(new Map<string, string | null>());
  if (meals.length === 0) return null;

  const add = async (m: SavedMeal) => {
    if (busy) return;
    emit("confirm");
    setBusy(m.id);
    if (!batches.current.has(m.id)) batches.current.set(m.id, newId());
    const r = await addSavedMealAction(m.id, batches.current.get(m.id) ?? "").catch(() => null);
    setBusy(null);
    if (r?.ok) { batches.current.delete(m.id); onAdded(r.entries, r.skipped, m.name); }
    else toast({ title: "Couldn't add that meal", body: r && !r.ok ? r.error : "Try again in a moment.", tone: "problem" });
  };

  const remove = async (m: SavedMeal) => {
    if (busy) return;
    emit("confirm");
    setBusy(m.id);
    const r = await deleteSavedMealAction(m.id).catch(() => null);
    setBusy(null);
    if (r?.ok) { onRemoved(m.id); toast({ title: "Meal removed", body: m.name }); if (meals.length <= 1) setEditing(false); }
    else toast({ title: "Couldn't remove that", body: r?.error ?? "Try again in a moment.", tone: "problem" });
  };

  return (
    <div className="fl-recent" role="group" aria-label="Your meals">
      <span className="fl-recent-h fl-meals-h">
        <span>{editing ? "Tap a meal to remove it" : "Your meals · one tap adds the lot"}</span>
        <button type="button" className="fl-edit" onClick={() => { emit("selection"); setEditing((v) => !v); }}>{editing ? "Done" : "Edit"}</button>
      </span>
      <div className="fl-recent-row">
        {meals.map((m) => (
          <button key={m.id} type="button" className="fl-chip" data-remove={editing || undefined} onClick={() => void (editing ? remove(m) : add(m))} disabled={busy != null} aria-busy={busy === m.id || undefined}
            aria-label={editing ? `Remove ${m.name}` : `Add ${m.name}: ${m.items.map(itemLabel).join(", ")}`} title={mealSummary(m)}>
            <span className="n">{editing ? `Remove ${m.name}` : m.name}</span><span className="a num">{m.items.length}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
