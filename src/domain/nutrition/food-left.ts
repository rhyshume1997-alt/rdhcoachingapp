/**
 * Food "left" bars: what's left of today's targets as the client logs what they've eaten.
 *
 * Numbers here are only ever what the client typed (grams of protein, carbs and fat, or calories),
 * or a scanned packet's Open Food Facts numbers for the amount they had (nutrition/barcode.ts).
 * Nothing is estimated. Calories from macros use 4/4/9.
 *
 * Tone: under target is just "x left", however far under, at any time of day. Never praised.
 * At zero it's "On target". Over is "Over by x", said once, calmly. Protein over target is fine,
 * so protein never says "over". Bodyweight is never part of this.
 */

export type Nutrient = "kcal" | "protein" | "carbs" | "fat";
export type DayType = "training" | "rest";

export interface DayTarget { proteinG: number; carbsG: number; fatG: number; daysPerWeek: number }
export interface Targets { training: DayTarget; rest: DayTarget }

export type EntryKind = "macros" | "kcal" | "total";
export interface FoodEntry {
  id: string; kind: EntryKind; proteinG: number | null; carbsG: number | null; fatG: number | null; kcal: number; at: string;
  /** a sourced food: what it was, how much, and its barcode or CoFID code (the numbers are the source's) */
  name?: string | null; amount?: number | null; unit?: "g" | "ml" | null; code?: string | null;
  /** where the numbers came from: Open Food Facts or UK CoFID. Null for what they typed. */
  source?: "off" | "cofid" | null;
}
export interface Eaten { kcal: number; proteinG: number; carbsG: number; fatG: number }

export const kcalOf = (p: number, c: number, f: number) => p * 4 + c * 4 + f * 9;
export const targetKcal = (t: { proteinG: number; carbsG: number; fatG: number }) => kcalOf(t.proteinG, t.carbsG, t.fatG);

export const MAX_GRAMS = 2000;
export const MAX_KCAL = 10000;

/** What the client typed, checked. Macros: at least one gram. Calories only: 1 to 10,000. */
export function entryProblems(v: { kind: "macros" | "kcal"; proteinG?: number | null; carbsG?: number | null; fatG?: number | null; kcal?: number | null }): string | null {
  if (v.kind === "kcal") {
    const k = v.kcal;
    if (k == null || !Number.isInteger(k) || k < 1 || k > MAX_KCAL) return "Calories are a whole number, 1 to 10,000.";
    return null;
  }
  const gs = [v.proteinG, v.carbsG, v.fatG];
  for (const g of gs) if (g != null && !(Number.isInteger(g) && g >= 0 && g <= MAX_GRAMS)) return "Use whole grams, 0 to 2000.";
  if (!gs.some((g) => g != null && g > 0)) return "Add some protein, carbs or fat.";
  return null;
}

/** An entry as it's stored: calories are worked out from the macros, never typed alongside them. */
export function toEntry(v: { kind: "macros" | "kcal"; proteinG?: number | null; carbsG?: number | null; fatG?: number | null; kcal?: number | null }) {
  if (v.kind === "kcal") return { kind: "kcal" as const, proteinG: null, carbsG: null, fatG: null, kcal: v.kcal! };
  const p = v.proteinG ?? 0, c = v.carbsG ?? 0, f = v.fatG ?? 0;
  return { kind: "macros" as const, proteinG: p, carbsG: c, fatG: f, kcal: kcalOf(p, c, f) };
}

export function eatenFrom(entries: readonly Pick<FoodEntry, "proteinG" | "carbsG" | "fatG" | "kcal">[]): Eaten {
  return entries.reduce<Eaten>((a, e) => ({ kcal: a.kcal + e.kcal, proteinG: a.proteinG + (e.proteinG ?? 0), carbsG: a.carbsG + (e.carbsG ?? 0), fatG: a.fatG + (e.fatG ?? 0) }), { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0 });
}

/**
 * Which target today uses. A session done or under way today makes it a training day. Otherwise it
 * follows the training days the client picked; with none picked it's a training day (the higher
 * target, so nobody's told to eat less by a guess). If Rhys only set one day type, that's the one.
 */
export function dayTypeFor(o: { targets: Targets; weekday: number; trainingDays: readonly number[]; trainedToday: boolean }): DayType {
  const has = (k: DayType) => o.targets[k].daysPerWeek > 0;
  if (!has("rest")) return "training";
  if (!has("training")) return "rest";
  if (o.trainedToday) return "training";
  if (o.trainingDays.length === 0) return "training";
  return o.trainingDays.includes(o.weekday) ? "training" : "rest";
}

/** Rhys set both day types, so the client can switch between them. */
export const canSwitchDay = (t: Targets) => t.training.daysPerWeek > 0 && t.rest.daysPerWeek > 0;

export interface Bar {
  nutrient: Nutrient;
  target: number;
  eaten: number;
  /** what's left, never below 0 */
  left: number;
  /** how far over, 0 if not */
  over: number;
  /** 0..1: how full the bar still is (it drains as they eat) */
  fill: number;
  tone: "left" | "on" | "over";
  /** "1,240 kcal left", "On target", "Over by 120 kcal" */
  text: string;
}

const unit = (n: Nutrient) => (n === "kcal" ? " kcal" : "g");
const name = (n: Nutrient) => (n === "kcal" ? "" : ` ${n}`);
const fmt = (n: number) => Math.round(n).toLocaleString("en-GB");

export function bar(nutrient: Nutrient, target: number, eaten: number): Bar {
  const left = Math.max(0, target - eaten);
  const over = Math.max(0, eaten - target);
  const fill = target > 0 ? Math.min(1, left / target) : 0;
  // protein past its target is fine: it just reads as on target
  if (left === 0 && (over === 0 || nutrient === "protein")) return { nutrient, target, eaten, left, over: nutrient === "protein" ? 0 : over, fill, tone: "on", text: "On target" };
  if (over > 0) return { nutrient, target, eaten, left, over, fill, tone: "over", text: `Over by ${fmt(over)}${unit(nutrient)}${name(nutrient)}` };
  return { nutrient, target, eaten, left, over, fill, tone: "left", text: `${fmt(left)}${unit(nutrient)}${name(nutrient)} left` };
}

export function bars(t: { proteinG: number; carbsG: number; fatG: number }, e: Eaten): Bar[] {
  return [
    bar("kcal", targetKcal(t), e.kcal),
    bar("protein", t.proteinG, e.proteinG),
    bar("carbs", t.carbsG, e.carbsG),
    bar("fat", t.fatG, e.fatG),
  ];
}
