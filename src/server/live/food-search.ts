import "server-only";
import { all, asUser, one, type Tx } from "../db";
import { isUuid, uuidFrom } from "../crypto";
import { londonDate } from "../env";
import { amountProblem, portion, type Per100 } from "@/domain/nutrition/barcode";
import { toEntry, type FoodEntry } from "@/domain/nutrition/food-left";
import { isCofidRef, normalise, offEntryName, offSearchResults, offSearchTerm, pastFoods, pickFromProduct, PAST_DAYS, type PastRow, type PickFood } from "@/domain/nutrition/food-search";
import { MAX_ITEMS, MAX_MEALS, isSourced, itemFromEntry, readItems, savedMealProblems, type MealItem, type SavedMeal } from "@/domain/nutrition/saved-meals";
import { ENTRY_COLS, insertFoodEntry, type ClientWho, type SourcedFood } from "./client";
import { addScannedFood, lookupBarcode, OFF, OFF_UA, rememberProduct, type Fetcher, type Lookup } from "./food-scan";

/*
 * Food search, Copy yesterday and saved meals. Every number stored comes from the food's source
 * (UK CoFID in Postgres, or Open Food Facts by barcode) worked out here, or from numbers the client
 * typed themselves. The phone only ever says which food and how much.
 */

type Result<T> = ({ ok: true } & T) | { ok: false; error: string };
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/* ------------------------------ Open Food Facts search ------------------------------ */

/**
 * Searching Open Food Facts by name. Only the words typed are sent, with a plain app name. They ask
 * apps to keep to 10 searches a minute from one address and never to search as you type, so this only
 * runs on a tap, answers are kept for a day, and the whole server keeps under 8 a minute.
 *
 * Their v2 API has no text search, so this uses the long-standing text search (/cgi/search.pl, JSON).
 */
const SEARCH_FIELDS = "code,product_name,product_name_en,generic_name,brands,nutriments,nutrition_data_per,serving_quantity";
const DAY = 24 * 3600_000;
const PER_MINUTE = 8;
export type OffSearch = { ok: true; foods: PickFood[] } | { ok: false; reason: "short" | "busy" | "offline" };

const searches = new Map<string, { at: number; v: OffSearch }>();
let sent: number[] = [];

export async function searchOff(raw: string, fetcher: Fetcher = fetch): Promise<OffSearch> {
  const term = offSearchTerm(raw);
  if (!term) return { ok: false, reason: "short" };
  const key = normalise(term);
  const hit = searches.get(key);
  if (hit && Date.now() - hit.at < DAY) return hit.v;
  const now = Date.now();
  sent = sent.filter((t) => now - t < 60_000);
  if (sent.length >= PER_MINUTE) return { ok: false, reason: "busy" };
  sent.push(now);
  const q = new URLSearchParams({
    search_terms: term, search_simple: "1", action: "process", json: "1", page_size: "40", fields: SEARCH_FIELDS,
    // UK products first: a client in Britain is holding a British packet
    tagtype_0: "countries", tag_contains_0: "contains", tag_0: "united-kingdom",
  });
  let res: Response;
  try {
    res = await fetcher(`${OFF()}/cgi/search.pl?${q}`, { headers: { "User-Agent": OFF_UA, Accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(6000) });
  } catch {
    return { ok: false, reason: "offline" };
  }
  if (!res.ok) return { ok: false, reason: res.status === 429 ? "busy" : "offline" };
  const json = await res.json().catch(() => null);
  if (!json) return { ok: false, reason: "offline" };
  const products = offSearchResults(json);
  // adding one of these straight after shouldn't ask Open Food Facts again
  for (const p of products) rememberProduct(p);
  const v: OffSearch = { ok: true, foods: products.map(pickFromProduct) };
  if (searches.size > 500) searches.delete(searches.keys().next().value!);
  searches.set(key, { at: Date.now(), v });
  return v;
}

/** Tests only. */
export const _clearSearch = () => { searches.clear(); sent = []; };

/* ------------------------------ what the phone searches ------------------------------ */

interface CofidRow { ref: string; name: string; p: number; c: number; f: number }
const cofidPick = (r: CofidRow): PickFood => ({ source: "cofid", ref: r.ref, name: r.name, unit: "g", per100: { proteinG: r.p, carbsG: r.c, fatG: r.f } });

/** Every UK CoFID food, with its per-100g numbers, for searching on the phone. */
export async function cofidFoods(who: ClientWho): Promise<PickFood[]> {
  return asUser(who, async (c) => (await all<CofidRow>(c, `select source_ref ref, name, protein_g::float8 p, carbs_g::float8 c, fat_g::float8 f
    from food where coach_id is null and source = 'CoFID 2021' order by name`)).map(cofidPick));
}

async function cofidByRef(c: Tx, ref: string): Promise<{ name: string; per100: Per100 } | null> {
  if (!isCofidRef(ref)) return null;
  const r = await one<CofidRow>(c, `select source_ref ref, name, protein_g::float8 p, carbs_g::float8 c, fat_g::float8 f
    from food where coach_id is null and source = 'CoFID 2021' and source_ref = $1`, [ref]);
  return r ? { name: r.name, per100: { proteinG: r.p, carbsG: r.c, fatG: r.f } } : null;
}

/** Their own named foods from the last 90 days, one each, newest first. Their rows only (RLS and the id). */
export async function pastNamedFoods(who: ClientWho): Promise<PickFood[]> {
  const today = londonDate();
  return asUser(who, async (c) => pastFoods(await all<PastRow>(c, `
    select source, source_ref ref, food_name "name", amount, amount_unit unit,
      protein_g "proteinG", carbs_g "carbsG", fat_g "fatG", to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') "at"
      from nutrition_entry where client_id = $1 and source is not null and day > $2::date - ${PAST_DAYS}
     order by created_at desc limit 500`, [who.clientId, today])));
}

/* ------------------------------ adding ------------------------------ */

type Ready = { e: ReturnType<typeof toEntry>; sourced?: SourcedFood };

/** An item worked out: a sourced food from its source, typed numbers as they are. A string says why it can't be. */
async function ready(c: Tx, item: MealItem, offs: Map<string, Lookup>): Promise<Ready | string> {
  if (!isSourced(item)) {
    const e = item.kind === "kcal" ? toEntry({ kind: "kcal", kcal: item.kcal }) : toEntry({ kind: "macros", proteinG: item.proteinG, carbsG: item.carbsG, fatG: item.fatG });
    return e.kcal > 0 ? { e } : "Nothing to add.";
  }
  const bad = amountProblem(item.amount);
  if (bad) return bad;
  if (item.source === "cofid") {
    const f = await cofidByRef(c, item.ref);
    if (!f) return "That food isn't in the list any more.";
    const m = portion(f.per100, item.amount);
    if (m.proteinG + m.carbsG + m.fatG === 0) return "That's 0g of protein, carbs and fat, so there's nothing to add.";
    return { e: toEntry({ kind: "macros", ...m }), sourced: { name: f.name, amount: item.amount, unit: "g", source: "cofid", ref: item.ref } };
  }
  const found = offs.get(item.ref);
  if (!found?.ok) return found?.reason === "offline" ? "Couldn't reach the food database. Try again, or type it in." : "That one can't be added any more. Type it in from the pack.";
  const p = found.product;
  const m = portion(p.per100, item.amount);
  if (m.proteinG + m.carbsG + m.fatG === 0) return "That's 0g of protein, carbs and fat, so there's nothing to add.";
  return { e: toEntry({ kind: "macros", ...m }), sourced: { name: offEntryName(p), amount: item.amount, unit: p.unit, source: "off", ref: p.code } };
}

/** Packets looked up before the transaction starts, so nobody's rows wait on the network. */
async function lookUpPackets(items: readonly MealItem[], fetcher?: Fetcher) {
  const codes = [...new Set(items.filter(isSourced).filter((i) => i.source === "off").map((i) => i.ref))];
  return new Map(await Promise.all(codes.map(async (code) => [code, await lookupBarcode(code, fetcher)] as const)));
}

/**
 * Add a food picked from search: which food and how much. The numbers are worked out here from the
 * food's source, never taken from the phone. `id` (made on the phone) makes a retry safe.
 */
export async function addSourcedFood(who: ClientWho, v: { id?: string | null; source: string; ref: string; amount: number | null }, fetcher?: Fetcher): Promise<Result<{ entry: FoodEntry }>> {
  if (v.source === "off") return addScannedFood(who, { id: v.id ?? null, code: v.ref, amount: v.amount }, fetcher);
  if (v.source !== "cofid" || !isCofidRef(v.ref)) return { ok: false, error: "That food isn't in the list." };
  const bad = amountProblem(v.amount);
  if (bad) return { ok: false, error: bad };
  if (v.id != null && !isUuid(v.id)) return { ok: false, error: "That didn't go through. Try again." };
  const today = londonDate();
  return asUser(who, async (c) => {
    const r = await ready(c, { source: "cofid", ref: v.ref, amount: v.amount!, name: "-", unit: "g" }, new Map());
    if (typeof r === "string") return { ok: false as const, error: r };
    const entry = await insertFoodEntry(c, who, today, r.e, v.id ?? null, r.sourced);
    return entry ? { ok: true as const, entry } : { ok: false as const, error: "That didn't go through. Try again." };
  });
}

/**
 * Add a list of things to today in one go (Copy yesterday, a saved meal). Each gets an id made from
 * the phone's batch id, so sending the same batch again gives back what it already added instead of
 * adding it twice. Anything that can't be worked out from its source is left out and counted.
 */
async function addItems(who: ClientWho, batchId: string, items: readonly MealItem[], fetcher?: Fetcher): Promise<Result<{ entries: FoodEntry[]; skipped: number }>> {
  if (!isUuid(batchId)) return { ok: false, error: "That didn't go through. Try again." };
  if (items.length === 0) return { ok: false, error: "There's nothing to add." };
  const offs = await lookUpPackets(items, fetcher);
  const today = londonDate();
  return asUser(who, async (c) => {
    const entries: FoodEntry[] = [];
    let skipped = 0;
    for (const [i, item] of items.entries()) {
      const r = await ready(c, item, offs);
      if (typeof r === "string") { skipped++; continue; }
      const row = await insertFoodEntry(c, who, today, r.e, uuidFrom(`food-batch:${who.clientId}:${batchId}:${i}`), r.sourced);
      if (row) entries.push(row); else skipped++;
    }
    if (entries.length === 0) return { ok: false as const, error: "None of that could be added. Try again in a moment." };
    return { ok: true as const, entries, skipped };
  });
}

/* ------------------------------ Copy yesterday ------------------------------ */

/** How many things they logged yesterday (London), for the Copy yesterday button. */
export async function yesterdayCount(who: ClientWho): Promise<number> {
  const y = addDays(londonDate(), -1);
  return asUser(who, async (c) => (await one<{ n: number }>(c, "select count(*)::int n from nutrition_entry where client_id = $1 and day = $2", [who.clientId, y]))?.n ?? 0);
}

/**
 * Yesterday's entries, added again today. Scanned and searched foods are worked out again from their
 * source; typed numbers are copied as they typed them.
 */
export async function copyYesterday(who: ClientWho, batchId: string, fetcher?: Fetcher): Promise<Result<{ entries: FoodEntry[]; skipped: number }>> {
  const y = addDays(londonDate(), -1);
  const rows = await asUser(who, (c) => all<FoodEntry>(c, `select ${ENTRY_COLS} from nutrition_entry where client_id = $1 and day = $2 order by created_at, id`, [who.clientId, y]));
  const items = rows.map(itemFromEntry).filter((i): i is MealItem => i != null);
  if (items.length === 0) return { ok: false, error: "Nothing was logged yesterday." };
  return addItems(who, batchId, items, fetcher);
}

/** Take several of today's entries off at once (Undo after Copy yesterday or a saved meal). */
export async function removeFoodEntries(who: ClientWho, ids: readonly string[]): Promise<{ ok: boolean; removed: number }> {
  const list = ids.filter(isUuid).slice(0, 100);
  if (list.length === 0) return { ok: false, removed: 0 };
  const today = londonDate();
  return asUser(who, async (c) => {
    const r = await c.query("delete from nutrition_entry where id = any($1::uuid[]) and client_id = $2 and day = $3", [list, who.clientId, today]);
    return { ok: (r.rowCount ?? 0) > 0, removed: r.rowCount ?? 0 };
  });
}

/* ------------------------------ saved meals ------------------------------ */

/** Their saved meals, oldest first. Their own only (RLS and the id). */
export async function mySavedMeals(who: ClientWho): Promise<SavedMeal[]> {
  return asUser(who, async (c) => (await all<{ id: string; name: string; items: unknown }>(c, "select id, name, items from saved_meal where client_id = $1 order by created_at, id", [who.clientId]))
    .map((r) => ({ id: r.id, name: r.name, items: readItems(r.items) }))
    .filter((m) => m.items.length > 0));
}

/**
 * Save some of today's entries (or all of them) as a meal with a name. The items are made here from
 * the stored entries, never sent by the phone.
 */
export async function saveMeal(who: ClientWho, v: { id: string; name: string; entryIds?: string[] | null }): Promise<Result<{ meal: SavedMeal }>> {
  if (!isUuid(v.id)) return { ok: false, error: "That didn't go through. Try again." };
  const name = String(v.name ?? "").replace(/\s+/g, " ").trim();
  const picked = (v.entryIds ?? []).filter(isUuid);
  const today = londonDate();
  return asUser(who, async (c) => {
    const had = await one<{ id: string; name: string; items: unknown }>(c, "select id, name, items from saved_meal where id = $1 and client_id = $2", [v.id, who.clientId]);
    if (had) return { ok: true as const, meal: { id: had.id, name: had.name, items: readItems(had.items) } };
    const rows = await all<FoodEntry>(c, `select ${ENTRY_COLS} from nutrition_entry where client_id = $1 and day = $2 ${picked.length ? "and id = any($3::uuid[])" : ""} order by created_at, id`,
      picked.length ? [who.clientId, today, picked] : [who.clientId, today]);
    const items = rows.map(itemFromEntry).filter((i): i is MealItem => i != null);
    if (items.length > MAX_ITEMS) return { ok: false as const, error: `A meal can have up to ${MAX_ITEMS} things in it. Pick fewer.` };
    const problem = savedMealProblems(name, items);
    if (problem) return { ok: false as const, error: problem };
    const n = (await one<{ n: number }>(c, "select count(*)::int n from saved_meal where client_id = $1", [who.clientId]))?.n ?? 0;
    if (n >= MAX_MEALS) return { ok: false as const, error: `You've got ${MAX_MEALS} saved meals. Remove one to save another.` };
    await c.query("insert into saved_meal (id, client_id, name, items) values ($1, $2, $3, $4)", [v.id, who.clientId, name, JSON.stringify(items)]);
    return { ok: true as const, meal: { id: v.id, name, items } };
  });
}

/** Add every item of a saved meal to today. Sourced foods are worked out again from their source. */
export async function addSavedMeal(who: ClientWho, mealId: string, batchId: string, fetcher?: Fetcher): Promise<Result<{ entries: FoodEntry[]; skipped: number }>> {
  if (!isUuid(mealId)) return { ok: false, error: "That meal's gone." };
  const meal = await asUser(who, (c) => one<{ items: unknown }>(c, "select items from saved_meal where id = $1 and client_id = $2", [mealId, who.clientId]));
  if (!meal) return { ok: false, error: "That meal's gone." };
  return addItems(who, batchId, readItems(meal.items), fetcher);
}

export async function deleteSavedMeal(who: ClientWho, id: string): Promise<{ ok: boolean; error?: string }> {
  if (!isUuid(id)) return { ok: false, error: "That meal's gone." };
  return asUser(who, async (c) => {
    const r = await c.query("delete from saved_meal where id = $1 and client_id = $2", [id, who.clientId]);
    return r.rowCount ? { ok: true } : { ok: false, error: "That meal's gone." };
  });
}
