import "server-only";
import { asUser, one } from "../db";
import type { ClientWho } from "./client";
import { londonDate } from "../env";

/**
 * "Complete the day" for food: the client says today's food is all in. It only ever marks today,
 * needs something logged (Postgres checks both), and can be undone the same day. It never judges
 * what was eaten.
 */
export async function foodDayComplete(who: ClientWho): Promise<boolean> {
  return asUser(who, async (c) => !!(await one(c, "select 1 from food_day_done where day = $1", [londonDate()])));
}

export async function setFoodDayComplete(who: ClientWho, done: boolean): Promise<{ ok: true } | { ok: false; error: string }> {
  const today = londonDate();
  try {
    await asUser(who, async (c) => {
      if (done) await c.query("insert into food_day_done (client_id, day) values ($1, $2) on conflict do nothing", [who.clientId, today]);
      else await c.query("delete from food_day_done where client_id = $1 and day = $2", [who.clientId, today]);
    });
    return { ok: true };
  } catch (e) {
    if (/nothing logged/.test(String((e as Error)?.message))) return { ok: false, error: "Add what you've eaten first, then complete the day." };
    return { ok: false, error: "Couldn't save that. Try again." };
  }
}
