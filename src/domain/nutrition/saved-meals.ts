/**
 * Saved meals and "Copy yesterday": a list of things to add again in one tap.
 *
 * An item is either a sourced food (CoFID code or Open Food Facts barcode, plus how much), or numbers
 * the client typed themselves. Sourced items never carry numbers: the server works them out again
 * from the source every time they're added. Typed items carry the client's own numbers, which are
 * theirs to copy (nothing is estimated).
 */
import { amountProblem, cleanBarcode } from "./barcode";
import { entryProblems, type FoodEntry } from "./food-left";
import { isCofidRef, type FoodSource } from "./food-search";

export const MAX_MEALS = 30;
export const MAX_ITEMS = 20;
export const MAX_NAME = 40;

export type MealItem =
  | { source: FoodSource; ref: string; amount: number; name: string; unit: "g" | "ml" }
  | { kind: "macros"; proteinG: number; carbsG: number; fatG: number }
  | { kind: "kcal"; kcal: number };

export interface SavedMeal { id: string; name: string; items: MealItem[] }

export const isSourced = (i: MealItem): i is Extract<MealItem, { source: FoodSource }> => "source" in i;

/** One logged entry as something to add again. Null for anything that can't be (nothing in it). */
export function itemFromEntry(e: Pick<FoodEntry, "kind" | "proteinG" | "carbsG" | "fatG" | "kcal" | "name" | "amount" | "unit" | "code" | "source">): MealItem | null {
  if ((e.source === "off" || e.source === "cofid") && e.code && e.name && e.amount && (e.unit === "g" || e.unit === "ml"))
    return { source: e.source, ref: e.code, amount: e.amount, name: e.name, unit: e.unit };
  if (e.kind === "kcal") return e.kcal > 0 ? { kind: "kcal", kcal: e.kcal } : null;
  const m = { kind: "macros" as const, proteinG: e.proteinG ?? 0, carbsG: e.carbsG ?? 0, fatG: e.fatG ?? 0 };
  return m.proteinG + m.carbsG + m.fatG > 0 ? m : null;
}

/** Is this a usable item? Checks shape and ranges; null when it's fine. Used on anything read back from storage too. */
export function itemProblem(i: unknown): string | null {
  if (!i || typeof i !== "object") return "That meal has something odd in it.";
  const o = i as Record<string, unknown>;
  if ("source" in o) {
    if (o.source === "cofid" ? !isCofidRef(o.ref) : o.source === "off" ? cleanBarcode(String(o.ref ?? "")) !== o.ref : true) return "That meal has a food that can't be found.";
    if (typeof o.name !== "string" || o.name.trim() === "" || o.name.length > 120) return "That meal has a food with no name.";
    if (o.unit !== "g" && o.unit !== "ml") return "That meal has something odd in it.";
    return amountProblem(typeof o.amount === "number" ? o.amount : null);
  }
  if (o.kind === "macros") return entryProblems({ kind: "macros", proteinG: o.proteinG as number, carbsG: o.carbsG as number, fatG: o.fatG as number });
  if (o.kind === "kcal") return entryProblems({ kind: "kcal", kcal: o.kcal as number });
  return "That meal has something odd in it.";
}

/** A name and its items, checked. Null when it can be saved. */
export function savedMealProblems(name: string, items: readonly unknown[]): string | null {
  const n = String(name ?? "").trim();
  if (n === "") return "Give it a name.";
  if (n.length > MAX_NAME) return `Keep the name to ${MAX_NAME} characters.`;
  if (items.length === 0) return "Pick at least one thing to save.";
  if (items.length > MAX_ITEMS) return `A meal can have up to ${MAX_ITEMS} things in it.`;
  for (const i of items) { const p = itemProblem(i); if (p) return p; }
  return null;
}

/** Items read back from the database: anything that doesn't pass is dropped, never guessed at. */
export function readItems(json: unknown): MealItem[] {
  if (!Array.isArray(json)) return [];
  return json.filter((i) => itemProblem(i) == null).slice(0, MAX_ITEMS).map((i) => {
    const o = i as MealItem;
    return isSourced(o) ? { source: o.source, ref: o.ref, amount: o.amount, name: o.name, unit: o.unit }
      : o.kind === "kcal" ? { kind: "kcal", kcal: o.kcal } : { kind: "macros", proteinG: o.proteinG, carbsG: o.carbsG, fatG: o.fatG };
  });
}

/** A short line for an item: "Porridge oats, dry 50g" or "30g P · 50g C · 10g F" or "250 kcal". */
export function itemLabel(i: MealItem): string {
  if (isSourced(i)) return `${i.name} ${i.amount}${i.unit}`;
  if (i.kind === "kcal") return `${i.kcal.toLocaleString("en-GB")} kcal`;
  return [i.proteinG ? `${i.proteinG}g P` : null, i.carbsG ? `${i.carbsG}g C` : null, i.fatG ? `${i.fatG}g F` : null].filter(Boolean).join(" · ");
}

/** "Porridge oats, dry and 2 more" for a chip's label. */
export function mealSummary(m: Pick<SavedMeal, "items">): string {
  const first = m.items[0];
  if (!first) return "";
  const head = isSourced(first) ? first.name : itemLabel(first);
  return m.items.length > 1 ? `${head} and ${m.items.length - 1} more` : head;
}
