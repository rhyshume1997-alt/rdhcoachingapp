import "server-only";
import type { DayTypeTarget } from "@/domain/nutrition/macros";
import {
  checkPlan, foodSwaps, labelFoodProblems, swapKey,
  type Food, type FoodGroup, type MealItem, type MealPlanBody, type Per100g,
} from "@/domain/nutrition/meal-plans";
import { all, asUser, one, type Tx, type Who } from "../db";
import { isUuid, uuid } from "../crypto";
import { loadTargets } from "./coach";

/**
 * Meal plans, live. Foods come only from the CoFID rows the migration loaded or label foods Rhys
 * typed in (checked by `labelFoodProblems` and a Postgres check). Rhys edits a draft and publishes
 * it; clients only ever read the published version (RLS). A client's swap is worked out here from
 * Rhys's item, never taken from the phone, and Postgres refuses one outside the food group.
 */

type Result = { ok: true } | { ok: false; error: string };
const GROUPS: FoodGroup[] = ["protein", "dairy", "carb", "fruit", "veg", "fat"];
const DAY_LABEL: Record<string, string> = { training: "Training day", rest: "Rest day" };

interface FoodRow { id: string; name: string; grp: FoodGroup; kcal: number; p: number; c: number; f: number; fibre: number | null; source: string; source_ref: string; source_note: string | null; source_name: string | null; trace: string[] | null }
const toFood = (r: FoodRow): Food => ({
  id: r.id, name: r.name, group: r.grp, per100g: { protein: r.p, carbs: r.c, fat: r.f, kcal: r.kcal, fibre: r.fibre }, trace: r.trace ?? [],
  source: r.source, sourceRef: r.source_ref, sourceName: r.source_name ?? undefined, sourceNote: r.source_note ?? undefined,
});

/** Every food this person can see: CoFID for everyone, plus their coach's label foods. */
async function foods(c: Tx): Promise<Food[]> {
  return (await all<FoodRow>(c, `select id, name, food_group::text grp, per_100g_kcal::float8 kcal, protein_g::float8 p, carbs_g::float8 c, fat_g::float8 f,
    fibre_g::float8 fibre, source, source_ref, source_note, source_name, trace from food order by name`)).map(toFood);
}

async function dayTargets(who: Who, c: Tx, clientId: string): Promise<DayTypeTarget[]> {
  const t = (await loadTargets(who, clientId, c))?.targets;
  if (!t) return [];
  return (["training", "rest"] as const).filter((k) => t[k].daysPerWeek > 0 || t[k].proteinG > 0).map((k) => ({ id: k, label: DAY_LABEL[k]!, ...t[k] }));
}

async function readBody(c: Tx, versionId: string, note: string | null): Promise<MealPlanBody> {
  const meals = await all<{ id: string; day_type: string; title: string; time_of_day: string | null; note: string | null }>(c,
    "select id, day_type, title, time_of_day, note from meal where meal_plan_version_id = $1 order by day_type, position", [versionId]);
  const items = meals.length ? await all<{ meal_id: string; food_id: string; grams: number }>(c,
    "select meal_id, food_id, grams::float8 grams from meal_item where meal_id = any($1) order by meal_id, position", [meals.map((m) => m.id)]) : [];
  const days: MealPlanBody["days"] = [];
  for (const dt of ["training", "rest"]) {
    days.push({ dayType: dt, meals: meals.filter((m) => m.day_type === dt).map((m) => ({
      id: m.id, title: m.title, time: m.time_of_day ?? undefined, note: m.note ?? undefined,
      items: items.filter((i) => i.meal_id === m.id).map((i) => ({ foodId: i.food_id, grams: i.grams })),
    })) });
  }
  return { days, note: note ?? undefined };
}

async function version(c: Tx, clientId: string, status: "draft" | "published") {
  return one<{ id: string; version: number; note: string | null; published_at: string | null }>(c,
    `select id, version, note, to_char(published_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') published_at from meal_plan_version where client_id = $1 and status = $2`, [clientId, status]);
}

/** The client's swaps on the published plan, keyed like the domain's swapKey. */
async function swapsFor(c: Tx, clientId: string, body: MealPlanBody): Promise<Record<string, MealItem>> {
  const rows = await all<{ meal_id: string; position: number; food_id: string; grams: number }>(c,
    "select meal_id, position, food_id, grams::float8 grams from meal_swap where client_id = $1", [clientId]);
  const out: Record<string, MealItem> = {};
  for (const d of body.days) for (const m of d.meals) for (const r of rows.filter((x) => x.meal_id === m.id)) out[swapKey(d.dayType, m.id, r.position)] = { foodId: r.food_id, grams: r.grams };
  return out;
}

/* ------------------------------ Rhys ------------------------------ */

export interface CoachMealPlan {
  first: string;
  published: { version: number; body: MealPlanBody } | null;
  draft: MealPlanBody | null;
  foods: Food[];
  targets: DayTypeTarget[];
  swaps: Record<string, MealItem>;
}

export async function coachMealPlan(coach: Who, clientId: string): Promise<CoachMealPlan | null> {
  if (!isUuid(clientId)) return null;
  return asUser(coach, async (c) => {
    const cl = await one<{ name: string }>(c, "select preferred_name name from client where id = $1", [clientId]);
    if (!cl) return null;
    const pub = await version(c, clientId, "published");
    const dr = await version(c, clientId, "draft");
    const pubBody = pub ? await readBody(c, pub.id, pub.note) : null;
    return {
      first: cl.name.split(" ")[0]!,
      published: pub && pubBody ? { version: pub.version, body: pubBody } : null,
      draft: dr ? await readBody(c, dr.id, dr.note) : null,
      foods: await foods(c),
      targets: await dayTargets(coach, c, clientId),
      swaps: pubBody ? await swapsFor(c, clientId, pubBody) : {},
    };
  });
}

function cleanBody(input: unknown, known: Set<string>): { body: MealPlanBody } | { error: string } {
  const b = input as MealPlanBody;
  if (!b || !Array.isArray(b.days)) return { error: "That plan didn't come through. Try again." };
  const note = String(b.note ?? "").trim().slice(0, 300);
  const days: MealPlanBody["days"] = [];
  for (const d of b.days) {
    if (d.dayType !== "training" && d.dayType !== "rest") return { error: "Plans have training and rest days only." };
    if (!Array.isArray(d.meals) || d.meals.length > 12) return { error: "Keep it to 12 meals a day." };
    const meals = [];
    for (const m of d.meals) {
      if (!Array.isArray(m.items) || m.items.length > 20) return { error: "Keep a meal to 20 foods." };
      const items: MealItem[] = [];
      for (const it of m.items) {
        if (!known.has(String(it.foodId))) return { error: `${m.title || "A meal"} has a food that isn't in the list.` };
        const grams = Math.round(Number(it.grams) * 10) / 10;
        if (!(grams > 0) || grams > 2000) return { error: `${m.title || "A meal"}: amounts need to be between 1g and 2kg.` };
        items.push({ foodId: String(it.foodId), grams });
      }
      meals.push({ id: String(m.id ?? ""), title: String(m.title ?? "").trim().slice(0, 60), time: String(m.time ?? "").trim().slice(0, 20) || undefined, note: String(m.note ?? "").trim().slice(0, 200) || undefined, items });
    }
    days.push({ dayType: d.dayType, meals });
  }
  return { body: { days, note: note || undefined } };
}

async function writeBody(c: Tx, versionId: string, clientId: string, body: MealPlanBody) {
  const old = await all<{ id: string }>(c, "select id from meal where meal_plan_version_id = $1", [versionId]);
  if (old.length) {
    await c.query("delete from meal_item where meal_id = any($1)", [old.map((m) => m.id)]);
    await c.query("delete from meal where id = any($1)", [old.map((m) => m.id)]);
  }
  for (const d of body.days) {
    for (const [mi, m] of d.meals.entries()) {
      const id = uuid();
      await c.query("insert into meal (id, meal_plan_version_id, client_id, day_type, position, title, time_of_day, note) values ($1,$2,$3,$4,$5,$6,$7,$8)",
        [id, versionId, clientId, d.dayType, mi, m.title || `Meal ${mi + 1}`, m.time ?? null, m.note ?? null]);
      for (const [ii, it] of m.items.entries()) {
        await c.query("insert into meal_item (meal_id, client_id, position, food_id, grams) values ($1,$2,$3,$4,$5)", [id, clientId, ii, it.foodId, it.grams]);
      }
    }
  }
  await c.query("update meal_plan_version set note = $2 where id = $1", [versionId, body.note ?? null]);
}

/** Save Rhys's edits as the draft. The client keeps the published plan until Rhys publishes. */
export async function saveMealDraft(coach: Who, clientId: string, input: unknown): Promise<Result> {
  if (!isUuid(clientId)) return { ok: false, error: "Pick a client." };
  return asUser(coach, async (c) => {
    if (!(await one(c, "select 1 from client where id = $1", [clientId]))) return { ok: false as const, error: "Pick a client." };
    const known = new Set((await foods(c)).map((f) => f.id));
    const r = cleanBody(input, known);
    if ("error" in r) return { ok: false as const, error: r.error };
    let dr = await version(c, clientId, "draft");
    if (!dr) {
      const next = (await one<{ v: number }>(c, "select coalesce(max(version), 0) + 1 v from meal_plan_version where client_id = $1", [clientId]))!.v;
      const id = uuid();
      await c.query("insert into meal_plan_version (id, client_id, version, status) values ($1, $2, $3, 'draft')", [id, clientId, next]);
      dr = { id, version: next, note: null, published_at: null };
    }
    await writeBody(c, dr.id, clientId, r.body);
    return { ok: true as const };
  });
}

export async function discardMealDraft(coach: Who, clientId: string): Promise<Result> {
  if (!isUuid(clientId)) return { ok: false, error: "Pick a client." };
  return asUser(coach, async (c) => {
    const dr = await version(c, clientId, "draft");
    if (!dr) return { ok: true as const };
    await writeBody(c, dr.id, clientId, { days: [] });
    await c.query("delete from meal_plan_version where id = $1", [dr.id]);
    return { ok: true as const };
  });
}

/**
 * Publish the draft. Anything that would stop it (a meal with no food, no targets) is refused;
 * being off the macros is Rhys's call. Swaps carry over where the same meal still has the same food
 * and amount in the same place.
 */
export async function publishMealPlan(coach: Who, clientId: string): Promise<Result & { version?: number }> {
  if (!isUuid(clientId)) return { ok: false, error: "Pick a client." };
  return asUser(coach, async (c) => {
    const dr = await version(c, clientId, "draft");
    if (!dr) return { ok: false as const, error: "There's nothing new to publish." };
    const body = await readBody(c, dr.id, dr.note);
    const index = Object.fromEntries((await foods(c)).map((f) => [f.id, f]));
    const check = checkPlan(body, index, await dayTargets(coach, c, clientId));
    if (check.errors.length) return { ok: false as const, error: check.errors[0]! };

    const pub = await version(c, clientId, "published");
    if (pub) {
      const oldBody = await readBody(c, pub.id, pub.note);
      const swaps = await all<{ meal_id: string; position: number; food_id: string; grams: number }>(c,
        "select meal_id, position, food_id, grams from meal_swap where client_id = $1", [clientId]);
      await c.query("delete from meal_swap where client_id = $1", [clientId]);
      await c.query("update meal_plan_version set status = 'superseded' where id = $1", [pub.id]);
      await c.query("update meal_plan_version set status = 'published', published_at = now(), effective_from = (now() at time zone 'Europe/London')::date where id = $1", [dr.id]);
      for (const s of swaps) {
        for (const d of oldBody.days) {
          const mi = d.meals.findIndex((m) => m.id === s.meal_id);
          if (mi < 0) continue;
          const was = d.meals[mi]!.items[s.position];
          const now = body.days.find((x) => x.dayType === d.dayType)?.meals[mi];
          const is = now?.items[s.position];
          if (was && is && now && was.foodId === is.foodId && was.grams === is.grams && now.title === d.meals[mi]!.title) {
            await carrySwap(c, clientId, now.id, s.position, s.food_id, s.grams);
          }
        }
      }
    } else {
      await c.query("update meal_plan_version set status = 'published', published_at = now(), effective_from = (now() at time zone 'Europe/London')::date where id = $1", [dr.id]);
    }
    return { ok: true as const, version: dr.version };
  });
}

/** A carried-over swap, written by Rhys's session. Postgres still checks the group. */
async function carrySwap(c: Tx, clientId: string, mealId: string, position: number, foodId: string, grams: number) {
  await c.query("insert into meal_swap (client_id, meal_id, position, food_id, grams) values ($1, $2, $3, $4, $5)", [clientId, mealId, position, foodId, grams]);
}

export interface LabelFoodInput { name: string; group: string; sourceRef: string; per100g: Partial<Per100g> }

/** A food from a packet. The numbers have to add up, here and in Postgres. */
export async function addLabelFood(coach: Who, input: LabelFoodInput): Promise<Result & { id?: string }> {
  const group = input.group as FoodGroup;
  if (!GROUPS.includes(group)) return { ok: false, error: "Pick a food group." };
  const n = (v: unknown) => (v == null || v === "" ? NaN : Number(v));
  const per100g: Per100g = { protein: n(input.per100g?.protein), carbs: n(input.per100g?.carbs), fat: n(input.per100g?.fat), kcal: n(input.per100g?.kcal), fibre: null };
  const name = String(input.name ?? "").trim().slice(0, 80);
  const sourceRef = String(input.sourceRef ?? "").trim().slice(0, 120);
  const probs = labelFoodProblems({ name, sourceRef, per100g });
  if (probs.length) return { ok: false, error: probs[0]! };
  const id = uuid();
  await asUser(coach, (c) => c.query(
    "insert into food (id, coach_id, name, food_group, per_100g_kcal, protein_g, carbs_g, fat_g, source, source_ref) values ($1,$2,$3,$4,$5,$6,$7,$8,'label',$9)",
    [id, coach.userId, name, group, per100g.kcal, per100g.protein, per100g.carbs, per100g.fat, sourceRef]));
  return { ok: true, id };
}

/* ------------------------------ the client ------------------------------ */

export interface MyMealPlan { plan: { version: number; body: MealPlanBody } | null; foods: Food[]; targets: DayTypeTarget[]; swaps: Record<string, MealItem> }

export async function myMealPlan(who: Who & { clientId: string }): Promise<MyMealPlan> {
  return asUser(who, async (c) => {
    const pub = await version(c, who.clientId, "published");
    const body = pub ? await readBody(c, pub.id, pub.note) : null;
    return {
      plan: pub && body ? { version: pub.version, body } : null,
      foods: await foods(c),
      targets: await dayTargets(who, c, who.clientId),
      swaps: body ? await swapsFor(c, who.clientId, body) : {},
    };
  });
}

/**
 * Swap one item for another food in the same group, or back to Rhys's (foodId null). The grams are
 * worked out here from Rhys's item, the same way the phone shows them.
 */
export async function setMealSwap(who: Who & { clientId: string }, mealId: string, position: number, foodId: string | null): Promise<Result> {
  if (!isUuid(mealId) || !Number.isInteger(position) || position < 0) return { ok: false, error: "That meal's changed. Pull down to refresh." };
  return asUser(who, async (c) => {
    const item = await one<{ food_id: string; grams: number }>(c, `
      select i.food_id, i.grams::float8 grams from meal_item i join meal m on m.id = i.meal_id join meal_plan_version v on v.id = m.meal_plan_version_id
       where i.meal_id = $1 and i.position = $2 and v.status = 'published' and v.client_id = $3`, [mealId, position, who.clientId]);
    if (!item) return { ok: false as const, error: "That meal's changed. Pull down to refresh." };
    if (!foodId || foodId === item.food_id) {
      await c.query("delete from meal_swap where client_id = $1 and meal_id = $2 and position = $3", [who.clientId, mealId, position]);
      return { ok: true as const };
    }
    if (!isUuid(foodId)) return { ok: false as const, error: "Pick one of the swaps." };
    const index = Object.fromEntries((await foods(c)).map((f) => [f.id, f]));
    const opt = foodSwaps({ foodId: item.food_id, grams: item.grams }, index).find((o) => o.food.id === foodId);
    if (!opt) return { ok: false as const, error: "That one's not a like-for-like swap." };
    await c.query(`insert into meal_swap (client_id, meal_id, position, food_id, grams) values ($1, $2, $3, $4, $5)
      on conflict (client_id, meal_id, position) do update set food_id = excluded.food_id, grams = excluded.grams, created_at = now()`,
      [who.clientId, mealId, position, foodId, opt.grams]);
    return { ok: true as const };
  });
}

/** For the Food tab: is there a plan to link to? */
export async function hasMealPlan(who: Who & { clientId: string }): Promise<boolean> {
  return asUser(who, async (c) => !!(await one(c, "select 1 from meal_plan_version where client_id = $1 and status = 'published'", [who.clientId])));
}
