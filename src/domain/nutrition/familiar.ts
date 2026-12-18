import { portion, type Per100 } from "./barcode";
import { eatenFrom, targetKcal, type DayTarget, type FoodEntry } from "./food-left";
import type { PickFood } from "./food-search";
import { isSourced, type SavedMeal } from "./saved-meals";

type Choice = { key: string; name: string; macros: Per100; kcal: number } & (
  | { meal: SavedMeal }
  | { food: PickFood; amount: number }
);

/** Only familiar whole portions. Don't invent fractions, missing nutrients or new foods. */
export function familiarChoices(target: DayTarget, entries: FoodEntry[], meals: SavedMeal[], past: PickFood[], cofid: PickFood[]): Choice[] {
  if (!entries.length || entries.some(e => e.proteinG == null || e.carbsG == null || e.fatG == null || e.kind === "total")) return [];
  const eaten = eatenFrom(entries);
  const remaining = targetKcal(target) - eaten.kcal;
  if (remaining <= 0 || remaining > targetKcal(target) * .35) return [];
  const available = {
    proteinG: Math.max(0,target.proteinG - eaten.proteinG),
    carbsG: Math.max(0,target.carbsG - eaten.carbsG),
    fatG: Math.max(0,target.fatG - eaten.fatG),
  };
  const used = new Set(entries.filter(e => e.source).map(e => e.source + "/" + e.code));
  const known = new Map(past.map(f => [f.source + "/" + f.ref,f]));
  const catalogue = new Map(cofid.map(f => [f.ref,f.per100]));
  const choices: Choice[] = [];
  function lookup(source: string, ref: string, amount: number, unit: string) {
    const key = source + "/" + ref;
    if (used.has(key)) return;
    const per100 = source === "cofid" && unit === "g" && catalogue.get(ref);
    if (per100) return portion(per100,amount);
    const f = known.get(key);
    return f && f.lastAmount === amount && f.unit === unit ? f.lastMacros : undefined;
  }
  function fits(m: Per100) {
    return targetKcal(m) > 0 && targetKcal(m) <= remaining &&
      m.proteinG <= available.proteinG && m.carbsG <= available.carbsG && m.fatG <= available.fatG;
  }
  for (const meal of meals) {
    const macros = {proteinG:0,carbsG:0,fatG:0};
    const complete = meal.items.every(item => {
      const m = isSourced(item) ? lookup(item.source,item.ref,item.amount,item.unit)
        : item.kind === "macros" ? item : null;
      if (!m) return false;
      macros.proteinG += m.proteinG;
      macros.carbsG += m.carbsG;
      macros.fatG += m.fatG;
      return true;
    });
    if (complete && fits(macros)) choices.push({key:meal.id,name:meal.name,meal,macros,kcal:targetKcal(macros)});
  }
  for (const food of past) {
    const amount = food.lastAmount;
    if (!amount) continue;
    const macros = lookup(food.source,food.ref,amount,food.unit);
    if (macros && fits(macros)) choices.push({key:food.source+"/"+food.ref,name:food.name,food,amount,macros,kcal:targetKcal(macros)});
  }
  return choices.sort((a,b) => b.kcal - a.kcal || b.macros.proteinG - a.macros.proteinG);
}
