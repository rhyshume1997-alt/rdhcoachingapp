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

/** Lookups already on their way, so two taps on the same packet share one request instead of queueing two. */
const inflight = new Map<string, Promise<Lookup>>();
/** How long to wait on Open Food Facts. A phone's server actions run one after another, so a long wait here holds up every tap behind it. */
const OFF_WAIT_MS = 3500;
/** After Open Food Facts doesn't answer, the same packet isn't tried again for this long, so a slow day doesn't make every tap wait. */
const OFFLINE_RETRY_MS = 20_000;

export function lookupBarcode(raw: string, fetcher: Fetcher = fetch): Promise<Lookup> {
  const code = cleanBarcode(raw);
  if (!code) return Promise.resolve({ ok: false, reason: "bad_code" });
  const hit = cache.get(code);
  if (hit && Date.now() - hit.at < hit.ttl) return Promise.resolve(hit.v);
  const going = inflight.get(code);
  if (going) return going;
  const p = fetchProduct(code, fetcher).finally(() => inflight.delete(code));
  inflight.set(code, p);
  return p;
}

async function fetchProduct(code: string, fetcher: Fetcher): Promise<Lookup> {
  let res: Response;
  try {
    res = await fetcher(`${OFF()}/api/v2/product/${code}.json?fields=${FIELDS}`, {
      headers: { "User-Agent": OFF_UA, Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(OFF_WAIT_MS),
    });
  } catch {
    return remember(code, { ok: false, reason: "offline" }, OFFLINE_RETRY_MS);
  }
  if (res.status === 404) return remember(code, { ok: false, reason: "not_found" }, 3600_000);
  if (!res.ok) return remember(code, { ok: false, reason: "offline" }, OFFLINE_RETRY_MS);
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
