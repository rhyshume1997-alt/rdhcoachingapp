/**
 * Habits just for one client, on top of their tier's published habits.
 *
 * Works like a check-in tweak: some of the tier's habits are hidden for this client, some are
 * reworded (label, detail, target, unit; never the id or kind, so old ticks still line up), and
 * some extra ones are added at the end. The client sees one normal habit list.
 */
import { habitProblems, MAX_HABITS, type HabitDef } from "./plans";

export const HABIT_EDITABLE = ["label", "detail", "target", "unit"] as const;
export type HabitEdit = Partial<Pick<HabitDef, (typeof HABIT_EDITABLE)[number]>>;

export interface HabitTweak {
  /** habit ids from the tier this client doesn't get */
  hidden: string[];
  /** habits only this client gets, after the tier's */
  extra: HabitDef[];
  /** the tier's habits reworded for this client, by habit id */
  edits: Record<string, HabitEdit>;
}

export const EMPTY_HABIT_TWEAK: HabitTweak = { hidden: [], extra: [], edits: {} };

const FIELDS_FOR: Record<HabitDef["kind"], readonly (keyof HabitEdit)[]> = {
  tick: ["label", "detail"],
  target: ["label", "detail", "target", "unit"],
  log: ["label", "detail", "unit"],
};

/** A habit with this client's wording on it. Id, kind and days stay the tier's. */
export function applyHabitEdit(h: HabitDef, e: HabitEdit | undefined): HabitDef {
  if (!e) return h;
  const out: HabitDef = { ...h };
  for (const k of FIELDS_FOR[h.kind]) {
    const v = e[k];
    if (v === undefined) continue;
    if (k === "detail") out.detail = (v as string) || undefined;
    else (out as unknown as Record<string, unknown>)[k] = v;
  }
  return out;
}

/**
 * What this client gets: the tier's habits without the hidden ones, reworded, then the extras.
 * Hidden ids that aren't on the tier any more are ignored, and an extra whose id clashes with one
 * of the tier's is left out, so a tick never lands on the wrong habit.
 */
/** Each habit id once, first one wins: a habit can never show twice, and a tick is keyed by id. */
export const uniqueHabits = (hs: HabitDef[]): HabitDef[] => {
  if (new Set(hs.map((h) => h.id)).size === hs.length) return hs;
  const seen = new Set<string>();
  return hs.filter((h) => (seen.has(h.id) ? false : (seen.add(h.id), true)));
};

export function mergeHabits(tier: HabitDef[], t: HabitTweak | null | undefined): HabitDef[] {
  if (!t) return uniqueHabits(tier);
  const hidden = new Set(t.hidden);
  const taken = new Set(tier.map((h) => h.id));
  return uniqueHabits([
    ...tier.filter((h) => !hidden.has(h.id)).map((h) => applyHabitEdit(h, t.edits?.[h.id])),
    ...(t.extra ?? []).filter((h) => !taken.has(h.id)),
  ]);
}

/** Drops hidden ids and edits for habits the tier doesn't have any more. Extras stay. */
export function currentHabitTweak(tier: HabitDef[] | null, t: HabitTweak | null | undefined): HabitTweak {
  if (!t) return EMPTY_HABIT_TWEAK;
  const ids = new Set((tier ?? []).map((h) => h.id));
  return {
    hidden: t.hidden.filter((id) => ids.has(id)),
    extra: t.extra ?? [],
    edits: Object.fromEntries(Object.entries(t.edits ?? {}).filter(([id]) => ids.has(id))),
  };
}

/** How many hidden or reworded habits wouldn't apply to this tier list (they'd be dropped). */
export const staleHabitChanges = (tier: HabitDef[] | null, t: HabitTweak) => {
  const cur = currentHabitTweak(tier, t);
  return t.hidden.length - cur.hidden.length + Object.keys(t.edits ?? {}).length - Object.keys(cur.edits).length;
};

export const isEmptyHabitTweak = (t: HabitTweak) => t.hidden.length === 0 && t.extra.length === 0 && Object.keys(t.edits ?? {}).length === 0;

/** Keeps only the fields that differ from the tier's habit; drops edits for hidden habits. */
export function pruneHabitEdits(tier: HabitDef[] | null, t: HabitTweak): HabitTweak {
  const byId = new Map((tier ?? []).map((h) => [h.id, h]));
  const hidden = new Set(t.hidden);
  const edits: Record<string, HabitEdit> = {};
  for (const [id, e] of Object.entries(t.edits ?? {})) {
    const h = byId.get(id);
    if (!h) { edits[id] = e; continue; } // left in so habitTweakProblems can say so
    if (hidden.has(id)) continue;
    const keep: HabitEdit = {};
    for (const k of FIELDS_FOR[h.kind]) {
      if (e[k] === undefined) continue;
      if (JSON.stringify(e[k] ?? "") !== JSON.stringify(h[k] ?? "")) (keep as Record<string, unknown>)[k] = e[k];
    }
    if (Object.keys(keep).length) edits[id] = keep;
  }
  return { ...t, edits };
}

/**
 * Checks a tweak against the tier's habits: hidden and reworded ids must be the tier's, reworded
 * and extra habits pass the same checks as Rhys's own, extra ids are unique and never one of the
 * tier's, and the client's list stays within MAX_HABITS.
 */
export function habitTweakProblems(tier: HabitDef[] | null, t: HabitTweak, max = MAX_HABITS): string[] {
  const out: string[] = [];
  const base = tier ?? [];
  const byId = new Map(base.map((h) => [h.id, h]));
  if (t.hidden.some((id) => !byId.has(id))) out.push("One of the habits you took away isn't on the tier any more. Reload and try again.");
  if (new Set(t.hidden).size !== t.hidden.length) out.push("A habit is taken away twice.");
  const edited = Object.entries(t.edits ?? {});
  if (edited.some(([id]) => !byId.has(id))) out.push("One of the habits you changed isn't on the tier any more. Reload and try again.");
  const one = (hs: HabitDef[]) => habitProblems(hs).filter((p) => !p.startsWith("Keep it to"));
  out.push(...one(edited.filter(([id]) => byId.has(id)).map(([id, e]) => applyHabitEdit(byId.get(id)!, e))));
  out.push(...one(t.extra));
  const extraIds = t.extra.map((h) => h.id);
  if (new Set(extraIds).size !== extraIds.length) out.push("Two of the extra habits share an id. Delete one and add it again.");
  if (extraIds.some((id) => byId.has(id))) out.push("An extra habit has the same id as one on the tier. Delete it and add it again.");
  const total = base.length - new Set(t.hidden.filter((id) => byId.has(id))).size + t.extra.length;
  if (total > max) out.push(`That's ${total} habits. Keep it to ${max} or fewer.`);
  return out;
}

/* ------------------------------ tidying and shape checks ------------------------------ */

function tidyHabit(h: HabitDef): HabitDef {
  const out: HabitDef = { id: h.id, label: h.label.trim(), kind: h.kind, days: [...new Set(h.days)].sort((a, b) => a - b) };
  if (h.detail?.trim()) out.detail = h.detail.trim();
  if (h.kind === "target") { out.target = Number(h.target) || 0; out.unit = (h.unit ?? "").trim(); }
  if (h.kind === "log") out.unit = (h.unit ?? "").trim();
  return out;
}

function tidyEdit(e: HabitEdit): HabitEdit {
  const out: HabitEdit = {};
  for (const k of HABIT_EDITABLE) {
    const v = e[k];
    if (v === undefined) continue;
    if (k === "target") out.target = Number(v);
    else (out as Record<string, unknown>)[k] = (v as string).trim();
  }
  return out;
}

export function tidyHabitTweak(t: HabitTweak): HabitTweak {
  return {
    hidden: [...new Set(t.hidden)],
    extra: t.extra.map(tidyHabit),
    edits: Object.fromEntries(Object.entries(t.edits ?? {}).map(([id, e]) => [id, tidyEdit(e)])),
  };
}

const str = (v: unknown, max: number) => typeof v === "string" && v.length <= max;
const ID = /^[A-Za-z0-9_-]{1,60}$/;

export function isHabit(h: unknown): h is HabitDef {
  const x = h as HabitDef;
  return !!x && typeof x === "object" && str(x.id, 60) && ID.test(x.id) && str(x.label, 120) && (x.kind === "tick" || x.kind === "target" || x.kind === "log")
    && (x.detail === undefined || str(x.detail, 200)) && (x.unit === undefined || str(x.unit, 20))
    && (x.target === undefined || (typeof x.target === "number" && Number.isFinite(x.target) && x.target >= 0 && x.target <= 10_000_000))
    && Array.isArray(x.days) && x.days.length <= 7 && x.days.every((d) => Number.isInteger(d));
}

/** Only the fields Rhys can change. An id, a kind or days makes it a bad edit. */
export function isHabitEdit(e: unknown): e is HabitEdit {
  if (!e || typeof e !== "object" || Array.isArray(e)) return false;
  return Object.entries(e).every(([k, v]) => {
    if (!(HABIT_EDITABLE as readonly string[]).includes(k)) return false;
    if (k === "target") return typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 10_000_000;
    return str(v, k === "detail" ? 200 : 120);
  });
}

/** Shape only (what came over the wire). The rules are in habitTweakProblems. */
export function isHabitTweak(t: unknown): t is HabitTweak {
  const x = t as HabitTweak;
  return !!x && typeof x === "object" && Array.isArray(x.hidden) && x.hidden.length <= MAX_HABITS && x.hidden.every((h) => str(h, 60))
    && Array.isArray(x.extra) && x.extra.length <= MAX_HABITS && x.extra.every(isHabit)
    && !!x.edits && typeof x.edits === "object" && !Array.isArray(x.edits) && Object.keys(x.edits).length <= MAX_HABITS
    && Object.entries(x.edits).every(([id, e]) => str(id, 60) && isHabitEdit(e));
}
