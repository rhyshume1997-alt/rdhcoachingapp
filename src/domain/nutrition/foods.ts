import data from "@/data/cofid-foods.json";
import type { Food } from "./meal-plans";

/**
 * The foods the meal plan builder offers. Values are CoFID 2021 exactly as published, pulled by
 * scripts/cofid-extract.py (see the file's sha256 in the JSON). Labels Rhys adds sit on top.
 */
export const COFID_FOODS = data.foods as Food[];
export const COFID_ATTRIBUTION = `${data.source}. ${data.licence}`;

export function foodIndex(extra: Food[] = []): Record<string, Food> {
  return Object.fromEntries([...COFID_FOODS, ...extra].map((f) => [f.id, f]));
}
