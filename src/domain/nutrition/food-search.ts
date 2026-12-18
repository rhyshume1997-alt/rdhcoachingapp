/**
 * Food search: pick a food by name, say how much, add it.
 *
 * Two places a food can come from, and both are sourced:
 *   - UK CoFID 2021 (the government's food tables), by its CoFID code, e.g. "18-290";
 *   - Open Food Facts, by barcode, for packets.
 * The phone searches the client's own past foods and CoFID as they type, with no network. Open Food
 * Facts is only searched when they tap for it (they ask apps not to search as you type).
 *
 * The phone only ever sends which food (source and ref) and how much. The server looks the per-100
 * numbers up again and works the grams out itself, so nothing typed or guessed on a phone is stored.
 */
import { cleanBarcode, productFrom, type Per100, type ScannedProduct } from "./barcode";

export type FoodSource = "cofid" | "off";

/** A food the client can pick. `per100` is known for CoFID; for a past packet it's looked up on pick. */
export interface PickFood {
  lastMacros?: Per100; // Actual grams logged for lastAmount, never scaled or sent back for saving.
  source: FoodSource;
  ref: string;
  name: string;
  brand?: string | null;
  unit: "g" | "ml";
  per100: Per100 | null;
  /** how much they had last time, if they've had it */
  lastAmount?: number | null;
  /** a packet's serving size, if the pack says */
  servingAmount?: number | null;
}

export const PAST_DAYS = 90;
export const PAST_MAX = 40;
export const COFID_MAX = 15;
export const OFF_MAX = 20;

/** CoFID food codes: two digits, a dash, three or four digits ("18-290", "11-1129"). */
export const isCofidRef = (s: unknown): s is string => typeof s === "string" && /^[0-9]{2}-[0-9]{3,4}$/.test(s);

/** A food's key in lists: source and ref. */
export const foodKey = (f: Pick<PickFood, "source" | "ref">) => `${f.source}:${f.ref}`;

/** Lower case, no accents, letters and numbers only, single spaces. */
export function normalise(s: string): string {
  return String(s ?? "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9%]+/g, " ").trim();
}

/**
 * How well a name fits what's typed: null if it doesn't. Every typed word has to start a word in the
 * name ("chick bre" finds "Chicken breast"). Lower is better: the name starting with the first word
 * beats it being further in.
 */
export function matchScore(name: string, query: string): number | null {
  const q = normalise(query).split(" ").filter(Boolean);
  if (q.length === 0) return null;
  const words = normalise(name).split(" ").filter(Boolean);
  let score = 0;
  for (const w of q) {
    const at = words.findIndex((n) => n.startsWith(w));
    if (at < 0) return null;
    score += at;
  }
  return score;
}

export interface PastRow { proteinG?: number | null; carbsG?: number | null; fatG?: number | null; source: string | null; ref: string | null; name: string | null; amount: number | string | null; unit: string | null; at: string }

/** Their own past foods, newest first, one per food (its latest name and amount). Rows missing a part are left out. */
export function pastFoods(rows: readonly PastRow[], max = PAST_MAX): PickFood[] {
  const sorted = [...rows].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  const out: PickFood[] = [];
  const seen = new Set<string>();
  for (const r of sorted) {
    const amount = r.amount == null ? NaN : Number(r.amount);
    if (r.source !== "cofid" && r.source !== "off") continue;
    if (!r.ref || !r.name || !(amount > 0) || (r.unit !== "g" && r.unit !== "ml")) continue;
    const key = `${r.source}:${r.ref}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const lastMacros = r.proteinG != null && r.carbsG != null && r.fatG != null
      ? { proteinG: r.proteinG, carbsG: r.carbsG, fatG: r.fatG } : undefined;
    out.push({ source: r.source, ref: r.ref, name: r.name, unit: r.unit, per100: null, lastAmount: amount,
      ...(lastMacros ? {lastMacros} : {}) });
    if (out.length >= max) break;
  }
  return out;
}

export interface LocalResults { past: PickFood[]; cofid: PickFood[] }

/**
 * What's typed, searched on the phone: their own past foods first (most recent first), then CoFID
 * foods (best fit first). A CoFID food they've had shows once, under theirs, with its numbers.
 */
export function searchLocal(query: string, past: readonly PickFood[], cofid: readonly PickFood[], max = COFID_MAX): LocalResults {
  const byKey = new Map(cofid.map((f) => [foodKey(f), f]));
  const withNumbers = (f: PickFood): PickFood => (f.per100 ? f : { ...f, per100: byKey.get(foodKey(f))?.per100 ?? null });
  if (normalise(query) === "") return { past: past.map(withNumbers), cofid: [] };
  const mine = past.filter((f) => matchScore(f.name, query) != null).map(withNumbers);
  const had = new Set(mine.map(foodKey));
  const found = cofid
    .map((f) => ({ f, s: matchScore(f.name, query) }))
    .filter((x): x is { f: PickFood; s: number } => x.s != null && !had.has(foodKey(x.f)))
    .sort((a, b) => a.s - b.s || a.f.name.localeCompare(b.f.name))
    .slice(0, max)
    .map((x) => x.f);
  return { past: mine, cofid: found };
}

/** The amount chips: last time first (if any), then 50, 100, 150, 200. */
export function amountChips(last?: number | null): number[] {
  const base = [50, 100, 150, 200];
  return last != null && last > 0 && Number.isInteger(last) && !base.includes(last) ? [last, ...base] : base;
}

/** What the amount box starts on: last time, else a packet's serving, else 100. */
export const startAmount = (f: Pick<PickFood, "lastAmount" | "servingAmount">) => f.lastAmount ?? f.servingAmount ?? 100;

/** What goes to Open Food Facts: the words only, tidied, 2 to 60 characters. Null if there's nothing to search. */
export function offSearchTerm(raw: string): string | null {
  const t = String(raw ?? "").replace(/[^\p{L}\p{N}%&' -]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 60);
  return t.length >= 2 ? t : null;
}

/**
 * An Open Food Facts search answer, read into products we can use: each one through the same checks
 * as a scan (productFrom), so only products with protein, carbs and fat per 100 that make sense.
 */
export function offSearchResults(json: unknown, max = OFF_MAX): ScannedProduct[] {
  const list = (json as { products?: unknown } | null)?.products;
  if (!Array.isArray(list)) return [];
  const out: ScannedProduct[] = [];
  const seen = new Set<string>();
  for (const p of list) {
    if (!p || typeof p !== "object") continue;
    const code = cleanBarcode(String((p as { code?: unknown }).code ?? ""));
    if (!code || seen.has(code)) continue;
    const product = productFrom({ status: 1, product: p }, code);
    if (!product) continue;
    seen.add(code);
    out.push(product);
    if (out.length >= max) break;
  }
  return out;
}

/** A packet from Open Food Facts, as something to pick. */
export const pickFromProduct = (p: ScannedProduct): PickFood => ({ source: "off", ref: p.code, name: p.name, brand: p.brand, unit: p.unit, per100: p.per100, servingAmount: p.servingAmount });

/** The name an Open Food Facts entry is stored under: "Beanz (Heinz)". */
export const offEntryName = (p: Pick<ScannedProduct, "name" | "brand">) => (p.brand ? `${p.name} (${p.brand})`.slice(0, 120) : p.name);
