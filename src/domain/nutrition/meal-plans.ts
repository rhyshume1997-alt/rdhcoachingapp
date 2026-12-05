import { kcal, type DayTypeTarget } from "./macros";

/**
 * Meal plans Rhys builds per client.
 *
 * Rule from the brief: nutritional values are never invented. Every food here has a source:
 * CoFID 2021 (exact values, pulled by scripts/cofid-extract.py) or a packet label Rhys typed in,
 * marked as such. Totals are only ever sums of those values.
 */

export type FoodGroup = "protein" | "dairy" | "carb" | "fruit" | "veg" | "fat";

export interface Per100g { protein: number; carbs: number; fat: number; kcal: number; fibre: number | null }

export interface Food {
  id: string;
  name: string;
  group: FoodGroup;
  per100g: Per100g;
  /** values published as trace ("Tr"), stored as 0 */
  trace: string[];
  /** "CoFID 2021" or "label" */
  source: string;
  /** CoFID food code, or the product and when the label was read */
  sourceRef: string;
  sourceName?: string;
  sourceNote?: string;
}

export const GROUP_LABEL: Record<FoodGroup, string> = { protein: "Protein", dairy: "Dairy", carb: "Carbs", fruit: "Fruit", veg: "Veg", fat: "Fats" };

export interface MealItem { foodId: string; grams: number }
export interface Meal { id: string; title: string; time?: string; items: MealItem[]; note?: string }
export interface DayPlan { dayType: string; meals: Meal[] }
export interface MealPlanBody { days: DayPlan[]; note?: string }

export interface Macros { protein: number; carbs: number; fat: number; kcal: number }
const ZERO: Macros = { protein: 0, carbs: 0, fat: 0, kcal: 0 };

const r1 = (n: number) => Math.round(n * 10) / 10;

export function itemMacros(food: Food, grams: number): Macros {
  const f = grams / 100;
  return { protein: food.per100g.protein * f, carbs: food.per100g.carbs * f, fat: food.per100g.fat * f, kcal: food.per100g.kcal * f };
}

export function addMacros(a: Macros, b: Macros): Macros {
  return { protein: a.protein + b.protein, carbs: a.carbs + b.carbs, fat: a.fat + b.fat, kcal: a.kcal + b.kcal };
}

export const roundMacros = (m: Macros): Macros => ({ protein: Math.round(m.protein), carbs: Math.round(m.carbs), fat: Math.round(m.fat), kcal: Math.round(m.kcal) });

export function mealTotals(meal: Meal, foods: Record<string, Food>): Macros {
  return meal.items.reduce((t, it) => (foods[it.foodId] ? addMacros(t, itemMacros(foods[it.foodId]!, it.grams)) : t), ZERO);
}

export function dayTotals(day: DayPlan, foods: Record<string, Food>): Macros {
  return day.meals.reduce((t, m) => addMacros(t, mealTotals(m, foods)), ZERO);
}

/** How far the plan is from the day's targets. Within tolerance counts as on target. */
export const TOLERANCE = { protein: 10, carbs: 15, fat: 5 } as const;

export interface MacroCheck { macro: "protein" | "carbs" | "fat"; planned: number; target: number; diff: number; ok: boolean }

export function compareToTarget(t: Macros, target: DayTypeTarget): MacroCheck[] {
  const rows: [MacroCheck["macro"], number][] = [["protein", target.proteinG], ["carbs", target.carbsG], ["fat", target.fatG]];
  return rows.map(([macro, tg]) => {
    const planned = Math.round(t[macro]);
    return { macro, planned, target: tg, diff: planned - tg, ok: Math.abs(planned - tg) <= TOLERANCE[macro] };
  });
}

export const diffText = (c: MacroCheck) => (c.diff === 0 ? "on target" : `${Math.abs(c.diff)}g ${c.diff < 0 ? "under" : "over"}`);

export interface PlanCheck { errors: string[]; warnings: string[] }

/** Errors stop a publish. Warnings are shown so Rhys can decide. */
export function checkPlan(body: MealPlanBody, foods: Record<string, Food>, targets: DayTypeTarget[]): PlanCheck {
  const errors: string[] = [];
  const warnings: string[] = [];
  for (const day of body.days) {
    const target = targets.find((t) => t.id === day.dayType);
    const name = target?.label ?? day.dayType;
    if (!target) errors.push(`${name} has no macro targets. Set them first.`);
    if (day.meals.length === 0) warnings.push(`${name} has no meals.`);
    for (const m of day.meals) {
      if (!m.title.trim()) errors.push(`A meal on ${name.toLowerCase()} needs a name.`);
      if (m.items.length === 0) errors.push(`${m.title || "A meal"} on ${name.toLowerCase()} has no food in it.`);
      for (const it of m.items) {
        if (!foods[it.foodId]) errors.push(`${m.title} has a food that isn't in the list any more.`);
        if (!(it.grams > 0) || it.grams > 2000) errors.push(`${m.title}: amounts need to be between 1g and 2kg.`);
      }
    }
    if (target && day.meals.length) {
      for (const c of compareToTarget(dayTotals(day, foods), target)) {
        if (!c.ok) warnings.push(`${name}: ${c.macro} is ${diffText(c)} target (${c.planned}g of ${c.target}g).`);
      }
    }
  }
  return { errors: [...new Set(errors)], warnings };
}

/** The macro a swap is matched on, per group. Veg swaps gram for gram. */
const MATCH: Record<FoodGroup, keyof Macros | null> = { protein: "protein", dairy: "protein", carb: "carbs", fruit: "carbs", fat: "fat", veg: null };

export interface FoodSwap { food: Food; grams: number; change: Macros }

/**
 * Same-group swaps with the amount worked out so the main macro stays the same, e.g. 75g dry
 * rice for 330g boiled potatoes. Amounts round to 5g. The knock-on change to the other macros
 * is shown, not hidden.
 */
export function foodSwaps(item: MealItem, foods: Record<string, Food>): FoodSwap[] {
  const from = foods[item.foodId];
  if (!from) return [];
  const key = MATCH[from.group];
  const before = itemMacros(from, item.grams);
  const out: FoodSwap[] = [];
  for (const food of Object.values(foods)) {
    if (food.id === from.id || food.group !== from.group) continue;
    let grams = item.grams;
    if (key) {
      const per = food.per100g[key as "protein" | "carbs" | "fat"];
      if (per < 2) continue; // would need silly amounts
      grams = Math.round(((before[key] / per) * 100) / 5) * 5;
    }
    if (grams <= 0 || grams > 1000) continue;
    const after = itemMacros(food, grams);
    out.push({ food, grams, change: { protein: r1(after.protein - before.protein), carbs: r1(after.carbs - before.carbs), fat: r1(after.fat - before.fat), kcal: Math.round(after.kcal - before.kcal) } });
  }
  return out.sort((a, b) => Math.abs(a.change.kcal) - Math.abs(b.change.kcal));
}

/**
 * A food from a packet label, typed in by Rhys. The energy has to roughly agree with the macros
 * (Atwater 4/4/9, within 15% or 20 kcal) so a typo doesn't go into someone's plan.
 */
export function labelFoodProblems(f: { name: string; per100g: Per100g; sourceRef: string }): string[] {
  const out: string[] = [];
  const p = f.per100g;
  if (!f.name.trim()) out.push("Give it a name.");
  if (!f.sourceRef.trim()) out.push("Say which product it is, so anyone can check the label.");
  if ([p.protein, p.carbs, p.fat, p.kcal].some((v) => !(v >= 0))) out.push("Fill in protein, carbs, fat and kcal per 100g.");
  else {
    if (p.protein + p.carbs + p.fat > 100) out.push("Protein, carbs and fat add up to more than 100g. Check it's per 100g, not per serving.");
    const est = kcal({ proteinG: p.protein, carbsG: p.carbs, fatG: p.fat });
    if (Math.abs(est - p.kcal) > Math.max(20, p.kcal * 0.15)) out.push(`The kcal don't match the macros (they'd make about ${est}). Check the label.`);
  }
  return out;
}

export function makeLabelFood(id: string, f: { name: string; group: FoodGroup; per100g: Per100g; sourceRef: string }): Food {
  return { id, name: f.name.trim(), group: f.group, per100g: f.per100g, trace: [], source: "label", sourceRef: f.sourceRef.trim() };
}

/** What the client eats: Rhys's plan with any swaps they've made on top. */
export function withSwaps(day: DayPlan, swaps: Record<string, MealItem>): DayPlan {
  return {
    ...day,
    meals: day.meals.map((m) => ({ ...m, items: m.items.map((it, i) => swaps[swapKey(day.dayType, m.id, i)] ?? it) })),
  };
}

export const swapKey = (dayType: string, mealId: string, index: number) => `${dayType}:${mealId}:${index}`;
