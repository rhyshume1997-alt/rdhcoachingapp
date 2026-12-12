import type { LibraryExercise, Muscle } from "../training/swaps";

/**
 * "Did you know": one short lifting fact while the client rests, and one on the finish screen.
 *
 * Rules:
 * - Facts only come from this checked list. Each one was checked against its paper on PubMed and
 *   carries the PubMed ID, shown to the client as a Source link. A new fact needs a real source
 *   checked first; never write one from memory.
 * - Facts are about lifting in general, from studies. Never a number about this person or this
 *   session, never calories, bodyweight or doing extra volume.
 * - Rest facts fit the exercise just done (legs, grip, or anything). Finish-screen facts ("end") are
 *   the bigger-picture ones and never show during rests.
 * - Picking is deterministic: the same session and set give the same fact, so a reload shows the
 *   same line. No repeats in a session until the pool runs out.
 */

export type FactSlot = "lower" | "grip" | "any";
export type FactWhen = FactSlot | "end";

export interface LiftFact {
  id: string;
  topic: string;
  when: FactWhen;
  /** at most 140 characters, plain words */
  text: string;
  /** short citation: authors, year, journal */
  source: string;
  pmid: string;
  doi: string;
  /** about strength itself, so it can sit next to a PB (never a claim about that one set) */
  pr?: true;
}

export const LIFT_FACTS: readonly LiftFact[] = [
  { id: "bone-liftmor", topic: "Bone", when: "lower", pr: true,
    text: "In the LIFTMOR trial, women past menopause with low bone mass lifted heavy twice a week. Spine and hip bone density went up.",
    source: "Watson SL et al. 2018, J Bone Miner Res", pmid: "28975661", doi: "10.1002/jbmr.3284" },
  { id: "muscle-age", topic: "Muscle", when: "any", pr: true,
    text: "Muscle quietly drifts off with age. Reviews say exercise, lifting included, helps slow it. Hence all this.",
    source: "Volpi E et al. 2004, Curr Opin Clin Nutr Metab Care", pmid: "15192443", doi: "10.1097/01.mco.0000134362.76653.b2" },
  { id: "muscle-fast-twitch", topic: "Muscle", when: "lower", pr: true,
    text: "Fast-twitch fibres, the ones for quick, powerful moves, shrink the most with age. Handy ones to hang on to.",
    source: "Lexell J 1995, J Gerontol A", pmid: "7493202", doi: "10.1093/gerona/50a.special_issue.11" },
  { id: "sugar-older-t2d", topic: "Blood sugar", when: "any",
    text: "In one trial, older adults with type 2 diabetes did 16 weeks of strength training. Their blood sugar control got better.",
    source: "Castaneda C et al. 2002, Diabetes Care", pmid: "12453982", doi: "10.2337/diacare.25.12.2335" },
  { id: "sugar-hartd", topic: "Blood sugar", when: "end",
    text: "9-month trial, people with type 2 diabetes: weights plus cardio lowered long-term blood sugar. Neither did it on its own.",
    source: "Church TS et al. 2010, JAMA", pmid: "21098771", doi: "10.1001/jama.2010.1710" },
  { id: "bp-review", topic: "Blood pressure", when: "any",
    text: "93 trials, same answer: strength training lowers resting blood pressure. Top number and bottom number.",
    source: "Cornelissen VA, Smart NA 2013, J Am Heart Assoc", pmid: "23525435", doi: "10.1161/JAHA.112.004473" },
  { id: "bp-3mmhg", topic: "Blood pressure", when: "any",
    text: "Across 64 studies, a few months of resistance training dropped resting blood pressure by about 3 mmHg on average.",
    source: "MacDonald HV et al. 2016, J Am Heart Assoc", pmid: "27680663", doi: "10.1161/JAHA.116.003231" },
  { id: "life-momma", topic: "Longevity", when: "end",
    text: "A 2022 review linked strength work to a 10 to 17% lower risk of early death, heart disease, cancer and diabetes. Decent return.",
    source: "Momma H et al. 2022, Br J Sports Med", pmid: "35228201", doi: "10.1136/bjsports-2021-105061" },
  { id: "life-sweet-spot", topic: "Longevity", when: "end",
    text: "Same review: the biggest drop in risk came at 30 to 60 minutes of strength work a week. More didn't add anything.",
    source: "Momma H et al. 2022, Br J Sports Med", pmid: "35228201", doi: "10.1136/bjsports-2021-105061" },
  { id: "life-both", topic: "Longevity", when: "end",
    text: "Nearly 480,000 US adults tracked: the ones doing strength work and cardio had the lowest risk of early death.",
    source: "Zhao M et al. 2020, BMJ", pmid: "32611588", doi: "10.1136/bmj.m2031" },
  { id: "life-strength", topic: "Longevity", when: "any", pr: true,
    text: "Studies covering nearly 2 million people link a stronger upper and lower body to a lower risk of early death.",
    source: "Garcia-Hermoso A et al. 2018, Arch Phys Med Rehabil", pmid: "29425700", doi: "10.1016/j.apmr.2018.01.008" },
  { id: "grip-pure", topic: "Grip", when: "grip", pr: true,
    text: "PURE study, nearly 140,000 adults in 17 countries: weaker grip went with higher risk of death and heart disease. Hold on tight.",
    source: "Leong DP et al. 2015, Lancet", pmid: "25982160", doi: "10.1016/S0140-6736(14)62000-6" },
  { id: "grip-biobank", topic: "Grip", when: "grip", pr: true,
    text: "UK Biobank, about half a million people: stronger grip went with lower risk of heart disease, lung disease and early death.",
    source: "Celis-Morales CA et al. 2018, BMJ", pmid: "29739772", doi: "10.1136/bmj.k1651" },
  { id: "sleep-review", topic: "Sleep", when: "end",
    text: "A review of trials found regular resistance training improved sleep quality. Regular being the word that matters.",
    source: "Kovacevic A et al. 2018, Sleep Med Rev", pmid: "28919335", doi: "10.1016/j.smrv.2017.07.002" },
  { id: "mood-depression", topic: "Mood", when: "end",
    text: "33 trials, nearly 1,900 people: resistance training eased symptoms of depression, whatever their health to start with.",
    source: "Gordon BR et al. 2018, JAMA Psychiatry", pmid: "29800984", doi: "10.1001/jamapsychiatry.2018.0572" },
  { id: "mood-anxiety", topic: "Mood", when: "end",
    text: "Lifting eased anxiety in pooled trials. Healthy or living with an illness, same story.",
    source: "Gordon BR et al. 2017, Sports Med", pmid: "28819746", doi: "10.1007/s40279-017-0769-0" },
  { id: "brain-attention", topic: "Brain", when: "any",
    text: "Women aged 65 to 75 lifted once or twice a week for a year. Their attention test scores got better. Brains like it too.",
    source: "Liu-Ambrose T et al. 2010, Arch Intern Med", pmid: "20101012", doi: "10.1001/archinternmed.2009.494" },
  { id: "brain-smart", topic: "Brain", when: "any",
    text: "SMART trial: 6 months of heavy strength work protected parts of the memory centre in people with early memory problems.",
    source: "Broadhouse KM et al. 2020, NeuroImage Clin", pmid: "31978826", doi: "10.1016/j.nicl.2020.102182" },
  { id: "falls-cochrane", topic: "Falls", when: "lower",
    text: "A Cochrane review of 108 trials: exercise cut the rate of falls in older adults by 23%.",
    source: "Sherrington C et al. 2019, Cochrane Database Syst Rev", pmid: "30703272", doi: "10.1002/14651858.CD012424.pub2" },
  { id: "repair-36h", topic: "Recovery", when: "end",
    text: "After heavy lifting, muscle protein building more than doubles by 24 hours and is nearly back to normal by 36. Rest days matter.",
    source: "MacDougall JD et al. 1995, Can J Appl Physiol", pmid: "8563679", doi: "10.1139/h95-038" },
  { id: "back-acp", topic: "Back", when: "lower",
    text: "US doctors' guidelines say long-term low back pain should be treated without drugs first. Exercise is on the list.",
    source: "Qaseem A et al. 2017, Ann Intern Med", pmid: "28192789", doi: "10.7326/M16-2367" },
  { id: "knee-cochrane", topic: "Joints", when: "lower",
    text: "A Cochrane review found exercise eased knee pain and helped people with knee osteoarthritis move better.",
    source: "Fransen M et al. 2015, Cochrane Database Syst Rev", pmid: "25569281", doi: "10.1002/14651858.CD004376.pub3" },
  { id: "who-twice", topic: "Guidelines", when: "end",
    text: "WHO advice for adults: work all the major muscle groups on two or more days a week. That's the bar.",
    source: "Bull FC et al. 2020, Br J Sports Med (WHO guidelines)", pmid: "33239350", doi: "10.1136/bjsports-2020-102955" },
];

export const pubmedUrl = (pmid: string) => `https://pubmed.ncbi.nlm.nih.gov/${pmid}/`;

const LOWER_MUSCLES: readonly Muscle[] = ["quads", "glutes", "hamstrings", "adductors", "calves"];
const LOWER_MOVES: readonly string[] = ["squat", "hinge", "lunge", "knee_extension", "knee_flexion", "calf_raise"];
// The library has no grip muscle or carry movement, so grip work is known by its name.
const GRIP_NAME = /\b(farmer'?s?|carr(y|ies)|suitcase|deadlifts?|rack pulls?|shrugs?|dead hangs?|grip|forearms?|wrist)\b/i;

/** Which rest facts fit an exercise: grip work, legs and hips, or anything. */
export function factSlot(ex: Pick<LibraryExercise, "name"> & Partial<Pick<LibraryExercise, "primary" | "movement" | "pattern">>): FactSlot {
  if (GRIP_NAME.test(ex.name)) return "grip";
  if (ex.pattern === "legs" || ex.pattern === "hinge") return "lower";
  if (ex.movement && LOWER_MOVES.includes(ex.movement)) return "lower";
  if (ex.primary?.some((m) => LOWER_MUSCLES.includes(m))) return "lower";
  return "any";
}

/** FNV-1a: a small, stable hash, so a seed always lands on the same fact. */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** The facts a slot can show: its own plus the "any" ones for rests, only "end" ones on the finish screen. */
export function factPool(slot: FactWhen, facts: readonly LiftFact[] = LIFT_FACTS): LiftFact[] {
  if (slot === "end") return facts.filter((f) => f.when === "end");
  return facts.filter((f) => f.when === slot || f.when === "any");
}

/**
 * One fact for a seed (session id plus the set just logged). A fact that fits the exercise comes
 * before a general one; nothing already shown this session comes back until the pool runs out.
 */
export function pickFact(input: { seed: string; slot: FactWhen; shown?: readonly string[] }, facts: readonly LiftFact[] = LIFT_FACTS): LiftFact | null {
  const pool = factPool(input.slot, facts);
  if (pool.length === 0) return null;
  const shown = new Set(input.shown ?? []);
  const fresh = pool.filter((f) => !shown.has(f.id));
  const own = fresh.filter((f) => f.when === input.slot);
  // all used up: start again, but not with the one just shown
  const last = input.shown?.at(-1);
  const from = own.length ? own : fresh.length ? fresh : pool.length > 1 ? pool.filter((f) => f.id !== last) : pool;
  return from[hash(input.seed) % from.length]!;
}

/**
 * A fact for a PB: only the ones about strength itself, the exercise's own slot first. Same rules
 * as a rest: deterministic for a seed, nothing shown this session comes back until they run out.
 */
export function pickPrFact(input: { seed: string; slot: FactSlot; shown?: readonly string[] }, facts: readonly LiftFact[] = LIFT_FACTS): LiftFact | null {
  const pool = facts.filter((f) => f.pr && (f.when === input.slot || f.when === "any"));
  if (pool.length === 0) return null;
  const shown = new Set(input.shown ?? []);
  const fresh = pool.filter((f) => !shown.has(f.id));
  const own = fresh.filter((f) => f.when === input.slot);
  const last = input.shown?.at(-1);
  const from = own.length ? own : fresh.length ? fresh : pool.length > 1 ? pool.filter((f) => f.id !== last) : pool;
  return from[hash(input.seed) % from.length]!;
}

/** The label above a fact: a PB gets its own, everything else is a plain "Did you know". */
export const factLabel = (kind: "pr" | "plain") => (kind === "pr" ? "Why stronger matters" : "Did you know");

export const factById = (id: string | null | undefined): LiftFact | null => (id ? (LIFT_FACTS.find((f) => f.id === id) ?? null) : null);
