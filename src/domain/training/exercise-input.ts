import { MUSCLE_LABEL, type LibraryExercise } from "./swaps";

/** The muscle names the app knows. Anything else would break the client's labels and swaps. */
export const MUSCLES = Object.keys(MUSCLE_LABEL);

/** What Rhys types (or imports) for one exercise in his library. */
export interface ExerciseInput {
  id?: string; name: string; equipment: string; loading: LibraryExercise["loading"]; movement: string; primary: string[]; secondary: string[];
  kit: string; incrementKg: number; cues: string[]; pattern: LibraryExercise["pattern"]; compound: boolean; techniques: ("rest_pause" | "cluster")[];
  demoUrl: string; archived?: boolean;
}

export const LOADINGS = ["bilateral_total", "per_hand_pair", "unilateral_per_side", "bodyweight", "assisted", "plate_loaded_per_side"] as const;
export const PATTERNS = ["push", "pull", "legs", "hinge", "delts", "arms", "core"] as const;

export const blankExercise = (): ExerciseInput => ({
  name: "", equipment: "", loading: "bilateral_total", movement: "", primary: [], secondary: [], kit: "", incrementKg: 2.5, cues: [], pattern: "push", compound: false, techniques: [], demoUrl: "",
});

export function exerciseProblems(e: ExerciseInput): string[] {
  const out: string[] = [];
  if (!e.name.trim() || e.name.length > 80) out.push("Give it a name.");
  if (!(LOADINGS as readonly string[]).includes(e.loading)) out.push("Pick how the weight is counted.");
  if (!(PATTERNS as readonly string[]).includes(e.pattern)) out.push("Pick a pattern.");
  if (!(e.incrementKg > 0 && e.incrementKg <= 20)) out.push("The smallest jump should be 0.5 to 20kg.");
  if (e.cues.length > 6 || e.cues.some((x) => x.length > 120)) out.push("Up to 6 cues, each one short.");
  if (e.demoUrl && !/^https:\/\/[^\s]+$/.test(e.demoUrl)) out.push("Demo links must start with https://");
  if (e.techniques.some((t) => t !== "rest_pause" && t !== "cluster")) out.push("Unknown technique.");
  const unknown = [...e.primary, ...e.secondary].filter((m) => !MUSCLES.includes(m));
  if (unknown.length) out.push(`Muscles must be from: ${MUSCLES.join(", ")}. Not "${unknown[0]}".`);
  return out;
}
