import type { HabitDef, Question } from "./plans";

/**
 * Ask once. When a habit with a number (a target, or a number written down) and one of Rhys's daily
 * number questions measure the same thing, Today shows only the habit's box, and what's typed there is
 * saved as the habit's number and as the daily answer together.
 *
 * Same thing means all of: the habit is a `target` or `log` habit with a unit, the question is a
 * `number` question with a unit, the two units are the same once spelled one way ("hrs", "hours" and
 * "h" are the same; "litres" and "l"), and the labels share a meaningful word ("Sleep · 7 hours" and
 * "Hours of sleep last night" share "sleep"). Unit words and filler don't count as meaningful, so
 * Water in litres and Sleep in hours never link, and neither do two things that only share a unit.
 * One habit links to at most one question and one question to at most one habit (first match wins).
 * Nothing is guessed beyond that: no match, no link, both are asked as before.
 */

const UNITS: [RegExp, string][] = [
  [/^(h|hr|hrs|hour|hours)$/, "h"],
  [/^(min|mins|minute|minutes)$/, "min"],
  [/^(l|lt|litre|litres|liter|liters)$/, "l"],
  [/^(ml|millilitre|millilitres|milliliter|milliliters)$/, "ml"],
  [/^(kg|kgs|kilo|kilos|kilogram|kilograms)$/, "kg"],
  [/^(lb|lbs|pound|pounds)$/, "lb"],
  [/^(step|steps)$/, "steps"],
  [/^(g|gram|grams)$/, "g"],
  [/^(kcal|cal|cals|calorie|calories)$/, "kcal"],
  [/^(glass|glasses|cup|cups)$/, "glass"],
];

export function canonUnit(unit: string | undefined): string | null {
  const u = (unit ?? "").trim().toLowerCase().replace(/\.$/, "");
  if (!u) return null;
  for (const [re, name] of UNITS) if (re.test(u)) return name;
  return u;
}

// words that say how it's measured or when, not what ("steps" and "calories" stay: they are the thing): they never make a match
const FILLER = new Set([
  "a", "an", "the", "of", "in", "on", "at", "to", "for", "per", "last", "night", "today", "yesterday", "daily", "day", "how", "many", "much", "did", "do", "you",
  "your", "have", "had", "number", "total", "amount", "hours", "hour", "hrs", "hr", "h", "minutes", "minute", "mins", "min", "litres", "litre", "liters", "liter",
  "l", "ml", "kg", "kgs", "lb", "lbs", "g", "grams", "gram", "glasses", "glass", "cups", "cup", "and", "or", "with", "target", "about", "roughly",
]);

const stem = (w: string) => (w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w);

export function meaningfulWords(label: string): Set<string> {
  return new Set(
    label.toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 3 && !FILLER.has(w)).map(stem),
  );
}

export function sameThing(h: Pick<HabitDef, "kind" | "label" | "unit">, q: Pick<Question, "kind" | "label" | "unit">): boolean {
  if (h.kind === "tick" || q.kind !== "number") return false;
  const hu = canonUnit(h.unit), qu = canonUnit(q.unit);
  if (!hu || hu !== qu) return false;
  const hw = meaningfulWords(h.label);
  for (const w of meaningfulWords(q.label)) if (hw.has(w)) return true;
  return false;
}

/** question id → the habit it shares a box with. */
export function linkedQuestions(habits: HabitDef[], questions: Question[]): Map<string, HabitDef> {
  const out = new Map<string, HabitDef>();
  const used = new Set<string>();
  for (const q of questions) {
    const h = habits.find((x) => !used.has(x.id) && sameThing(x, q));
    if (h) { out.set(q.id, h); used.add(h.id); }
  }
  return out;
}
