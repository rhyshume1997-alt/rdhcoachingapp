/**
 * Food search, Copy yesterday and saved meals against a real Postgres: numbers always come from the
 * food's source (CoFID in Postgres, Open Food Facts by barcode), typed numbers copy as typed, and one
 * client can never reach another's saved meals.
 *
 * Needs TEST_DATABASE_URL (a Postgres server where the user can create databases). Skipped without it.
 * TEST_DB_NAME picks the database name, so it can run beside the other DB tests.
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import pg from "pg";

const ADMIN = process.env.TEST_DATABASE_URL;
const DB = process.env.TEST_DB_NAME ?? "rdh_food_test";

type Jar = Map<string, string>;
let jar: Jar = new Map();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (k: string) => (jar.has(k) ? { name: k, value: jar.get(k)! } : undefined),
    set: (k: string, v: string) => void jar.set(k, v),
    delete: (k: string) => void jar.delete(k),
  }),
  headers: async () => new Headers({ "cf-connecting-ip": "203.0.113.9", "user-agent": "vitest" }),
}));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`redirect ${to}`); }, unstable_rethrow: () => {} }));

const phone = (j: Jar = new Map()) => { jar = j; return j; };
const londonDay = (offset = 0) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Date.now() + offset * 86_400_000));

describe.skipIf(!ADMIN)("food search, copy yesterday and saved meals against Postgres", () => {
  let auth: typeof import("../auth");
  let coach: typeof import("../live/coach");
  let client: typeof import("../live/client");
  let fs: typeof import("../live/food-search");
  let scan: typeof import("../live/food-scan");
  let crypto: typeof import("../crypto");
  let seed: typeof import("../seed");
  let db: typeof import("../db");

  type ClientWho = { userId: string; role: "client" | "coach"; clientId: string };
  let rhys: { userId: string; role: "coach" };
  let wa: ClientWho, wb: ClientWho;
  const ids: { a?: string; b?: string } = {};

  beforeAll(async () => {
    const admin = new pg.Client({ connectionString: ADMIN });
    await admin.connect();
    await admin.query(`drop database if exists ${DB} with (force)`);
    await admin.query(`create database ${DB}`);
    await admin.end();
    const url = new URL(ADMIN!);
    url.pathname = `/${DB}`;
    process.env.DATABASE_URL = url.toString();
    process.env.SETUP_TOKEN = "test-setup-token-0123456789";
    process.env.RDH_MODE = "live";
    process.env.APP_URL = "http://localhost:3000";
    process.env.MEDIA_DIR = mkdtempSync(path.join(tmpdir(), "rdh-media-"));
    // @ts-expect-error plain .mjs script
    const { migrate } = await import("../../../scripts/migrate.mjs");
    await migrate(process.env.DATABASE_URL);
    auth = await import("../auth");
    coach = await import("../live/coach");
    client = await import("../live/client");
    fs = await import("../live/food-search");
    scan = await import("../live/food-scan");
    crypto = await import("../crypto");
    seed = await import("../seed");
    db = await import("../db");

    // Rhys, then two clients who've joined
    phone(new Map());
    const r = await auth.setupStart({ token: process.env.SETUP_TOKEN!, name: "Rhys", email: "rhys@example.test", password: "a-long-test-password" });
    if (!r.ok) throw new Error(r.error);
    const done = await auth.setupFinish(process.env.SETUP_TOKEN!, crypto.totpAt(r.secret, crypto.stepOf(Date.now())), seed.seedCoach);
    if (!done.ok) throw new Error("setup failed");
    const s = await auth.getSession();
    rhys = { userId: s!.userId, role: "coach" };
    const { setup } = await coach.loadSetup(rhys);
    const tier = setup.tiers[0]!.id;
    const join = async (name: string, email: string) => {
      const c = await coach.createClient(rhys, { name, email, tierId: tier });
      if (!c.ok) throw new Error("create failed");
      const inv = await auth.makeInvite(rhys, c.id);
      if (!inv.ok) throw new Error("invite failed");
      phone(new Map());
      if (!(await auth.acceptInvite(inv.token)).ok) throw new Error("join failed");
      const me = await auth.getSession();
      return { id: c.id, who: { userId: me!.userId, role: me!.role, clientId: me!.clientId! } as ClientWho };
    };
    const a = await join("Alex", "alex@example.test");
    const b = await join("Bo", "bo@example.test");
    ids.a = a.id; ids.b = b.id; wa = a.who; wb = b.who;
  }, 90_000);

  afterAll(async () => {
    await db?.pool().end();
  });

  const beanz = async (url: string, init: RequestInit) => {
    expect(new Headers(init.headers).get("User-Agent")).toBe("RDH-Coaching-App/1.0");
    if (url.includes("5000157024671")) return new Response(JSON.stringify({ status: 1, product: { product_name: "Beanz", brands: "Heinz", nutrition_data_per: "100g", nutriments: { proteins_100g: 4.8, carbohydrates_100g: 15.5, fat_100g: 0.4 } } }));
    return new Response(JSON.stringify({ status: 0 }));
  };
  const clearToday = async (w: ClientWho) => { for (const e of (await client.foodDay(w)).entries) await client.removeFoodEntry(w, e.id); };

  it("adds a CoFID food from CoFID's numbers, worked out on the server, and keeps its source", async () => {
    const r = await fs.addSourcedFood(wa, { source: "cofid", ref: "11-788", amount: 50 });
    if (!r.ok) throw new Error(r.error);
    // porridge oats per 100g: 10.9 protein, 70.7 carbs, 8.1 fat
    expect(r.entry).toMatchObject({ kind: "macros", proteinG: 5, carbsG: 35, fatG: 4, kcal: 5 * 4 + 35 * 4 + 4 * 9, name: "Porridge oats, dry", amount: 50, unit: "g", code: "11-788", source: "cofid" });
    // a retry with the same id is the same entry
    const id = crypto.uuid();
    const once = await fs.addSourcedFood(wa, { id, source: "cofid", ref: "11-788", amount: 100 });
    const twice = await fs.addSourcedFood(wa, { id, source: "cofid", ref: "11-788", amount: 100 });
    expect(once.ok && twice.ok && once.entry.id === twice.entry.id).toBe(true);
    // unknown foods and silly amounts are refused
    expect((await fs.addSourcedFood(wa, { source: "cofid", ref: "99-999", amount: 100 })).ok).toBe(false);
    expect((await fs.addSourcedFood(wa, { source: "cofid", ref: "11-788", amount: 0 })).ok).toBe(false);
    expect((await fs.addSourcedFood(wa, { source: "guess", ref: "11-788", amount: 100 })).ok).toBe(false);
    // it shows in their past foods, and the recent chips, once
    const past = await fs.pastNamedFoods(wa);
    expect(past.filter((f) => f.ref === "11-788")).toHaveLength(1);
    expect(past[0]).toMatchObject({ source: "cofid", ref: "11-788", lastAmount: 100 });
    expect((await client.recentScans(wa)).find((f) => f.code === "11-788")).toMatchObject({ source: "cofid", amount: 100 });
    expect(await fs.pastNamedFoods(wb)).toEqual([]);
    // the CoFID list for the phone has every food with its numbers
    const list = await fs.cofidFoods(wa);
    expect(list).toHaveLength(60);
    expect(list.find((f) => f.ref === "11-788")?.per100).toEqual({ proteinG: 10.9, carbsG: 70.7, fatG: 8.1 });
    await clearToday(wa);
  });

  it("refuses a CoFID row without its code, with a code that isn't CoFID's, or with a barcode", async () => {
    const ins = (source: string, ref: string | null) => db.asUser(wa, (c) => c.query(
      "insert into nutrition_entry (id, client_id, day, kind, protein_g, carbs_g, fat_g, kcal, food_name, amount, amount_unit, source, source_ref) values (gen_random_uuid(), $1, current_date, 'macros', 10, 0, 0, 40, 'Oats', 50, 'g', $2, $3)",
      [ids.a, source, ref]));
    await expect(ins("cofid", null)).rejects.toThrow();
    await expect(ins("cofid", "99-999")).rejects.toThrow();
    await expect(ins("cofid", "5000157024671")).rejects.toThrow();
    await expect(ins("off", "11-788")).rejects.toThrow();
    await expect(ins("mfp", "11-788")).rejects.toThrow();
    // a scanned row still needs its barcode, as before
    await expect(db.asUser(wa, (c) => c.query("insert into nutrition_entry (id, client_id, day, kind, protein_g, kcal, source) values (gen_random_uuid(), $1, current_date, 'macros', 10, 40, 'off')", [ids.a]))).rejects.toThrow();
    await expect(ins("cofid", "11-788")).resolves.toBeTruthy();
    await clearToday(wa);
  });

  it("copies yesterday in one go: sourced foods worked out again, typed numbers as typed, and a retry adds nothing", async () => {
    scan._clearScanCache();
    const y = londonDay(-1);
    // yesterday, written straight in. The oats row has numbers that aren't CoFID's: the copy mustn't trust them.
    await db.asUser(wa, async (c) => {
      await c.query("insert into nutrition_entry (id, client_id, day, kind, protein_g, carbs_g, fat_g, kcal, food_name, amount, amount_unit, source, source_ref, created_at) values (gen_random_uuid(), $1, $2, 'macros', 99, 0, 0, 396, 'Porridge oats, dry', 50, 'g', 'cofid', '11-788', now() - interval '1 day')", [ids.a, y]);
      await c.query("insert into nutrition_entry (id, client_id, day, kind, protein_g, carbs_g, fat_g, kcal, food_name, amount, amount_unit, source, source_ref, created_at) values (gen_random_uuid(), $1, $2, 'macros', 1, 1, 1, 17, 'Beanz (Heinz)', 200, 'g', 'off', '5000157024671', now() - interval '1 day' + interval '1 minute')", [ids.a, y]);
      await c.query("insert into nutrition_entry (id, client_id, day, kind, protein_g, carbs_g, fat_g, kcal, created_at) values (gen_random_uuid(), $1, $2, 'macros', 30, 50, 10, 410, now() - interval '1 day' + interval '2 minutes')", [ids.a, y]);
      await c.query("insert into nutrition_entry (id, client_id, day, kind, kcal, created_at) values (gen_random_uuid(), $1, $2, 'kcal', 250, now() - interval '1 day' + interval '3 minutes')", [ids.a, y]);
    });
    expect(await fs.yesterdayCount(wa)).toBe(4);
    expect(await fs.yesterdayCount(wb)).toBe(0);

    const batch = crypto.uuid();
    const r = await fs.copyYesterday(wa, batch, beanz);
    if (!r.ok) throw new Error(r.error);
    expect(r.skipped).toBe(0);
    expect(r.entries.map((e) => [e.name ?? null, e.proteinG, e.carbsG, e.fatG, e.kcal])).toEqual([
      ["Porridge oats, dry", 5, 35, 4, 196],
      ["Beanz (Heinz)", 10, 31, 1, 10 * 4 + 31 * 4 + 9],
      [null, 30, 50, 10, 410],
      [null, null, null, null, 250],
    ]);
    // the same tap again (a lost reply) gives back the same entries
    const again = await fs.copyYesterday(wa, batch, beanz);
    expect(again.ok && again.entries.map((e) => e.id)).toEqual(r.entries.map((e) => e.id));
    expect((await client.foodDay(wa)).entries).toHaveLength(4);
    // the other client can't copy Alex's day or take it off
    expect((await fs.copyYesterday(wb, crypto.uuid(), beanz)).ok).toBe(false);
    expect((await fs.removeFoodEntries(wb, r.entries.map((e) => e.id))).removed).toBe(0);
    // undo takes the lot back off
    expect((await fs.removeFoodEntries(wa, r.entries.map((e) => e.id))).removed).toBe(4);
    expect((await client.foodDay(wa)).entries).toHaveLength(0);
  });

  it("saves today's food as a meal the client alone can use, and adds it back worked out from source", async () => {
    scan._clearScanCache();
    const oats = await fs.addSourcedFood(wa, { source: "cofid", ref: "11-788", amount: 60 });
    const milk = await fs.addSourcedFood(wa, { source: "cofid", ref: "12-313", amount: 200 });
    const typed = await client.addFoodEntry(wa, { kind: "macros", proteinG: 25, carbsG: 3, fatG: 2 });
    if (!oats.ok || !milk.ok || !typed.ok) throw new Error("add failed");

    // just the picked ones
    const mealId = crypto.uuid();
    const saved = await fs.saveMeal(wa, { id: mealId, name: "  Breakfast ", entryIds: [oats.entry.id, typed.entry.id] });
    if (!saved.ok) throw new Error(saved.error);
    expect(saved.meal).toEqual({ id: mealId, name: "Breakfast", items: [
      { source: "cofid", ref: "11-788", amount: 60, name: "Porridge oats, dry", unit: "g" },
      { kind: "macros", proteinG: 25, carbsG: 3, fatG: 2 },
    ] });
    // no name, or another client's entries, saves nothing
    expect((await fs.saveMeal(wa, { id: crypto.uuid(), name: " ", entryIds: [] })).ok).toBe(false);
    expect((await fs.saveMeal(wb, { id: crypto.uuid(), name: "Mine now", entryIds: [oats.entry.id] })).ok).toBe(false);
    // all of today when none are picked
    const all = await fs.saveMeal(wa, { id: crypto.uuid(), name: "Whole day" });
    expect(all.ok && all.meal.items).toHaveLength(3);
    expect((await fs.mySavedMeals(wa)).map((m) => m.name)).toEqual(["Breakfast", "Whole day"]);

    // RLS: Bo can't read, add from, write for or delete Alex's meals; Rhys can read them
    expect(await fs.mySavedMeals(wb)).toEqual([]);
    expect(await db.asUser(wb, (c) => db.one<{ n: number }>(c, "select count(*)::int n from saved_meal"))).toMatchObject({ n: 0 });
    expect((await fs.addSavedMeal(wb, mealId, crypto.uuid())).ok).toBe(false);
    await expect(db.asUser(wb, (c) => c.query("insert into saved_meal (id, client_id, name, items) values (gen_random_uuid(), $1, 'x', '[{\"kind\":\"kcal\",\"kcal\":100}]')", [ids.a]))).rejects.toThrow();
    expect((await fs.deleteSavedMeal(wb, mealId)).ok).toBe(false);
    expect(await db.asUser(rhys, (c) => db.one<{ n: number }>(c, "select count(*)::int n from saved_meal where client_id = $1", [ids.a]))).toMatchObject({ n: 2 });
    await expect(db.asUser(rhys, (c) => c.query("insert into saved_meal (id, client_id, name, items) values (gen_random_uuid(), $1, 'x', '[{\"kind\":\"kcal\",\"kcal\":100}]')", [ids.a]))).rejects.toThrow();
    // nobody edits one, and Postgres won't take numbers on a sourced item it can't check, or 21 items
    await expect(db.asUser(wa, (c) => c.query("update saved_meal set name = 'x' where id = $1", [mealId]))).rejects.toThrow();
    await expect(db.asUser(wa, (c) => c.query("insert into saved_meal (id, client_id, name, items) values (gen_random_uuid(), $1, 'x', '[{\"source\":\"cofid\",\"ref\":\"nope\",\"amount\":50,\"name\":\"Oats\",\"unit\":\"g\"}]')", [ids.a]))).rejects.toThrow();
    await expect(db.asUser(wa, (c) => c.query("insert into saved_meal (id, client_id, name, items) values (gen_random_uuid(), $1, 'x', $2)", [ids.a, JSON.stringify(Array(21).fill({ kind: "kcal", kcal: 100 }))]))).rejects.toThrow();

    // one tap adds the lot, with the oats worked out from CoFID again
    await clearToday(wa);
    const batch = crypto.uuid();
    const added = await fs.addSavedMeal(wa, mealId, batch);
    if (!added.ok) throw new Error(added.error);
    expect(added.entries.map((e) => [e.source ?? null, e.proteinG, e.carbsG, e.fatG])).toEqual([["cofid", 7, 42, 5], [null, 25, 3, 2]]);
    expect((await fs.addSavedMeal(wa, mealId, batch)).ok).toBe(true);
    expect((await client.foodDay(wa)).entries).toHaveLength(2);

    // at most 30
    for (let i = (await fs.mySavedMeals(wa)).length; i < 30; i++) expect((await fs.saveMeal(wa, { id: crypto.uuid(), name: `Meal ${i}` })).ok).toBe(true);
    const full = await fs.saveMeal(wa, { id: crypto.uuid(), name: "One too many" });
    expect(full.ok === false && full.error).toMatch(/30 saved meals/);
    await expect(db.asUser(wa, (c) => c.query("insert into saved_meal (id, client_id, name, items) values (gen_random_uuid(), $1, 'x', '[{\"kind\":\"kcal\",\"kcal\":100}]')", [ids.a]))).rejects.toThrow();
    expect((await fs.deleteSavedMeal(wa, mealId)).ok).toBe(true);
    expect((await fs.mySavedMeals(wa)).some((m) => m.id === mealId)).toBe(false);
    await clearToday(wa);
  });

  it("searches Open Food Facts only on request, with the words alone, and keeps what's usable", async () => {
    fs._clearSearch();
    scan._clearScanCache();
    const calls: string[] = [];
    const fake = async (url: string, init: RequestInit) => {
      calls.push(url);
      expect(new Headers(init.headers).get("User-Agent")).toBe("RDH-Coaching-App/1.0");
      expect(init.signal).toBeTruthy();
      return new Response(JSON.stringify({ products: [
        { code: "5000157024671", product_name: "Beanz", brands: "Heinz", nutriments: { proteins_100g: 4.8, carbohydrates_100g: 15.5, fat_100g: 0.4 } },
        { code: "96385074", product_name: "No fat", nutriments: { proteins_100g: 1, carbohydrates_100g: 1 } },
      ] }));
    };
    const r = await fs.searchOff("baked beans", fake);
    expect(r).toEqual({ ok: true, foods: [{ source: "off", ref: "5000157024671", name: "Beanz", brand: "Heinz", unit: "g", per100: { proteinG: 4.8, carbsG: 15.5, fatG: 0.4 }, servingAmount: null }] });
    const u = new URL(calls[0]!);
    expect(u.searchParams.get("search_terms")).toBe("baked beans");
    // the same words again come from the cache
    await fs.searchOff("Baked  Beans", fake);
    expect(calls).toHaveLength(1);
    expect(await fs.searchOff("b", fake)).toEqual({ ok: false, reason: "short" });
    // picking one doesn't ask Open Food Facts again: the search answer is kept
    const add = await fs.addSourcedFood(wa, { source: "off", ref: "5000157024671", amount: 100 }, fake);
    expect(add.ok && add.entry).toMatchObject({ proteinG: 5, carbsG: 16, fatG: 0, source: "off", code: "5000157024671" });
    expect(calls).toHaveLength(1);
    // offline is said plainly, and never more than 8 searches a minute leave the server
    expect(await fs.searchOff("soup", async () => { throw new Error("down"); })).toEqual({ ok: false, reason: "offline" });
    for (let i = 0; i < 10; i++) await fs.searchOff(`word${i}`, fake);
    expect(await fs.searchOff("one more", fake)).toEqual({ ok: false, reason: "busy" });
    await clearToday(wa);
  });

  it("completes the day only with something logged, and reopens it", async () => {
    const fd = await import("../live/food-day");
    await clearToday(wa);
    expect(await fd.foodDayComplete(wa)).toBe(false);
    expect(await fd.setFoodDayComplete(wa, true)).toMatchObject({ ok: false, error: expect.stringMatching(/Add what you've eaten/) });
    const r = await client.addFoodEntry(wa, { kind: "kcal", kcal: 500 });
    if (!r.ok) throw new Error(r.error);
    expect(await fd.setFoodDayComplete(wa, true)).toEqual({ ok: true });
    expect(await fd.setFoodDayComplete(wa, true)).toEqual({ ok: true }); // twice is fine
    expect(await fd.foodDayComplete(wa)).toBe(true);
    expect(await fd.foodDayComplete(wb)).toBe(false); // someone else's is their own
    expect(await fd.setFoodDayComplete(wa, false)).toEqual({ ok: true });
    expect(await fd.foodDayComplete(wa)).toBe(false);
    await clearToday(wa);
  });
});
