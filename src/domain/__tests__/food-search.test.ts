import { describe, expect, it } from "vitest";
import { amountChips, isCofidRef, matchScore, normalise, offEntryName, offSearchResults, offSearchTerm, pastFoods, searchLocal, startAmount, type PickFood } from "../nutrition/food-search";
import { itemFromEntry, itemLabel, itemProblem, mealSummary, readItems, savedMealProblems, MAX_ITEMS } from "../nutrition/saved-meals";
import { recentFoods } from "../nutrition/recent-foods";
import type { FoodEntry } from "../nutrition/food-left";

const cofid = (ref: string, name: string, p = 10, c = 10, f = 1): PickFood => ({ source: "cofid", ref, name, unit: "g", per100: { proteinG: p, carbsG: c, fatG: f } });
const CoFID = [cofid("18-290", "Chicken, light meat, raw", 24, 0, 1.1), cofid("11-788", "Porridge oats, dry", 10.9, 70.7, 8.1), cofid("12-555", "Greek style yoghurt, plain", 5.7, 4.8, 10.2), cofid("13-490", "Broccoli, boiled")];

describe("search by name", () => {
  it("matches every typed word to the start of a word, ignoring case, accents and commas", () => {
    expect(matchScore("Chicken, light meat, raw", "chick")).toBe(0);
    expect(matchScore("Chicken, light meat, raw", "LIGHT chick")).toBe(1);
    expect(matchScore("Chicken, light meat, raw", "icken")).toBeNull();
    expect(matchScore("Crème fraîche", "creme")).toBe(0);
    expect(matchScore("Anything", "   ")).toBeNull();
    expect(normalise("  Greek-style  Yoghurt ")).toBe("greek style yoghurt");
  });

  it("puts their own past foods first, then CoFID by best fit, and shows a CoFID food once", () => {
    const past: PickFood[] = [{ source: "cofid", ref: "11-788", name: "Porridge oats, dry", unit: "g", per100: null, lastAmount: 60 }, { source: "off", ref: "5000157024671", name: "Beanz (Heinz)", unit: "g", per100: null, lastAmount: 200 }];
    const r = searchLocal("oat", past, CoFID);
    expect(r.past.map((f) => f.ref)).toEqual(["11-788"]);
    // their CoFID food picks its numbers up from the list
    expect(r.past[0]!.per100).toEqual({ proteinG: 10.9, carbsG: 70.7, fatG: 8.1 });
    expect(r.cofid).toEqual([]);
    expect(searchLocal("chicken", past, CoFID).cofid.map((f) => f.ref)).toEqual(["18-290"]);
    // nothing typed: just theirs, newest first
    expect(searchLocal("", past, CoFID)).toEqual({ past: [{ ...past[0], per100: CoFID[1]!.per100 }, past[1]], cofid: [] });
  });

  it("ranks a name that starts with the word above one that has it later", () => {
    const list = [cofid("1-1", "Rice, brown"), cofid("1-2", "Brown rice cakes")];
    expect(searchLocal("rice", [], list).cofid.map((f) => f.name)).toEqual(["Rice, brown", "Brown rice cakes"]);
  });

  it("keeps one of each past food, the newest, and leaves out rows missing a part", () => {
    const rows = [
      { source: "cofid", ref: "11-788", name: "Porridge oats, dry", amount: 50, unit: "g", at: "2026-12-01T08:00:00Z" },
      { source: "cofid", ref: "11-788", name: "Porridge oats, dry", amount: "60", unit: "g", at: "2026-12-03T08:00:00Z" },
      { source: "off", ref: "5000157024671", name: "Beanz", amount: 200, unit: "g", at: "2026-12-02T08:00:00Z" },
      { source: "off", ref: null, name: "No code", amount: 1, unit: "g", at: "2026-12-04T08:00:00Z" },
      { source: null, ref: "x", name: "Typed", amount: 1, unit: "g", at: "2026-12-04T08:00:00Z" },
    ];
    const out = pastFoods(rows);
    expect(out.map((f) => [f.ref, f.lastAmount])).toEqual([["11-788", 60], ["5000157024671", 200]]);
  });

  it("offers last time's amount first, then the usual ones", () => {
    expect(amountChips(null)).toEqual([50, 100, 150, 200]);
    expect(amountChips(60)).toEqual([60, 50, 100, 150, 200]);
    expect(amountChips(100)).toEqual([50, 100, 150, 200]);
    expect(startAmount({ lastAmount: 60, servingAmount: 30 })).toBe(60);
    expect(startAmount({ servingAmount: 30 })).toBe(30);
    expect(startAmount({})).toBe(100);
  });

  it("only sends words to Open Food Facts, and only enough of them", () => {
    expect(offSearchTerm("  greek   yoghurt <script> ")).toBe("greek yoghurt script");
    expect(offSearchTerm("a")).toBeNull();
    expect(offSearchTerm("x".repeat(200))).toHaveLength(60);
  });

  it("keeps only Open Food Facts products with all three macros per 100 that add up", () => {
    const json = { products: [
      { code: "5000157024671", product_name: "Beanz", brands: "Heinz, Kraft", nutriments: { proteins_100g: 4.8, carbohydrates_100g: 15.5, fat_100g: 0.4 }, serving_quantity: 200 },
      { code: "5000157024671", product_name: "Beanz again", nutriments: { proteins_100g: 4.8, carbohydrates_100g: 15.5, fat_100g: 0.4 } },
      { code: "96385074", product_name: "No fat number", nutriments: { proteins_100g: 1, carbohydrates_100g: 1 } },
      { code: "4006381333931", product_name: "Too much", nutriments: { proteins_100g: 60, carbohydrates_100g: 60, fat_100g: 1 } },
      { code: "5000157024672", product_name: "Bad check digit", nutriments: { proteins_100g: 1, carbohydrates_100g: 1, fat_100g: 1 } },
      { code: "73513537", product_name: "Juice", nutrition_data_per: "100ml", nutriments: { proteins_100g: "0,5", carbohydrates_100g: 10, fat_100g: 0 } },
    ] };
    const out = offSearchResults(json);
    expect(out.map((p) => p.code)).toEqual(["5000157024671", "73513537"]);
    expect(out[0]).toMatchObject({ name: "Beanz", brand: "Heinz", servingAmount: 200, per100: { proteinG: 4.8, carbsG: 15.5, fatG: 0.4 } });
    expect(out[1]).toMatchObject({ unit: "ml", per100: { proteinG: 0.5 } });
    expect(offSearchResults(null)).toEqual([]);
    expect(offSearchResults({ products: "nope" })).toEqual([]);
    expect(offEntryName(out[0]!)).toBe("Beanz (Heinz)");
  });

  it("knows a CoFID code when it sees one", () => {
    expect(isCofidRef("18-290")).toBe(true);
    expect(isCofidRef("11-1129")).toBe(true);
    expect(isCofidRef("5000157024671")).toBe(false);
    expect(isCofidRef("18-29")).toBe(false);
  });
});

describe("saved meals and copying", () => {
  const entry = (o: Partial<FoodEntry>): FoodEntry => ({ id: "x", kind: "macros", proteinG: null, carbsG: null, fatG: null, kcal: 0, at: "08:00", ...o });

  it("turns a sourced entry into which food and how much, never its numbers", () => {
    expect(itemFromEntry(entry({ source: "cofid", code: "11-788", name: "Porridge oats, dry", amount: 50, unit: "g", proteinG: 5, carbsG: 35, fatG: 4, kcal: 196 })))
      .toEqual({ source: "cofid", ref: "11-788", amount: 50, name: "Porridge oats, dry", unit: "g" });
  });

  it("copies the client's own typed numbers as they typed them", () => {
    expect(itemFromEntry(entry({ proteinG: 30, carbsG: 50, fatG: 10, kcal: 410 }))).toEqual({ kind: "macros", proteinG: 30, carbsG: 50, fatG: 10 });
    expect(itemFromEntry(entry({ kind: "kcal", kcal: 250 }))).toEqual({ kind: "kcal", kcal: 250 });
    expect(itemFromEntry(entry({ kind: "total", proteinG: 100, carbsG: null, fatG: 20, kcal: 580 }))).toEqual({ kind: "macros", proteinG: 100, carbsG: 0, fatG: 20 });
    expect(itemFromEntry(entry({ kind: "macros", proteinG: 0, carbsG: 0, fatG: 0 }))).toBeNull();
  });

  it("checks a meal's name and items, and caps it at 20", () => {
    const oats = { source: "cofid", ref: "11-788", amount: 50, name: "Porridge oats, dry", unit: "g" };
    expect(savedMealProblems("Breakfast", [oats])).toBeNull();
    expect(savedMealProblems("  ", [oats])).toMatch(/name/);
    expect(savedMealProblems("x".repeat(41), [oats])).toMatch(/40/);
    expect(savedMealProblems("Breakfast", [])).toMatch(/at least one/);
    expect(savedMealProblems("Breakfast", Array(MAX_ITEMS + 1).fill(oats))).toMatch(/up to 20/);
    expect(itemProblem({ ...oats, ref: "not-a-code" })).not.toBeNull();
    expect(itemProblem({ ...oats, source: "off", ref: "5000157024672" })).not.toBeNull();
    expect(itemProblem({ ...oats, amount: 0 })).not.toBeNull();
    expect(itemProblem({ kind: "macros", proteinG: 2.5, carbsG: 0, fatG: 0 })).not.toBeNull();
    expect(itemProblem({ kind: "kcal", kcal: 250 })).toBeNull();
    expect(itemProblem({ kind: "guess" })).not.toBeNull();
  });

  it("drops anything odd read back from storage rather than guessing", () => {
    const items = readItems([{ kind: "kcal", kcal: 250, extra: "x" }, { kind: "kcal", kcal: -1 }, "junk", { source: "cofid", ref: "11-788", amount: 50, name: "Oats", unit: "g" }]);
    expect(items).toEqual([{ kind: "kcal", kcal: 250 }, { source: "cofid", ref: "11-788", amount: 50, name: "Oats", unit: "g" }]);
    expect(readItems(null)).toEqual([]);
  });

  it("labels items and meals plainly", () => {
    expect(itemLabel({ source: "cofid", ref: "11-788", amount: 50, name: "Oats", unit: "g" })).toBe("Oats 50g");
    expect(itemLabel({ kind: "macros", proteinG: 30, carbsG: 0, fatG: 10 })).toBe("30g P · 10g F");
    expect(itemLabel({ kind: "kcal", kcal: 1250 })).toBe("1,250 kcal");
    expect(mealSummary({ items: [{ source: "cofid", ref: "11-788", amount: 50, name: "Oats", unit: "g" }, { kind: "kcal", kcal: 100 }] })).toBe("Oats and 1 more");
  });
});

describe("recent chips", () => {
  it("keeps CoFID and packet foods apart, even with the same code text", () => {
    const out = recentFoods([
      { source: "cofid", code: "11-788", name: "Oats", amount: 50, unit: "g", at: "2026-12-02" },
      { code: "5000157024671", name: "Beanz", amount: 200, unit: "g", at: "2026-12-01" },
      { source: "made-up", code: "1", name: "x", amount: 1, unit: "g", at: "2026-12-03" },
    ]);
    expect(out.map((f) => [f.source, f.code])).toEqual([["cofid", "11-788"], ["off", "5000157024671"]]);
  });
});
