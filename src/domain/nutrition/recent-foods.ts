/**
 * Recent scans: the packets a client has scanned lately, as one-tap chips at the top of Add food.
 * Only what they scanned (Open Food Facts rows), one chip per barcode, newest first. A chip carries
 * the barcode and the amount, never numbers: the server looks the barcode up again and works the
 * grams out itself, like any scan.
 */

export const RECENT_MAX = 6;
export const RECENT_DAYS = 30;

export interface RecentFood { code: string; name: string; amount: number; unit: "g" | "ml" }

export interface RecentRow { code: string | null; name: string | null; amount: number | string | null; unit: string | null; at: string }

/** Newest first, one per barcode (its latest name and amount), at most `max`. Rows missing a part are left out. */
export function recentFoods(rows: RecentRow[], max = RECENT_MAX): RecentFood[] {
  const sorted = [...rows].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  const out: RecentFood[] = [];
  const seen = new Set<string>();
  for (const r of sorted) {
    const amount = r.amount == null ? NaN : Number(r.amount);
    if (!r.code || !r.name || !(amount > 0) || (r.unit !== "g" && r.unit !== "ml") || seen.has(r.code)) continue;
    seen.add(r.code);
    out.push({ code: r.code, name: r.name, amount, unit: r.unit });
    if (out.length >= max) break;
  }
  return out;
}

/** The chip's words: the food and how much, e.g. "Greek yoghurt · 150g". */
export const recentLabel = (f: Pick<RecentFood, "name" | "amount" | "unit">) => `${f.name} · ${f.amount}${f.unit}`;
