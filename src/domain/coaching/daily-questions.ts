/**
 * Daily questions: a short list per tier, answered on Today (sleep 1 to 10, mood, what got in the
 * way, one thing that went well, calories). Rhys writes them in Setup, edits a draft and
 * publishes, like the check-in. Clients only get the published list for their own tier.
 *
 * Everything is optional: there's no "must answer", no points, no streak and nothing counts
 * toward consistency. Answers are one row per client per day, for today or yesterday only, and
 * only answers to questions on the version they were given are kept.
 */
import { fitAnswer, questionProblems } from "./client-questions";
import { dailyOf, PublishError, type CoachSetup, type DailyQuestions, type Diff, type Question, type Versioned } from "./plans";

export const MAX_DAILY = 8;
export const EMPTY_DAILY: DailyQuestions = { questions: [] };
/** short answers: one line, not an essay */
export const DAILY_TEXT_MAX = 500;

export type DailyAnswer = string | number;
export type DailyAnswers = Record<string, DailyAnswer>;

/* ------------------------------ checks ------------------------------ */

/** An empty list is fine: publishing one switches daily questions off for that tier. */
export function dailyProblems(b: DailyQuestions): string[] {
  const out: string[] = [];
  const qs = b.questions ?? [];
  if (qs.length > MAX_DAILY) out.push(`Keep it to ${MAX_DAILY} questions or fewer. It's every day, so short wins.`);
  out.push(...questionProblems(qs));
  const ids = qs.map((q) => q.id);
  if (new Set(ids).size !== ids.length) out.push("Two questions share an id. Delete one and add it again.");
  return out;
}

/** The shape the server accepts (before the wording checks), so a bad body never reaches Postgres. */
export function isDailyBody(b: unknown): b is DailyQuestions {
  const d = b as DailyQuestions;
  return !!d && typeof d === "object" && Array.isArray(d.questions) && d.questions.length <= MAX_DAILY
    && d.questions.every((q) => !!q && typeof q.id === "string" && q.id.length > 0 && q.id.length <= 60 && typeof q.label === "string" && ["number", "scale", "choice", "text"].includes(q.kind))
    && JSON.stringify(d).length < 30_000;
}

/** Strips blanks Rhys left while typing. Daily questions are never "must answer", and nothing is filled in for them. */
export function tidyDaily(b: DailyQuestions): DailyQuestions {
  return {
    questions: b.questions.map((q): Question => {
      const help = q.help?.trim();
      const base: Question = { id: q.id, kind: q.kind, label: q.label.trim(), required: false, ...(help ? { help } : {}) };
      switch (q.kind) {
        case "number": return { ...base, unit: (q.unit ?? "").trim() };
        case "scale": return { ...base, low: (q.low ?? "").trim(), high: (q.high ?? "").trim() };
        case "choice": return { ...base, options: (q.options ?? []).map((o) => o.trim()).filter(Boolean) };
        case "text": return q.placeholder?.trim() ? { ...base, placeholder: q.placeholder.trim() } : base;
      }
    }),
  };
}

/* ------------------------------ draft + publish ------------------------------ */

export function diffDaily(prev: DailyQuestions | null, next: DailyQuestions): Diff {
  const before = new Map((prev?.questions ?? []).map((q) => [q.id, q]));
  const after = new Map(next.questions.map((q) => [q.id, q]));
  const label = (q: Question) => q.label.trim() || "Untitled question";
  return {
    added: next.questions.filter((q) => !before.has(q.id)).map(label),
    removed: (prev?.questions ?? []).filter((q) => !after.has(q.id)).map(label),
    changed: next.questions.filter((q) => before.has(q.id) && JSON.stringify(before.get(q.id)) !== JSON.stringify(q)).map(label),
  };
}

const withDaily = (setup: CoachSetup, tierId: string, daily: Versioned<DailyQuestions>): CoachSetup =>
  ({ ...setup, plans: { ...setup.plans, [tierId]: { ...setup.plans[tierId]!, daily } } });

export function setDailyDraft(setup: CoachSetup, tierId: string, draft: DailyQuestions): CoachSetup {
  const v = dailyOf(setup.plans[tierId]);
  const same = v.published ? JSON.stringify(v.published.body) === JSON.stringify(draft) : draft.questions.length === 0;
  return withDaily(setup, tierId, { ...v, draft: same ? null : draft });
}

export function publishDaily(setup: CoachSetup, tierId: string, now: string): CoachSetup {
  const v = dailyOf(setup.plans[tierId]);
  if (!setup.plans[tierId] || !v.draft) return setup;
  const body = tidyDaily(v.draft);
  const problems = dailyProblems(body);
  if (problems.length) throw new PublishError(problems);
  return withDaily(setup, tierId, { published: { version: (v.published?.version ?? 0) + 1, publishedAt: now, body }, draft: null });
}

export function discardDailyDraft(setup: CoachSetup, tierId: string): CoachSetup {
  return withDaily(setup, tierId, { ...dailyOf(setup.plans[tierId]), draft: null });
}

/* ------------------------------ answers ------------------------------ */

/**
 * Keeps only answers to questions on this version that fit their question; anything else is
 * dropped, not refused (the phone may have the list from before Rhys changed it).
 */
export function cleanDaily(b: DailyQuestions, answers: unknown): DailyAnswers {
  const out: DailyAnswers = {};
  if (!answers || typeof answers !== "object" || Array.isArray(answers)) return out;
  const given = answers as Record<string, unknown>;
  for (const q of b.questions) {
    const a = fitAnswer(q, given[q.id]);
    if (a === undefined || a === null) continue;
    if (q.kind === "number" && (typeof a !== "number" || a < 0 || a > 100_000)) continue;
    if (q.kind === "text" && typeof a === "string" && a.length > DAILY_TEXT_MAX) { out[q.id] = a.slice(0, DAILY_TEXT_MAX); continue; }
    out[q.id] = a;
  }
  return out;
}

const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** The days a client can answer for: today and yesterday (London dates). Postgres checks the same. */
export const answerableDays = (today: string): [string, string] => [today, addDays(today, -1)];
export const canAnswerFor = (today: string, day: string) => answerableDays(today).includes(day);

export const answeredCount = (b: DailyQuestions, a: DailyAnswers) => b.questions.filter((q) => a[q.id] !== undefined).length;

/* ------------------------------ Rhys's view ------------------------------ */

export interface DailyRow { day: string; answers: DailyAnswers; questions: Question[] }

export interface DailySeries {
  id: string;
  label: string;
  kind: Question["kind"];
  unit: string;
  /** every day in the window, oldest first, with the answer or null */
  days: { d: string; v: DailyAnswer | null }[];
}

/**
 * The last `n` days of answers, one series per question, oldest day first. A question is named
 * with the newest wording it was asked with (Rhys may have reworded it), and questions that were
 * never answered in the window are left out.
 */
export function dailySeries(rows: DailyRow[], today: string, n = 14): DailySeries[] {
  const days = Array.from({ length: n }, (_, i) => addDays(today, i - n + 1));
  const byDay = new Map(rows.map((r) => [r.day, r]));
  const newestFirst = [...rows].sort((a, b) => b.day.localeCompare(a.day));
  const seen = new Map<string, Question>();
  for (const r of newestFirst) for (const q of r.questions) if (!seen.has(q.id) && r.answers[q.id] !== undefined) seen.set(q.id, q);
  // order: as the newest version that asked it lists them
  const order = newestFirst.flatMap((r) => r.questions.map((q) => q.id));
  const ids = [...seen.keys()].sort((a, b) => order.indexOf(a) - order.indexOf(b));
  return ids.map((id) => {
    const q = seen.get(id)!;
    return {
      id, label: q.label, kind: q.kind, unit: q.kind === "number" ? q.unit ?? "" : "",
      days: days.map((d) => {
        const v = byDay.get(d)?.answers[id];
        return { d, v: v === undefined ? null : v };
      }),
    };
  }).filter((s) => s.days.some((x) => x.v != null));
}
