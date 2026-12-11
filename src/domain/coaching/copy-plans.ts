/**
 * Copying one tier's check-in, habits or daily questions to other tiers.
 *
 * A copy only ever lands in each tier's draft, so nothing reaches a client until Rhys publishes
 * it (one tier at a time, or all of them at once). Question and habit ids are copied as they
 * are, so answers and ticks keep lining up wherever the same question or habit is kept.
 */
import { dailyProblems, diffDaily, EMPTY_DAILY, publishDaily, setDailyDraft } from "./daily-questions";
import {
  checkinProblems, clientsInTier, diffCheckin, diffHabits, EMPTY_CHECKIN, habitProblems, publishCheckin, publishHabits, PublishError,
  dailyOf, setCheckinDraft, setHabitsDraft, working, type CheckinTemplate, type CoachSetup, type DailyQuestions, type Diff, type HabitDef,
} from "./plans";

export type PlanKind = "checkin" | "habits" | "daily";
type Body = CheckinTemplate | HabitDef[] | DailyQuestions;

export interface CopyRow {
  tierId: string;
  name: string;
  clients: number;
  /** "same": already the same as what's being copied, so nothing changes */
  change: "same" | "changes";
  /** against what the tier has now (its draft, or what's live) */
  diff: Diff;
}

export const bodyOf = (setup: CoachSetup, kind: PlanKind, tierId: string): Body => {
  const plan = setup.plans[tierId]!;
  return kind === "checkin" ? working(plan.checkin, EMPTY_CHECKIN) : kind === "habits" ? working(plan.habits, [] as HabitDef[]) : working(dailyOf(plan), EMPTY_DAILY);
};

const diffOf = (kind: PlanKind, now: Body, next: Body): Diff =>
  kind === "checkin" ? diffCheckin(now as CheckinTemplate, next as CheckinTemplate)
    : kind === "habits" ? diffHabits(now as HabitDef[], next as HabitDef[])
      : diffDaily(now as DailyQuestions, next as DailyQuestions);

const setDraft = (setup: CoachSetup, kind: PlanKind, tierId: string, body: Body): CoachSetup =>
  kind === "checkin" ? setCheckinDraft(setup, tierId, structuredClone(body as CheckinTemplate))
    : kind === "habits" ? setHabitsDraft(setup, tierId, structuredClone(body as HabitDef[]))
      : setDailyDraft(setup, tierId, structuredClone(body as DailyQuestions));

const draftOf = (setup: CoachSetup, kind: PlanKind, tierId: string): unknown => {
  const plan = setup.plans[tierId];
  return kind === "checkin" ? plan?.checkin.draft : kind === "habits" ? plan?.habits.draft : plan ? dailyOf(plan).draft : null;
};

const publishOne = (setup: CoachSetup, kind: PlanKind, tierId: string, now: string): CoachSetup =>
  kind === "checkin" ? publishCheckin(setup, tierId, now) : kind === "habits" ? publishHabits(setup, tierId, now) : publishDaily(setup, tierId, now);

/** What copying from one tier would change in each of the others. */
export function copyPreview(setup: CoachSetup, kind: PlanKind, fromTier: string, toTiers: string[]): CopyRow[] {
  const source = bodyOf(setup, kind, fromTier);
  return setup.tiers
    .filter((t) => t.id !== fromTier && toTiers.includes(t.id) && setup.plans[t.id])
    .map((t) => {
      const now = bodyOf(setup, kind, t.id);
      const diff = diffOf(kind, now, source);
      return { tierId: t.id, name: t.name, clients: clientsInTier(setup, t.id).length, change: JSON.stringify(now) === JSON.stringify(source) ? "same" : "changes", diff };
    });
}

/** Puts a copy of one tier's check-in, habits or daily questions into each other tier's draft. Nothing is published. */
export function copyToTiers(setup: CoachSetup, kind: PlanKind, fromTier: string, toTiers: string[]): CoachSetup {
  const source = bodyOf(setup, kind, fromTier);
  let out = setup;
  for (const id of toTiers) {
    if (id === fromTier || !out.plans[id]) continue;
    out = setDraft(out, kind, id, source);
  }
  return out;
}

/** Publishes the drafts of the given tiers. A tier with problems is left as a draft and named. */
export function publishTiers(setup: CoachSetup, kind: PlanKind, tierIds: string[], now: string): { setup: CoachSetup; published: string[]; skipped: { tierId: string; problem: string }[] } {
  let out = setup;
  const published: string[] = [];
  const skipped: { tierId: string; problem: string }[] = [];
  for (const id of tierIds) {
    if (!out.plans[id] || !draftOf(out, kind, id)) continue;
    try {
      out = publishOne(out, kind, id, now);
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
  return kind === "checkin" ? checkinProblems(b as CheckinTemplate) : kind === "habits" ? habitProblems(b as HabitDef[]) : dailyProblems(b as DailyQuestions);
};

/** Ids in a check-in or habit list: what a client's own changes can point at. */
export const idsOf = (kind: PlanKind, body: Body): string[] =>
  kind === "checkin" ? (body as CheckinTemplate).sections.flatMap((s) => s.questions.map((q) => q.id))
    : kind === "habits" ? (body as HabitDef[]).map((h) => h.id) : (body as DailyQuestions).questions.map((q) => q.id);
