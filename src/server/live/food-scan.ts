import "server-only";
import { amountProblem, cleanBarcode, portion, productFrom, type ScannedProduct } from "@/domain/nutrition/barcode";
import type { FoodEntry } from "@/domain/nutrition/food-left";
import { offEntryName } from "@/domain/nutrition/food-search";
import { addFoodEntry, type ClientWho } from "./client";

/**
 * Barcode lookups on Open Food Facts (free, open data, ODbL). Only the barcode is sent: no name,
 * no account, nothing about the client. A plain app name goes in the User-Agent, as they ask.
 * Answers are kept in memory for a day (not found for an hour) so a packet scanned every day
 * doesn't ask them every time.
 */
export const OFF = () => process.env.OFF_BASE ?? "https://world.openfoodfacts.org";
/** A plain app name, as Open Food Facts ask. Nothing about the client. */
export const OFF_UA = "RDH-Coaching-App/1.0";
const FIELDS = "product_name,product_name_en,generic_name,brands,nutriments,nutrition_data_per,serving_quantity";
const DAY = 24 * 3600_000;

export type Lookup = { ok: true; product: ScannedProduct } | { ok: false; reason: "bad_code" | "not_found" | "no_numbers" | "offline" };

const cache = new Map<string, { at: number; ttl: number; v: Lookup }>();
const remember = (code: string, v: Lookup, ttl: number) => {
  if (cache.size > 2000) cache.delete(cache.keys().next().value!);
  cache.set(code, { at: Date.now(), ttl, v });
  return v;
};

export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

export async function lookupBarcode(raw: string, fetcher: Fetcher = fetch): Promise<Lookup> {
  const code = cleanBarcode(raw);
  if (!code) return { ok: false, reason: "bad_code" };
  const hit = cache.get(code);
  if (hit && Date.now() - hit.at < hit.ttl) return hit.v;
  let res: Response;
  try {
    res = await fetcher(`${OFF()}/api/v2/product/${code}.json?fields=${FIELDS}`, {
      headers: { "User-Agent": OFF_UA, Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(6000),
    });
  } catch {
    return { ok: false, reason: "offline" };
  }
  if (res.status === 404) return remember(code, { ok: false, reason: "not_found" }, 3600_000);
  if (!res.ok) return { ok: false, reason: "offline" };
  const json = await res.json().catch(() => null);
  if (!json || (json as { status?: unknown }).status !== 1) return remember(code, { ok: false, reason: "not_found" }, 3600_000);
  const product = productFrom(json, code);
  return remember(code, product ? { ok: true, product } : { ok: false, reason: "no_numbers" }, product ? DAY : 3600_000);
}

/**
 * Add a scanned packet to today. The server looks it up again (from the cache) and works out the
 * grams itself, so the numbers stored are always Open Food Facts' for that barcode, never the phone's.
 */
export async function addScannedFood(who: ClientWho, v: { id?: string | null; code: string; amount: number | null }, fetcher?: Fetcher): Promise<{ ok: true; entry: FoodEntry } | { ok: false; error: string }> {
  const problem = amountProblem(v.amount);
  if (problem) return { ok: false, error: problem };
  const found = await lookupBarcode(v.code, fetcher);
  if (!found.ok) return { ok: false, error: found.reason === "offline" ? "Couldn't reach the food database. Try again, or type it in." : "That one can't be added from a scan. Type it in from the pack." };
  const p = found.product;
  const m = portion(p.per100, v.amount!);
  if (m.proteinG + m.carbsG + m.fatG === 0) return { ok: false, error: "That's 0g of protein, carbs and fat, so there's nothing to add." };
  return addFoodEntry(who, { id: v.id ?? null, kind: "macros", ...m }, { name: offEntryName(p), amount: v.amount!, unit: p.unit, source: "off", ref: p.code });
}

/** A product that came back from an Open Food Facts search: kept as if it had been looked up, so adding it doesn't ask them again. */
export function rememberProduct(p: ScannedProduct) {
  const hit = cache.get(p.code);
  if (hit && hit.v.ok && Date.now() - hit.at < hit.ttl) return;
  remember(p.code, { ok: true, product: p }, DAY);
}

/** Tests only. */
export const _clearScanCache = () => cache.clear();
