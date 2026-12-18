import "server-only";
import { unstable_rethrow } from "next/navigation";
import { asUser, one, type Who } from "../db";
import { getSession } from "../auth";
import { isLive } from "../env";
import { DEFAULT_ACCENT, DEFAULT_PREF, isAccent, isThemeChoice, prefProblem, type Accent, type Pref, type ThemeChoice } from "@/lib/accents";

/**
 * Colour and light/dark, per person (user_pref). RLS lets each person read and write only their
 * own row; Rhys can't read a client's. No row means they haven't picked yet.
 */

export async function myPref(who: Who): Promise<Pref | null> {
  const r = await asUser(who, (c) => one<{ accent: string; theme: string }>(c, "select accent, theme from user_pref where user_id = $1", [who.userId]));
  if (!r) return null;
  return { accent: isAccent(r.accent) ? r.accent : DEFAULT_ACCENT, theme: isThemeChoice(r.theme) ? r.theme : "system" };
}

export type SaveResult = { ok: true; pref: Pref } | { ok: false; error: string };

/** Save either part, or both. The first save makes the row (the other part keeps its default). */
export async function savePref(who: Who, input: { accent?: Accent; theme?: ThemeChoice }): Promise<SaveResult> {
  const problem = prefProblem(input);
  if (problem) return { ok: false, error: problem };
  const r = await asUser(who, (c) => one<{ accent: Accent; theme: ThemeChoice }>(c, `
    insert into user_pref (user_id, accent, theme) values ($1, coalesce($2, $4::text), coalesce($3, 'system'))
    on conflict (user_id) do update set accent = coalesce($2, user_pref.accent), theme = coalesce($3, user_pref.theme), updated_at = now()
    returning accent, theme`, [who.userId, input.accent ?? null, input.theme ?? null, DEFAULT_ACCENT]));
  if (!r) return { ok: false, error: "That didn't save. Try again." };
  return { ok: true, pref: r };
}

/**
 * For the root layout: the signed-in person's choice, so <html> has the right colour on the first
 * paint. Null in the demo, when nobody's signed in, or if the database can't be reached (the page
 * then shows the default rather than failing).
 */
export async function prefForPage(): Promise<Pref | null> {
  if (!isLive()) return null;
  try {
    const s = await getSession();
    if (!s) return null;
    return (await myPref(s)) ?? DEFAULT_PREF;
  } catch (e) {
    unstable_rethrow(e); // a request-time API during a static build is Next's to handle
    return null;
  }
}
