/**
 * Copying one tier's check-in or habits to other tiers.
 *
 * A copy only ever lands in each tier's draft, so nothing reaches a client until Rhys publishes
 * it (one tier at a time, or all of them at once). Question and habit ids are copied as they
 * are, so answers and ticks keep lining up wherever the same question or habit is kept.
 */
import {
  checkinProblems, clientsInTier, diffCheckin, diffHabits, EMPTY_CHECKIN, habitProblems, publishCheckin, publishHabits, PublishError,
  setCheckinDraft, setHabitsDraft, working, type CheckinTemplate, type CoachSetup, type Diff, type HabitDef,
} from "./plans";

export type PlanKind = "checkin" | "habits";

export interface CopyRow {
  tierId: string;
  name: string;
  clients: number;
  /** "same": already the same as what's being copied, so nothing changes */
  change: "same" | "changes";
  /** against what the tier has now (its draft, or what's live) */
  diff: Diff;
}

const bodyOf = (setup: CoachSetup, kind: PlanKind, tierId: string): CheckinTemplate | HabitDef[] => {
  const plan = setup.plans[tierId]!;
  return kind === "checkin" ? working(plan.checkin, EMPTY_CHECKIN) : working(plan.habits, [] as HabitDef[]);
};

/** What copying from one tier would change in each of the others. */
export function copyPreview(setup: CoachSetup, kind: PlanKind, fromTier: string, toTiers: string[]): CopyRow[] {
  const source = bodyOf(setup, kind, fromTier);
  return setup.tiers
    .filter((t) => t.id !== fromTier && toTiers.includes(t.id) && setup.plans[t.id])
    .map((t) => {
      const now = bodyOf(setup, kind, t.id);
      const diff = kind === "checkin" ? diffCheckin(now as CheckinTemplate, source as CheckinTemplate) : diffHabits(now as HabitDef[], source as HabitDef[]);
      return { tierId: t.id, name: t.name, clients: clientsInTier(setup, t.id).length, change: JSON.stringify(now) === JSON.stringify(source) ? "same" : "changes", diff };
    });
}

/** Puts a copy of one tier's check-in or habits into each other tier's draft. Nothing is published. */
export function copyToTiers(setup: CoachSetup, kind: PlanKind, fromTier: string, toTiers: string[]): CoachSetup {
  const source = bodyOf(setup, kind, fromTier);
  let out = setup;
  for (const id of toTiers) {
    if (id === fromTier || !out.plans[id]) continue;
    out = kind === "checkin" ? setCheckinDraft(out, id, structuredClone(source as CheckinTemplate)) : setHabitsDraft(out, id, structuredClone(source as HabitDef[]));
  }
  return out;
}

/** Publishes the drafts of the given tiers. A tier with problems is left as a draft and named. */
export function publishTiers(setup: CoachSetup, kind: PlanKind, tierIds: string[], now: string): { setup: CoachSetup; published: string[]; skipped: { tierId: string; problem: string }[] } {
  let out = setup;
  const published: string[] = [];
  const skipped: { tierId: string; problem: string }[] = [];
  for (const id of tierIds) {
    const plan = out.plans[id];
    const draft = kind === "checkin" ? plan?.checkin.draft : plan?.habits.draft;
    if (!plan || !draft) continue;
    try {
      out = kind === "checkin" ? publishCheckin(out, id, now) : publishHabits(out, id, now);
      published.push(id);
    } catch (e) {
      if (!(e instanceof PublishError)) throw e;
      skipped.push({ tierId: id, problem: e.problems[0]! });
    }
  }
  return { setup: out, published, skipped };
}

/** Problems with what's being copied, so Rhys sorts them once rather than in every tier. */
export const copyProblems = (setup: CoachSetup, kind: PlanKind, fromTier: string): string[] => {
  const b = bodyOf(setup, kind, fromTier);
  return kind === "checkin" ? checkinProblems(b as CheckinTemplate) : habitProblems(b as HabitDef[]);
};

/** Ids in a check-in or habit list: what a client's own changes can point at. */
export const idsOf = (kind: PlanKind, body: CheckinTemplate | HabitDef[]): string[] =>
  kind === "checkin" ? (body as CheckinTemplate).sections.flatMap((s) => s.questions.map((q) => q.id)) : (body as HabitDef[]).map((h) => h.id);
