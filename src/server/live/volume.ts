import "server-only";
import { all, asUser, type Who } from "../db";
import { isUuid } from "../crypto";
import { londonDate } from "../env";
import type { Muscle } from "@/domain/training/swaps";
import { DEFAULT_RANGE, MUSCLES, rangeProblem, type MuscleInfo, type VolumeRange, type VolumeRanges } from "@/domain/training/muscle-sets";

/**
 * Weekly sets per muscle, for Rhys only. The ranges are his (volume_range, coach-only policy).
 * Logged weeks are worked out fresh from what a client logged, never stored.
 */

type Row = { muscle: string; red_below: number; green_min: number; green_max: number; red_above: number; must_train: boolean };
const toRange = (r: Row): VolumeRange => ({ redBelow: r.red_below, greenMin: r.green_min, greenMax: r.green_max, redAbove: r.red_above, mustTrain: r.must_train });

export async function loadRanges(coach: Who): Promise<VolumeRanges> {
  return asUser(coach, async (c) => {
    const rows = await all<Row>(c, "select muscle, red_below, green_min, green_max, red_above, must_train from volume_range");
    const all_ = rows.find((r) => r.muscle === "*");
    const muscles: VolumeRanges["muscles"] = {};
    for (const r of rows) if (r.muscle !== "*" && MUSCLES.includes(r.muscle as Muscle)) muscles[r.muscle as Muscle] = toRange(r);
    return { all: all_ ? toRange(all_) : DEFAULT_RANGE, muscles };
  });
}

/** Saves the default and every override in one go; a muscle left out goes back to the default. */
export async function saveRanges(coach: Who, next: VolumeRanges): Promise<{ ok: true } | { ok: false; error: string }> {
  if (coach.role !== "coach") return { ok: false, error: "Only Rhys can change these." };
  if (!next || typeof next !== "object" || !next.all || typeof next.muscles !== "object") return { ok: false, error: "Those ranges don't look right." };
  const entries: [string, VolumeRange][] = [["*", next.all], ...Object.entries(next.muscles ?? {}).filter(([m]) => MUSCLES.includes(m as Muscle)) as [string, VolumeRange][]];
  for (const [m, r] of entries) {
    const bad = rangeProblem(r);
    if (bad) return { ok: false, error: m === "*" ? bad : `${m.replace("_", " ")}: ${bad}` };
  }
  return asUser(coach, async (c) => {
    await c.query("delete from volume_range");
    for (const [m, r] of entries) {
      await c.query("insert into volume_range (coach_id, muscle, red_below, green_min, green_max, red_above, must_train) values ($1,$2,$3,$4,$5,$6,$7)",
        [coach.userId, m, r.redBelow, r.greenMin, r.greenMax, r.redAbove, !!r.mustTrain]);
    }
    return { ok: true as const };
  });
}

/** Which muscles each exercise in Rhys's library works, for counting sets. */
export async function muscleMap(coach: Who): Promise<Record<string, MuscleInfo>> {
  return asUser(coach, async (c) => {
    const rows = await all<{ id: string; primary: Muscle[]; secondary: Muscle[] }>(c, `select id, primary_muscles "primary", coalesce(secondary_muscles, '{}') secondary from exercise`);
    return Object.fromEntries(rows.map((r) => [r.id, { primary: r.primary ?? [], secondary: r.secondary ?? [] }]));
  });
}

/**
 * A client's last 4 full weeks (Monday to Sunday, London), as done sets by the exercise they
 * actually did. Warm-ups and sets not ticked off are left out; the muscle sums happen in the domain.
 */
export async function loggedWeeks(coach: Who, clientId: string): Promise<{ weeks: string[]; sets: { week: string; exerciseId: string; n: number }[] }> {
  if (!isUuid(clientId)) return { weeks: [], sets: [] };
  const today = londonDate();
  return asUser(coach, async (c) => {
    const weeks = (await all<{ w: string }>(c, `
      select to_char(date_trunc('week', $1::date)::date - 7 * g, 'YYYY-MM-DD') w from generate_series(4, 1, -1) g`, [today])).map((r) => r.w);
    const sets = await all<{ week: string; exerciseId: string; n: number }>(c, `
      select to_char(date_trunc('week', (s.started_at at time zone 'Europe/London'))::date, 'YYYY-MM-DD') week, l.exercise_id "exerciseId", count(*)::int n
        from logged_set l join workout_session s on s.id = l.session_id
       where l.client_id = $1 and s.status = 'finished' and l.completed_at is not null and l.type <> 'warmup'
         and (s.started_at at time zone 'Europe/London')::date >= $2::date and (s.started_at at time zone 'Europe/London')::date < date_trunc('week', $3::date)::date
       group by 1, 2`, [clientId, weeks[0], today]);
    return { weeks, sets };
  });
}
