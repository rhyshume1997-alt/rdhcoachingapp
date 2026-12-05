import objects from "./weight-objects.json";

/**
 * "You moved the weight of a London bus." Deterministic selection of a relatable object
 * for a cumulative training volume. The copy always says the volume is cumulative.
 */

export interface WeightObject {
  id: string;
  name: string; // "a New Routemaster London bus"
  massKg: number;
  basis: string;
  confidence: "high" | "medium" | "low" | string;
  sources: string[];
}

export const WEIGHT_OBJECTS: WeightObject[] = (objects as WeightObject[])
  .filter((o) => o.confidence !== "low")
  .sort((a, b) => a.massKg - b.massKg);

export interface Comparison {
  object: WeightObject;
  /** volume / mass, e.g. 1.4 buses */
  multiple: number;
  /** Human copy for the multiple: "about", "nearly 2", "3" */
  phrase: string;
}

/** Smallest volume we will compare at all. Below this a comparison is silly. */
export const MIN_COMPARABLE_KG = 100;

/**
 * Pick an object so the multiple is easy to picture (between about 0.9 and 6, nearer 1 to 3 is best).
 * `seed` rotates between equally good options so consecutive sessions do not repeat the same object.
 */
export function pickComparison(volumeKg: number, seed = 0, pool: WeightObject[] = WEIGHT_OBJECTS): Comparison | null {
  if (!Number.isFinite(volumeKg) || volumeKg < MIN_COMPARABLE_KG) return null;
  const scored = pool
    .map((o) => {
      const m = volumeKg / o.massKg;
      // distance from the sweet spot (log scale around 1.6x), penalise outside 0.9..6
      const d = Math.abs(Math.log(m / 1.6));
      const penalty = m < 0.9 || m > 6 ? 10 : 0;
      const conf = o.confidence === "high" ? 0 : 0.08;
      return { o, m, score: d + penalty + conf };
    })
    .filter((x) => x.score < 10)
    .sort((a, b) => a.score - b.score);
  if (scored.length === 0) return null;
  const top = scored.slice(0, Math.min(3, scored.length));
  const pick = top[Math.abs(seed) % top.length]!;
  return { object: pick.o, multiple: pick.m, phrase: multiplePhrase(pick.m) };
}

export function multiplePhrase(m: number): string {
  if (m < 0.95) return "nearly";
  if (m < 1.1) return "about";
  if (m < 1.95) return `${(Math.round(m * 10) / 10).toFixed(1)}×`;
  const r = Math.round(m);
  return Math.abs(m - r) < 0.15 ? `${r}×` : `over ${Math.floor(m)}×`;
}

/** Full sentence used on the completion screen. Singular object names only, so no pluralisation. */
export function comparisonSentence(c: Comparison): string {
  if (c.phrase === "nearly" || c.phrase === "about") return `${cap(c.phrase)} the weight of ${c.object.name}`;
  return `${c.phrase} the weight of ${c.object.name}`;
}

function cap(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
