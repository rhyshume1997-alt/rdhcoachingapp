/**
 * Recent foods: what a client has scanned or picked from search lately, as one-tap chips at the top
 * of Add food. Only sourced rows (Open Food Facts or UK CoFID), one chip per food, newest first. A chip
 * carries the source, its barcode or CoFID code and the amount, never numbers: the server looks the
 * food up again and works the grams out itself.
 */

export const RECENT_MAX = 6;
export const RECENT_DAYS = 30;

export interface RecentFood { code: string; name: string; amount: number; unit: "g" | "ml"; source: "off" | "cofid" }

export interface RecentRow { code: string | null; name: string | null; amount: number | string | null; unit: string | null; at: string; source?: string | null }

/** Newest first, one per food (its latest name and amount), at most `max`. Rows missing a part are left out. */
export function recentFoods(rows: RecentRow[], max = RECENT_MAX): RecentFood[] {
  const sorted = [...rows].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  const out: RecentFood[] = [];
  const seen = new Set<string>();
  for (const r of sorted) {
    const amount = r.amount == null ? NaN : Number(r.amount);
    const source = r.source ?? "off";
    if (source !== "off" && source !== "cofid") continue;
    const key = `${source}:${r.code}`;
    if (!r.code || !r.name || !(amount > 0) || (r.unit !== "g" && r.unit !== "ml") || seen.has(key)) continue;
    seen.add(key);
    out.push({ code: r.code, name: r.name, amount, unit: r.unit, source });
    if (out.length >= max) break;
  }
  return out;
}

/** The chip's words: the food and how much, e.g. "Greek yoghurt · 150g". */
export const recentLabel = (f: Pick<RecentFood, "name" | "amount" | "unit">) => `${f.name} · ${f.amount}${f.unit}`;
