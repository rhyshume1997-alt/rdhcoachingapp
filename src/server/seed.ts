import "server-only";
import { DEFAULT_SWAP_RULES, LIBRARY_LIST } from "@/data/starter-library";
import { STARTER_PLANS, STARTER_TIERS } from "@/data/starter-setup";
import type { Tx } from "./db";
import { uuid } from "./crypto";

/**
 * First run only (inside setupFinish, as the login role): Rhys's starting exercise library,
 * swap picks and the six tiers with their starter check-ins and habits. Everything here is
 * Rhys's to change afterwards. No client data.
 */
export async function seedCoach(c: Tx, coachId: string) {
  const ids = new Map<string, string>();
  for (const e of LIBRARY_LIST) {
    const id = uuid();
    ids.set(e.id, id);
    await c.query(
      `insert into exercise (id, coach_id, slug, name, equipment, primary_muscles, secondary_muscles, movement, kit, allowed_techniques,
         loading, default_increment_kg, cues, movement_pattern, is_compound, demo_url, demo_label, bodyweight_fraction, count_both_sides, source)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,'rdh')
       on conflict do nothing`,
      [id, coachId, e.id, e.name, e.equipment, e.primary, e.secondary ?? [], e.movement, e.kit, e.techniques ?? [],
        e.loading, e.incrementKg, e.cues, e.pattern, e.compound, e.demo?.url ?? null, e.demo?.label ?? null, e.bodyweightFraction ?? null, e.countBothSides ?? true],
    );
  }
  for (const [from, rule] of Object.entries(DEFAULT_SWAP_RULES)) {
    const fromId = ids.get(from);
    if (!fromId) continue;
    let pos = 0;
    for (const p of rule.picks) {
      const to = ids.get(p);
      if (to) await c.query("insert into exercise_swap (coach_id, exercise_id, alternative_id, position) values ($1,$2,$3,$4) on conflict do nothing", [coachId, fromId, to, pos++]);
    }
    if (!rule.matches) await c.query("insert into exercise_swap_setting (coach_id, exercise_id, suggest_matches) values ($1,$2,false) on conflict do nothing", [coachId, fromId]);
  }
  let sort = 0;
  for (const t of STARTER_TIERS) {
    const tierId = uuid();
    await c.query("insert into coaching_tier (id, coach_id, name, blurb, sort) values ($1,$2,$3,$4,$5)", [tierId, coachId, t.name, t.blurb, sort++]);
    const plan = STARTER_PLANS[t.id];
    if (!plan) continue;
    if (plan.checkin.published) {
      await c.query("insert into checkin_template_version (id, tier_id, version, status, body, published_at) values ($1,$2,1,'published',$3,now())", [uuid(), tierId, JSON.stringify(plan.checkin.published.body)]);
    }
    if (plan.habits.published) {
      await c.query("insert into habit_plan_version (id, tier_id, version, status, body, published_at) values ($1,$2,1,'published',$3,now())", [uuid(), tierId, JSON.stringify(plan.habits.published.body)]);
    }
  }
}
