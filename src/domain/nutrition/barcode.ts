/**
 * Barcode food: a packet scanned (or its barcode typed) and looked up on Open Food Facts.
 *
 * The numbers are only ever what Open Food Facts has for that barcode, per 100g (or 100ml), times
 * the amount the client says they had. Nothing is estimated: a product missing protein, carbs or fat
 * isn't used, and the client types it from the pack instead. Every scanned entry keeps its source
 * (Open Food Facts) and the barcode, so it can be checked.
 *
 * Open Food Facts data is ODbL, so the scan screen says where it came from.
 */

export interface Per100 { proteinG: number; carbsG: number; fatG: number }
export interface ScannedProduct {
  code: string;
  name: string;
  brand: string | null;
  /** what the nutrition is per: 100g or 100ml */
  unit: "g" | "ml";
  per100: Per100;
  /** one serving in g/ml, if the pack says, else null */
  servingAmount: number | null;
}

export const MAX_AMOUNT = 2000;

/** Digits only, 8 to 14 long, with a correct check digit (EAN-8, UPC-A, EAN-13, GTIN-14). */
export function cleanBarcode(raw: string): string | null {
  const s = String(raw ?? "").replace(/[\s-]/g, "");
  if (!/^\d{8,14}$/.test(s)) return null;
  if (![8, 12, 13, 14].includes(s.length)) return null;
  const digits = s.split("").map(Number);
  const check = digits.pop()!;
  // from the right: 3, 1, 3, 1...
  const sum = digits.reverse().reduce((a, d, i) => a + d * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check ? s : null;
}

const num = (v: unknown): number | null => {
  const n = typeof v === "string" ? Number(v.replace(",", ".")) : typeof v === "number" ? v : NaN;
  return Number.isFinite(n) ? n : null;
};

const text = (v: unknown, max: number): string | null => {
  if (typeof v !== "string") return null;
  const t = v.replace(/\s+/g, " ").trim();
  return t ? t.slice(0, max) : null;
};

/**
 * An Open Food Facts v2 product response, read into what we use. Null when it isn't a product,
 * or protein, carbs or fat per 100 is missing or impossible (we never fill a gap).
 */
export function productFrom(json: unknown, code: string): ScannedProduct | null {
  const j = json as { status?: unknown; product?: Record<string, unknown> } | null;
  if (!j || typeof j !== "object" || j.status !== 1 || !j.product || typeof j.product !== "object") return null;
  const p = j.product;
  const n = (p.nutriments ?? {}) as Record<string, unknown>;
  const per100 = { proteinG: num(n.proteins_100g), carbsG: num(n.carbohydrates_100g), fatG: num(n.fat_100g) };
  if (per100.proteinG == null || per100.carbsG == null || per100.fatG == null) return null;
  const vals = [per100.proteinG, per100.carbsG, per100.fatG];
  if (vals.some((v) => v < 0 || v > 100)) return null;
  // more than 100g of macros in 100g is bad data (a little over allows for rounding on the pack)
  if (vals.reduce((a, b) => a + b, 0) > 102) return null;
  const name = text(p.product_name_en, 120) ?? text(p.product_name, 120) ?? text(p.generic_name, 120);
  if (!name) return null;
  const brand = text(typeof p.brands === "string" ? p.brands.split(",")[0] : null, 60);
  const unit = String(p.nutrition_data_per ?? "").includes("ml") ? "ml" : "g";
  const serving = num(p.serving_quantity);
  const servingAmount = serving != null && serving >= 1 && serving <= MAX_AMOUNT ? Math.round(serving) : null;
  return { code, name, brand, unit, per100: per100 as Per100, servingAmount };
}

/** Whole grams of each macro for an amount, rounded to the nearest gram. */
export function portion(per100: Per100, amount: number): Per100 {
  const r = (v: number) => Math.round((v * amount) / 100);
  return { proteinG: r(per100.proteinG), carbsG: r(per100.carbsG), fatG: r(per100.fatG) };
}

export function amountProblem(amount: number | null): string | null {
  if (amount == null || !Number.isInteger(amount) || amount < 1 || amount > MAX_AMOUNT) return "How much you had: a whole number, 1 to 2000.";
  return null;
}

/** "4.7g" with at most one decimal, for the per-100 line. */
export const g1 = (v: number) => `${Math.round(v * 10) / 10}g`;
