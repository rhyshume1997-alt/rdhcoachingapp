/**
 * Tiers, check-in questions and daily habits.
 *
 * Rhys writes these, not the app. Each tier has one check-in template and one habit plan.
 * Both are versioned: Rhys edits a draft, then publishes it. Clients always get the
 * published version, and a check-in keeps the version it was started on, so old answers
 * still make sense after the questions change.
 */

export type QuestionKind = "number" | "scale" | "choice" | "text";

/** Numbers the app already knows, so the client only has to check them. */
export type PrefillSource = "weight_avg" | "steps_avg";

export interface Question {
  id: string;
  kind: QuestionKind;
  label: string;
  help?: string;
  required: boolean;
  unit?: string; // number
  prefillFrom?: PrefillSource; // number
  low?: string; // scale, label under 1
  high?: string; // scale, label under 10
  options?: string[]; // choice
  placeholder?: string; // text
}

export interface CheckinSection {
  id: string;
  title: string;
  intro?: string;
  questions: Question[];
}

export interface PhotoSlot { id: string; label: string }

export interface CheckinTemplate {
  title: string;
  /** 1 = Monday ... 7 = Sunday */
  dueDay: number;
  sections: CheckinSection[];
  photos: { slots: PhotoSlot[]; extras: number };
}

/** tick: done or not. target: a number to hit (steps). log: a number to write down, no target (a weigh-in). */
export type HabitKind = "tick" | "target" | "log";

export interface HabitDef {
  id: string;
  label: string;
  detail?: string;
  kind: HabitKind;
  target?: number; // target habits
  unit?: string; // target and log habits, e.g. "steps", "L", "kg"
  /** 1 = Monday ... 7 = Sunday. Empty means every day. */
  days: number[];
}

export interface Published<T> { version: number; publishedAt: string; body: T }

export interface Versioned<T> {
  published: Published<T> | null;
  /** Unpublished edits. Null when the draft matches what's published. */
  draft: T | null;
}

export interface Tier {
  id: string;
  name: string;
  blurb: string;
}

/**
 * A tier's daily questions: a short flat list (sleep 1 to 10, mood, one thing that went well)
 * answered on Today. Versioned like the check-in. See daily-questions.ts.
 */
export interface DailyQuestions {
  questions: Question[];
}

export interface TierPlan {
  checkin: Versioned<CheckinTemplate>;
  habits: Versioned<HabitDef[]>;
  /** missing on setups saved before daily questions existed: read it through dailyOf() */
  daily?: Versioned<DailyQuestions>;
}

export const NO_DAILY: Versioned<DailyQuestions> = { published: null, draft: null };
/** A tier's daily questions, or none (older saved setups have no daily part). */
export const dailyOf = (plan: TierPlan | undefined): Versioned<DailyQuestions> => plan?.daily ?? NO_DAILY;

export interface CoachSetup {
  tiers: Tier[];
  plans: Record<string, TierPlan>;
  /** client id -> tier id */
  clientTier: Record<string, string>;
}

export const DAY_SHORT = ["M", "T", "W", "T", "F", "S", "S"] as const;
export const DAY_LONG = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;
export const MAX_QUESTIONS = 40;
export const MAX_HABITS = 12;

/* ------------------------------ editing helpers ------------------------------ */

export function newId(prefix: string): string {
  const r = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${r}`;
}

export function blankQuestion(kind: QuestionKind): Question {
  const base = { id: newId("q"), kind, label: "", required: false };
  switch (kind) {
    case "number": return { ...base, unit: "" };
    case "scale": return { ...base, low: "", high: "" };
    case "choice": return { ...base, options: ["", ""] };
    case "text": return { ...base, placeholder: "" };
  }
}

/** Switching type keeps the wording and drops fields the new type doesn't use. */
export function changeKind(q: Question, kind: QuestionKind): Question {
  const fresh = blankQuestion(kind);
  return { ...fresh, id: q.id, label: q.label, help: q.help, required: q.required };
}

export function blankHabit(): HabitDef {
  return { id: newId("h"), label: "", kind: "tick", days: [] };
}

export function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length || from === to) return list;
  const next = [...list];
  const [it] = next.splice(from, 1);
  next.splice(to, 0, it!);
  return next;
}

/** The version Rhys is editing: the draft if there is one, otherwise a copy of what's live. */
export function working<T>(v: Versioned<T>, empty: T): T {
  return v.draft ?? v.published?.body ?? empty;
}

export const EMPTY_CHECKIN: CheckinTemplate = { title: "Weekly check-in", dueDay: 7, sections: [], photos: { slots: [], extras: 0 } };

/* ------------------------------ validation ------------------------------ */

export function checkinProblems(t: CheckinTemplate): string[] {
  const out: string[] = [];
  const qs = t.sections.flatMap((s) => s.questions);
  if (!t.title.trim()) out.push("The check-in needs a name.");
  if (qs.length === 0) out.push("Add at least one question.");
  if (qs.length > MAX_QUESTIONS) out.push(`Keep it to ${MAX_QUESTIONS} questions or fewer.`);
  if (t.dueDay < 1 || t.dueDay > 7) out.push("Pick the day it's due.");
  t.sections.forEach((s, si) => {
    if (!s.title.trim()) out.push(`Section ${si + 1} needs a title.`);
    if (s.questions.length === 0) out.push(`"${s.title || `Section ${si + 1}`}" has no questions. Add one or delete the section.`);
  });
  qs.forEach((q, i) => {
    const name = q.label.trim() ? `"${q.label.trim()}"` : `Question ${i + 1}`;
    if (!q.label.trim()) out.push(`${name} has no wording.`);
    if (q.kind === "choice") {
      const opts = (q.options ?? []).map((o) => o.trim()).filter(Boolean);
      if (opts.length < 2) out.push(`${name} needs at least two answers to pick from.`);
      if (new Set(opts.map((o) => o.toLowerCase())).size !== opts.length) out.push(`${name} has the same answer twice.`);
    }
    if (q.kind === "number" && !q.unit?.trim()) out.push(`${name} needs a unit (kg, cm, steps).`);
  });
  const ids = qs.map((q) => q.id);
  if (new Set(ids).size !== ids.length) out.push("Two questions share an id. Delete one and add it again.");
  if (t.photos.extras < 0 || t.photos.extras > 12) out.push("Other images has to be between 0 and 12.");
  return out;
}

export function habitProblems(hs: HabitDef[]): string[] {
  const out: string[] = [];
  if (hs.length > MAX_HABITS) out.push(`Keep it to ${MAX_HABITS} habits or fewer. Nobody ticks 20 boxes a day.`);
  hs.forEach((h, i) => {
    const name = h.label.trim() ? `"${h.label.trim()}"` : `Habit ${i + 1}`;
    if (!h.label.trim()) out.push(`${name} has no wording.`);
    if (h.kind === "target" && !(h.target && h.target > 0)) out.push(`${name} needs a target above 0.`);
    if (h.kind === "target" && !h.unit?.trim()) out.push(`${name} needs a unit (steps, L, g).`);
    if (h.kind === "log" && !h.unit?.trim()) out.push(`${name} needs a unit (kg, cm).`);
    if (h.days.some((d) => d < 1 || d > 7)) out.push(`${name} has a day that doesn't exist.`);
  });
  return out;
}

/* ------------------------------ diff + publish ------------------------------ */

export interface Diff { added: string[]; removed: string[]; changed: string[] }

const sameQuestion = (a: Question, b: Question) => JSON.stringify(a) === JSON.stringify(b);

export function diffCheckin(prev: CheckinTemplate | null, next: CheckinTemplate): Diff {
  const before = new Map((prev?.sections ?? []).flatMap((s) => s.questions).map((q) => [q.id, q]));
  const after = new Map(next.sections.flatMap((s) => s.questions).map((q) => [q.id, q]));
  const label = (q: Question) => q.label.trim() || "Untitled question";
  return {
    added: [...after.values()].filter((q) => !before.has(q.id)).map(label),
    removed: [...before.values()].filter((q) => !after.has(q.id)).map(label),
    changed: [...after.values()].filter((q) => before.has(q.id) && !sameQuestion(before.get(q.id)!, q)).map(label),
  };
}

export function diffHabits(prev: HabitDef[] | null, next: HabitDef[]): Diff {
  const before = new Map((prev ?? []).map((h) => [h.id, h]));
  const after = new Map(next.map((h) => [h.id, h]));
  const label = (h: HabitDef) => h.label.trim() || "Untitled habit";
  return {
    added: next.filter((h) => !before.has(h.id)).map(label),
    removed: (prev ?? []).filter((h) => !after.has(h.id)).map(label),
    changed: next.filter((h) => before.has(h.id) && JSON.stringify(before.get(h.id)) !== JSON.stringify(h)).map(label),
  };
}

export const diffIsEmpty = (d: Diff) => d.added.length + d.removed.length + d.changed.length === 0;

/** Strip trailing blanks Rhys left while typing, so clients never see empty options. */
function tidyCheckin(t: CheckinTemplate): CheckinTemplate {
  return {
    ...t,
    title: t.title.trim(),
    sections: t.sections.map((s) => ({
      ...s,
      title: s.title.trim(),
      intro: s.intro?.trim() || undefined,
      questions: s.questions.map((q) => ({
        ...q,
        label: q.label.trim(),
        help: q.help?.trim() || undefined,
        options: q.kind === "choice" ? (q.options ?? []).map((o) => o.trim()).filter(Boolean) : undefined,
      })),
    })),
  };
}

const tidyHabits = (hs: HabitDef[]) => hs.map((h) => ({ ...h, label: h.label.trim(), detail: h.detail?.trim() || undefined, days: [...new Set(h.days)].sort() }));

export class PublishError extends Error {
  constructor(public problems: string[]) { super(problems[0] ?? "Can't publish"); }
}

function bump<T>(v: Versioned<T>, body: T, now: string): Versioned<T> {
  return { published: { version: (v.published?.version ?? 0) + 1, publishedAt: now, body }, draft: null };
}

export function publishCheckin(setup: CoachSetup, tierId: string, now: string): CoachSetup {
  const plan = setup.plans[tierId];
  if (!plan?.checkin.draft) return setup;
  const body = tidyCheckin(plan.checkin.draft);
  const problems = checkinProblems(body);
  if (problems.length) throw new PublishError(problems);
  return { ...setup, plans: { ...setup.plans, [tierId]: { ...plan, checkin: bump(plan.checkin, body, now) } } };
}

export function publishHabits(setup: CoachSetup, tierId: string, now: string): CoachSetup {
  const plan = setup.plans[tierId];
  if (!plan?.habits.draft) return setup;
  const body = tidyHabits(plan.habits.draft);
  const problems = habitProblems(body);
  if (problems.length) throw new PublishError(problems);
  return { ...setup, plans: { ...setup.plans, [tierId]: { ...plan, habits: bump(plan.habits, body, now) } } };
}

export function setCheckinDraft(setup: CoachSetup, tierId: string, draft: CheckinTemplate): CoachSetup {
  const plan = setup.plans[tierId]!;
  const same = plan.checkin.published && JSON.stringify(plan.checkin.published.body) === JSON.stringify(draft);
  return { ...setup, plans: { ...setup.plans, [tierId]: { ...plan, checkin: { ...plan.checkin, draft: same ? null : draft } } } };
}

export function setHabitsDraft(setup: CoachSetup, tierId: string, draft: HabitDef[]): CoachSetup {
  const plan = setup.plans[tierId]!;
  const same = plan.habits.published && JSON.stringify(plan.habits.published.body) === JSON.stringify(draft);
  return { ...setup, plans: { ...setup.plans, [tierId]: { ...plan, habits: { ...plan.habits, draft: same ? null : draft } } } };
}

/* ------------------------------ tiers + clients ------------------------------ */

export function addTier(setup: CoachSetup, name: string, copyFrom?: string): { setup: CoachSetup; tierId: string } {
  const id = newId("tier");
  const src = copyFrom ? setup.plans[copyFrom] : undefined;
  // a copy starts as a draft so Rhys can make it deeper before anyone sees it
  const plan: TierPlan = {
    checkin: { published: null, draft: src ? structuredClone(working(src.checkin, EMPTY_CHECKIN)) : structuredClone(EMPTY_CHECKIN) },
    habits: { published: null, draft: src ? structuredClone(working(src.habits, [])) : [] },
    daily: { published: null, draft: src && (dailyOf(src).draft || dailyOf(src).published) ? structuredClone(working(dailyOf(src), { questions: [] } as DailyQuestions)) : null },
  };
  return { setup: { ...setup, tiers: [...setup.tiers, { id, name: name.trim(), blurb: "" }], plans: { ...setup.plans, [id]: plan } }, tierId: id };
}

export function renameTier(setup: CoachSetup, tierId: string, name: string, blurb?: string): CoachSetup {
  return { ...setup, tiers: setup.tiers.map((t) => (t.id === tierId ? { ...t, name, blurb: blurb ?? t.blurb } : t)) };
}

export function removeTier(setup: CoachSetup, tierId: string): CoachSetup {
  if (Object.values(setup.clientTier).includes(tierId)) throw new Error("Move the clients in this tier first.");
  const plans = { ...setup.plans };
  delete plans[tierId];
  return { ...setup, tiers: setup.tiers.filter((t) => t.id !== tierId), plans };
}

export function assignTier(setup: CoachSetup, clientId: string, tierId: string): CoachSetup {
  if (!setup.tiers.some((t) => t.id === tierId)) throw new Error("No such tier");
  return { ...setup, clientTier: { ...setup.clientTier, [clientId]: tierId } };
}

export const clientsInTier = (setup: CoachSetup, tierId: string) => Object.entries(setup.clientTier).filter(([, t]) => t === tierId).map(([c]) => c);

/* ------------------------------ what the client gets ------------------------------ */

export interface ClientPlan {
  tier: Tier;
  checkin: Published<CheckinTemplate> | null;
  habits: Published<HabitDef[]> | null;
  daily: Published<DailyQuestions> | null;
}

/** Only ever published versions. A draft Rhys is still writing never reaches a client. */
export function planForClient(setup: CoachSetup, clientId: string): ClientPlan | null {
  const tierId = setup.clientTier[clientId];
  const tier = setup.tiers.find((t) => t.id === tierId);
  if (!tier) return null;
  const plan = setup.plans[tier.id];
  return { tier, checkin: plan?.checkin.published ?? null, habits: plan?.habits.published ?? null, daily: dailyOf(plan).published };
}

/** Habits due on a given weekday (1 = Monday). */
export function habitsForDay(hs: HabitDef[], weekday: number): HabitDef[] {
  return hs.filter((h) => h.days.length === 0 || h.days.includes(weekday));
}

/**
 * Whether a typed number ticks a habit off. A target counts once it's reached (going over earns
 * nothing more); a written-down number like a weigh-in counts as soon as there is one, whatever it says.
 * Tick habits have no number. Null means no number, so not done.
 */
export function habitDoneBy(h: HabitDef, value: number | null): boolean {
  if (value == null || !Number.isFinite(value)) return false;
  if (h.kind === "target") return value >= (h.target ?? Infinity);
  return h.kind === "log";
}

export function weekdayOf(isoDate: string): number {
  const d = new Date(`${isoDate}T12:00:00Z`).getUTCDay(); // 0 = Sunday
  return d === 0 ? 7 : d;
}

const plusDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * The due dates a check-in sent today can be for: the next one (today or later), the most recent
 * one (today or earlier), and for a day after that one's due, the one before it (a check-in
 * finished late on the night and sent once the phone was back online). Anything else is refused.
 */
export function checkinDueDates(today: string, dueDay: number): string[] {
  const back = (weekdayOf(today) - dueDay + 7) % 7;
  const prev = plusDays(today, -back);
  const next = back === 0 ? today : plusDays(prev, 7);
  const out = new Set([prev, next]);
  if (back <= 1) out.add(plusDays(prev, -7));
  return [...out].sort();
}

export function daysLabel(days: number[]): string {
  if (days.length === 0 || days.length === 7) return "Every day";
  const s = [...days].sort();
  if (s.join() === "1,2,3,4,5") return "Weekdays";
  if (s.join() === "6,7") return "Weekends";
  return s.map((d) => DAY_LONG[d - 1]!.slice(0, 3)).join(", ");
}

export const questionCount = (t: CheckinTemplate) => t.sections.reduce((n, s) => n + s.questions.length, 0);
export const requiredIds = (t: CheckinTemplate) => t.sections.flatMap((s) => s.questions).filter((q) => q.required).map((q) => q.id);
