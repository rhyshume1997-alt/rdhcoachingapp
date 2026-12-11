import "server-only";
import { asUser, one, type Who } from "../db";
import { sha256, uuid } from "../crypto";
import { londonDate } from "../env";
import { MAX_SHOWS, startsByItself, visitKey, type WalkState } from "@/domain/coaching/walkthrough";

/**
 * The first-login walkthrough (table `walkthrough`, one row per person, their own only under RLS).
 * The rule is in src/domain/coaching/walkthrough.ts. A visit is keyed on a hash of a hash of the
 * sign-in token (never the token or its stored hash) and the London date.
 */

/** this sign-in on this day */
export const visitFor = (tokenHash: Buffer, day = londonDate()) => visitKey(sha256(tokenHash).toString("hex"), day);

export async function walkState(who: Who): Promise<WalkState | null> {
  const r = await asUser(who, (c) => one<{ shows: number; last_visit: string | null; ended: "done" | "skipped" | null }>(c,
    "select shows, last_visit, ended from walkthrough where user_id = $1", [who.userId]));
  return r ? { shows: r.shows, lastVisit: r.last_visit, ended: r.ended } : null;
}

/** Has the client's coach switched the walkthrough off? Always false for Rhys. */
export async function tourOff(who: Who): Promise<boolean> {
  if (who.role !== "client") return false;
  const r = await asUser(who, (c) => one<{ off: boolean }>(c, "select my_tour_off() off"));
  return !!r?.off;
}

/** Read only (safe for a page render or a prefetch): should it start by itself on this visit? */
export async function startsNow(who: Who, tokenHash: Buffer): Promise<boolean> {
  const [state, off] = await Promise.all([walkState(who), tourOff(who)]);
  return startsByItself(state, visitFor(tokenHash), off);
}

/**
 * It started by itself on this visit: count the visit (once). Does nothing once it's ended or it
 * has already started on two other visits, so it can't be pushed past the limit.
 */
export async function markShown(who: Who, tokenHash: Buffer): Promise<void> {
  const visit = visitFor(tokenHash);
  await asUser(who, (c) => c.query(`
    insert into walkthrough (user_id, shows, last_visit) values ($1, 1, $2)
    on conflict (user_id) do update
       set shows = case when walkthrough.last_visit = $2 then walkthrough.shows else walkthrough.shows + 1 end,
           last_visit = $2, updated_at = now()
     where walkthrough.ended is null and (walkthrough.last_visit = $2 or walkthrough.shows < $3)`, [who.userId, visit, MAX_SHOWS]));
}

/** Done or Skip: it doesn't start by itself again. A replay's Done or Skip lands here too. */
export async function endWalk(who: Who, how: "done" | "skipped"): Promise<void> {
  if (how !== "done" && how !== "skipped") return;
  await asUser(who, (c) => c.query(`
    insert into walkthrough (user_id, shows, ended, ended_at) values ($1, 0, $2, now())
    on conflict (user_id) do update set ended = $2, ended_at = now(), updated_at = now()`, [who.userId, how]));
}

/* ------------------------------ Rhys: on or off for clients ------------------------------ */

/** On unless Rhys has switched the 'tour' step off. */
export async function clientTourOn(coach: Who): Promise<boolean> {
  if (coach.role !== "coach") return false;
  const r = await asUser(coach, (c) => one<{ enabled: boolean }>(c, "select enabled from onboarding_step where kind = 'tour' and coach_id = $1", [coach.userId]));
  return r ? r.enabled : true;
}

export async function setClientTour(coach: Who, on: boolean): Promise<{ ok: true } | { ok: false; error: string }> {
  if (coach.role !== "coach") return { ok: false, error: "Only Rhys can change this." };
  return asUser(coach, async (c) => {
    const upd = await c.query("update onboarding_step set enabled = $1 where kind = 'tour' and coach_id = $2", [!!on, coach.userId]);
    if (!upd.rowCount) {
      const pos = (await one<{ p: number }>(c, "select coalesce(max(position), 0) + 1 p from onboarding_step where coach_id = $1", [coach.userId]))!.p;
      await c.query("insert into onboarding_step (id, coach_id, position, kind, title, body, enabled) values ($1,$2,$3,'tour','Look round the app','',$4)",
        [uuid(), coach.userId, pos, !!on]);
    }
    return { ok: true as const };
  });
}
