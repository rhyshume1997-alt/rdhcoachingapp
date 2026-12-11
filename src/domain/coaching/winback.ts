import { countsForLifts, quote, type ReviewSet, type SetQuote } from "./checkin-insights";
import { addDays } from "./roadmap";
import { daysBetween } from "./radar";
import { estimateOneRepMax } from "../training/records";

/**
 * Past clients Rhys might want to say hello to: archived, ended (gave notice and the period's
 * over), or paused for PAUSED_DAYS or more. Worked out fresh each time. Only what Rhys does is
 * kept: when he last got in touch (with a short note) and "Not now" (hidden for HIDE_DAYS).
 * Nothing is ever sent for him, and the client never sees any of it.
 *
 * Their wins quote real logged sets from while they were coached: the best working set of an
 * exercise in its first two weeks against the best one later. Never bodyweight or food.
 */

export const PAUSED_DAYS = 30;
export const HIDE_DAYS = 60;
export const MAX_WINS = 2;
export const NOTE_MAX = 140;
/** a lift's "before" is its first two weeks; "after" needs to be at least this long after it started */
const EARLY_DAYS = 14;
const LATER_DAYS = 21;

export interface PastFacts {
  id: string;
  name: string;
  status: string;
  /** London dates; null when it doesn't apply */
  archivedOn: string | null;
  pausedOn: string | null;
  /** the end of their paid period, once it's passed, after they gave notice */
  endedOn: string | null;
  startOn: string;
  sets: ReviewSet[];
  lastContact: { on: string; note: string | null } | null;
  hiddenUntil: string | null;
}

export interface LiftJump { exerciseId: string; name: string; was: SetQuote; now: SetQuote; pct: number }
export interface PastRow {
  /** Rhys's label for them: the full name from an import, else the first name (name stays the first name) */
  fullName?: string;
  clientId: string;
  name: string;
  why: "archived" | "ended" | "paused";
  stoppedOn: string;
  /** "8 months" */
  with: string;
  wins: LiftJump[];
  lastContact: PastFacts["lastContact"];
}

/** When and why they stopped, or null if they're not a past client (yet). */
export function stopped(f: Pick<PastFacts, "status" | "archivedOn" | "pausedOn" | "endedOn">, today: string): { why: PastRow["why"]; on: string } | null {
  if (f.status === "archived" && f.archivedOn) return { why: "archived", on: f.archivedOn };
  if (f.endedOn && f.endedOn < today) return { why: "ended", on: f.endedOn };
  if (f.status === "paused" && f.pausedOn && daysBetween(f.pausedOn, today) >= PAUSED_DAYS) return { why: "paused", on: f.pausedOn };
  return null;
}

/** "3 weeks", "5 months", "1 year and 2 months". Rounded down. */
export function howLong(from: string, to: string): string {
  const days = Math.max(0, daysBetween(from, to));
  if (days < 7) return days === 1 ? "1 day" : `${days} days`;
  if (days < 63) { const w = Math.floor(days / 7); return w === 1 ? "1 week" : `${w} weeks`; }
  const months = Math.floor(days / 30.44);
  if (months < 12) return `${months} months`;
  const y = Math.floor(months / 12), m = months % 12;
  return `${y} year${y === 1 ? "" : "s"}${m ? ` and ${m} month${m === 1 ? "" : "s"}` : ""}`;
}

/** Their biggest lift jumps while coached, quoting the real sets. */
export function liftJumps(sets: ReviewSet[], until: string, n = MAX_WINS): LiftJump[] {
  const byEx = new Map<string, ReviewSet[]>();
  for (const s of sets) {
    if (s.day > until || !countsForLifts(s.type) || !(s.loadKg! > 0) || !(s.reps! >= 1) || s.reps! > 12) continue;
    (byEx.get(s.exerciseId) ?? byEx.set(s.exerciseId, []).get(s.exerciseId)!).push(s);
  }
  const out: LiftJump[] = [];
  for (const [id, xs] of byEx) {
    const first = xs.reduce((m, s) => (s.day < m ? s.day : m), xs[0]!.day);
    const best = (ys: ReviewSet[]) => ys.reduce<{ s: ReviewSet; e: number } | null>((b, s) => {
      const e = estimateOneRepMax(s.loadKg!, s.reps!);
      return !b || e > b.e ? { s, e } : b;
    }, null);
    const early = best(xs.filter((s) => s.day < addDays(first, EARLY_DAYS)));
    const later = best(xs.filter((s) => s.day >= addDays(first, LATER_DAYS)));
    if (!early || !later || !(later.e > early.e + 1e-9)) continue;
    out.push({
      exerciseId: id, name: later.s.name,
      was: { loadKg: early.s.loadKg!, reps: early.s.reps!, day: early.s.day },
      now: { loadKg: later.s.loadKg!, reps: later.s.reps!, day: later.s.day },
      pct: Math.round(((later.e - early.e) / early.e) * 1000) / 10,
    });
  }
  return out.sort((a, b) => b.pct - a.pct || a.name.localeCompare(b.name)).slice(0, n);
}

export const jumpText = (j: LiftJump) => `${j.name}: ${quote(j.was)} to ${quote(j.now)}`;

/** Most recently stopped first. "Not now" hides someone until the day after hiddenUntil. */
export function winBackList(clients: PastFacts[], today: string): PastRow[] {
  const out: PastRow[] = [];
  for (const f of clients) {
    const s = stopped(f, today);
    if (!s || (f.hiddenUntil && f.hiddenUntil >= today)) continue;
    out.push({ clientId: f.id, name: f.name, why: s.why, stoppedOn: s.on, with: howLong(f.startOn, s.on), wins: liftJumps(f.sets, s.on), lastContact: f.lastContact });
  }
  return out.sort((a, b) => b.stoppedOn.localeCompare(a.stoppedOn) || a.name.localeCompare(b.name));
}

export const hideUntil = (today: string) => addDays(today, HIDE_DAYS - 1);

/**
 * A hello Rhys can change in WhatsApp before it goes. No numbers, weights or anything about their
 * health. wa.me with no number (the app doesn't keep clients' phone numbers): WhatsApp asks who.
 */
export function winBackStarter(name: string): string {
  const first = name.trim().split(/\s+/)[0] || name;
  return `Hi ${first}, it's Rhys. Hope you're keeping well. Fancy a catch-up about getting going again? No pressure either way.`;
}
export const winBackLink = (name: string, phone?: string | null) =>
  `https://wa.me/${phone && /^\d{10,15}$/.test(phone) ? phone : ""}?text=${encodeURIComponent(winBackStarter(name))}`;
