"use server";

import { getSession } from "../auth";
import { isLive } from "../env";
import { savePref, type SaveResult } from "../live/prefs";
import type { Accent, ThemeChoice } from "@/lib/accents";

/**
 * Save this person's colour and/or light/dark choice. Either role, their own row only (RLS).
 * No revalidate: the page has already switched colour on the phone; the next full load reads it
 * from here.
 */
export async function savePrefAction(input: unknown): Promise<SaveResult> {
  if (!isLive()) return { ok: false, error: "live mode only" };
  const s = await getSession();
  if (!s) return { ok: false, error: "You've been signed out. Sign in and try again." };
  // savePref checks the shape: an accent from the list and/or a theme, nothing else
  return savePref({ userId: s.userId, role: s.role }, input as { accent?: Accent; theme?: ThemeChoice });
}
