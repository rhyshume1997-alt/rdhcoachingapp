/**
 * Questions just for one client, and Rhys's Initial Q&A.
 *
 * A tweak sits on top of a form Rhys has published (a tier's check-in, or the Q&A): it takes some
 * of the form's questions away for this client, rewords some, and adds a section of extra ones at
 * the end. The client gets one normal form with no sign it's been changed for them. Rhys's form
 * stays the single source: a reworded question keeps its id and kind, so answers still line up
 * with the tier's question.
 *
 * The Initial Q&A is one questionnaire per coach, versioned like a check-in (draft, then
 * published). Clients answer it once, and again only if Rhys asks.
 */
import { MAX_QUESTIONS, type CheckinSection, type Question } from "./plans";

export const DEFAULT_EXTRA_TITLE = "A few more";
const KINDS = ["number", "scale", "choice", "text"] as const;

/** What Rhys can reword on one of the form's questions for one client. Never the id or the kind. */
export const EDITABLE = ["label", "help", "options", "low", "high", "unit", "placeholder"] as const;
export type QuestionEdit = Partial<Pick<Question, (typeof EDITABLE)[number]>>;

export interface QuestionTweak {
  /** question ids from Rhys's form this client isn't asked */
  hidden: string[];
  /** questions only this client gets, shown as one section at the end */
  extra: CheckinSection | null;
  /** the form's questions reworded for this client, by question id */
  edits?: Record<string, QuestionEdit>;
}

export const EMPTY_TWEAK: QuestionTweak = { hidden: [], extra: null, edits: {} };

/** Which edit fields a kind of question uses. Others are ignored, so a stale edit can't break it. */
const FIELDS_FOR: Record<Question["kind"], readonly (keyof QuestionEdit)[]> = {
  number: ["label", "help", "unit"],
  scale: ["label", "help", "low", "high"],
  choice: ["label", "help", "options"],
  text: ["label", "help", "placeholder"],
};

/** A question with this client's wording on it. Id, kind, required and prefill stay Rhys's. */
export function applyEdit(q: Question, e: QuestionEdit | undefined): Question {
  if (!e) return q;
  const out: Question = { ...q };
  for (const k of FIELDS_FOR[q.kind]) {
    const v = e[k];
    if (v === undefined) continue;
    if (k === "options") out.options = v as string[];
    else if (k === "help") out.help = (v as string) || undefined;
    else (out as unknown as Record<string, unknown>)[k] = v;
  }
  return out;
}

/** Anything with sections of questions: a check-in template or the Q&A. */
export interface HasSections { sections: CheckinSection[] }

export interface IntakeBody {
  title: string;
  intro?: string;
  sections: CheckinSection[];
}

export const EMPTY_INTAKE: IntakeBody = { title: "Before we start", sections: [] };

export const allQuestions = (f: HasSections) => f.sections.flatMap((s) => s.questions);

/* ------------------------------ the merge ------------------------------ */

/**
 * What this client is asked: Rhys's form without the hidden questions (and without any section
 * that ends up empty), then the extra section. Hidden ids that aren't on the form any more are
 * ignored. An extra question whose id clashes with one on the form is left out, so an answer can
 * never be read against the wrong question.
 */
export function mergeForm<T extends HasSections>(form: T, tweak: QuestionTweak | null | undefined): T {
  if (!tweak) return form;
  const hidden = new Set(tweak.hidden);
  const edits = tweak.edits ?? {};
  const sections = form.sections
    .map((s) => ({ ...s, questions: s.questions.filter((q) => !hidden.has(q.id)).map((q) => applyEdit(q, edits[q.id])) }))
    .filter((s) => s.questions.length > 0);
  const taken = new Set(allQuestions(form).map((q) => q.id));
  const extra = tweak.extra ? { ...tweak.extra, questions: tweak.extra.questions.filter((q) => !taken.has(q.id)) } : null;
  return { ...form, sections: extra && extra.questions.length ? [...sections, extra] : sections };
}

/** Drops hidden ids and edits for questions that aren't on the form any more (Rhys published a new version since). */
export function currentTweak(form: HasSections | null, tweak: QuestionTweak | null | undefined): QuestionTweak {
  if (!tweak) return EMPTY_TWEAK;
  const ids = new Set(form ? allQuestions(form).map((q) => q.id) : []);
  const edits = Object.fromEntries(Object.entries(tweak.edits ?? {}).filter(([id]) => ids.has(id)));
  return { hidden: tweak.hidden.filter((id) => ids.has(id)), extra: tweak.extra, edits };
}

export const isEmptyTweak = (t: QuestionTweak) => t.hidden.length === 0 && !(t.extra && t.extra.questions.length) && Object.keys(t.edits ?? {}).length === 0;

/** Keeps only the fields that differ from Rhys's question, and drops edits that change nothing or are for hidden questions. */
export function pruneEdits(form: HasSections | null, t: QuestionTweak): QuestionTweak {
  const byId = new Map((form ? allQuestions(form) : []).map((q) => [q.id, q]));
  const hidden = new Set(t.hidden);
  const edits: Record<string, QuestionEdit> = {};
  for (const [id, e] of Object.entries(t.edits ?? {})) {
    const q = byId.get(id);
    if (!q) { edits[id] = e; continue; } // left in so tweakProblems can say so
    if (hidden.has(id)) continue;
    const keep: QuestionEdit = {};
    for (const k of FIELDS_FOR[q.kind]) {
      if (e[k] === undefined) continue;
      if (JSON.stringify(e[k] ?? "") !== JSON.stringify(q[k] ?? "")) (keep as Record<string, unknown>)[k] = e[k];
    }
    if (Object.keys(keep).length) edits[id] = keep;
  }
  return { ...t, edits };
}

/* ------------------------------ checks ------------------------------ */

/** Wording, answers and units for each question. The same rules as Rhys's check-in editor. */
export function questionProblems(qs: Question[], offset = 0): string[] {
  const out: string[] = [];
  qs.forEach((q, i) => {
    const name = q.label?.trim() ? `"${q.label.trim()}"` : `Question ${offset + i + 1}`;
    if (!q.label?.trim()) out.push(`${name} has no wording.`);
    if (q.kind === "choice") {
      const opts = (q.options ?? []).map((o) => o.trim()).filter(Boolean);
      if (opts.length < 2) out.push(`${name} needs at least two answers to pick from.`);
      if (new Set(opts.map((o) => o.toLowerCase())).size !== opts.length) out.push(`${name} has the same answer twice.`);
    }
    if (q.kind === "number" && !q.unit?.trim()) out.push(`${name} needs a unit (kg, cm, steps).`);
  });
  return out;
}

/** Problems with the sections themselves: titles, empty ones, ids, how many. */
export function sectionsProblems(sections: CheckinSection[], max = MAX_QUESTIONS): string[] {
  const out: string[] = [];
  const qs = sections.flatMap((s) => s.questions);
  if (qs.length === 0) out.push("Add at least one question.");
  if (qs.length > max) out.push(`Keep it to ${max} questions or fewer.`);
  sections.forEach((s, si) => {
    if (!s.title?.trim()) out.push(`Section ${si + 1} needs a title.`);
    if (s.questions.length === 0) out.push(`"${s.title || `Section ${si + 1}`}" has no questions. Add one or delete the section.`);
  });
  out.push(...questionProblems(qs));
  const ids = qs.map((q) => q.id);
  if (new Set(ids).size !== ids.length) out.push("Two questions share an id. Delete one and add it again.");
  return out;
}

export function intakeProblems(b: IntakeBody): string[] {
  const out: string[] = [];
  if (!b.title?.trim()) out.push("The Q&A needs a name.");
  if ((b.intro ?? "").length > 400) out.push("Keep the intro under 400 characters.");
  return [...out, ...sectionsProblems(b.sections)];
}

/**
 * Checks a tweak against the form it sits on: hidden ids must be on the form, extra questions
 * need wording (and units, and answers to pick from), ids are unique and never the same as one of
 * the form's, and the client's whole form stays within the question limit.
 */
export function tweakProblems(form: HasSections | null, t: QuestionTweak, max = MAX_QUESTIONS): string[] {
  const out: string[] = [];
  const base = form ? allQuestions(form) : [];
  const ids = new Set(base.map((q) => q.id));
  if (t.hidden.some((id) => !ids.has(id))) out.push("One of the questions you took away isn't on the form any more. Reload and try again.");
  if (new Set(t.hidden).size !== t.hidden.length) out.push("A question is taken away twice.");
  const byId = new Map(base.map((q) => [q.id, q]));
  const edited = Object.entries(t.edits ?? {});
  if (edited.some(([id]) => !byId.has(id))) out.push("One of the questions you reworded isn't on the form any more. Reload and try again.");
  // the reworded questions have to pass the same checks as Rhys's own
  out.push(...questionProblems(edited.filter(([id]) => byId.has(id)).map(([id, e]) => applyEdit(byId.get(id)!, e))));
  const extra = t.extra?.questions ?? [];
  if (t.extra && extra.length && !t.extra.title?.trim()) out.push("Give your extra questions a title.");
  out.push(...questionProblems(extra));
  const extraIds = extra.map((q) => q.id);
  if (new Set(extraIds).size !== extraIds.length) out.push("Two of the extra questions share an id. Delete one and add it again.");
  if (extraIds.some((id) => ids.has(id))) out.push("An extra question has the same id as one on the form. Delete it and add it again.");
  const total = base.length - new Set(t.hidden.filter((id) => ids.has(id))).size + extra.length;
  if (total > max) out.push(`That's ${total} questions. Keep it to ${max} or fewer.`);
  if (form && total === 0) out.push("That takes every question away. Leave at least one.");
  return out;
}

/* ------------------------------ tidying and shape checks ------------------------------ */

function tidyQuestion(q: Question): Question {
  const out: Question = { id: q.id, kind: q.kind, label: q.label.trim(), required: !!q.required };
  if (q.help?.trim()) out.help = q.help.trim();
  if (q.kind === "number") { out.unit = (q.unit ?? "").trim(); if (q.prefillFrom === "weight_avg" || q.prefillFrom === "steps_avg") out.prefillFrom = q.prefillFrom; }
  if (q.kind === "scale") { out.low = (q.low ?? "").trim(); out.high = (q.high ?? "").trim(); }
  if (q.kind === "choice") out.options = (q.options ?? []).map((o) => o.trim()).filter(Boolean);
  if (q.kind === "text" && q.placeholder?.trim()) out.placeholder = q.placeholder.trim();
  return out;
}

export const tidySection = (s: CheckinSection): CheckinSection => ({
  id: s.id, title: s.title.trim(), ...(s.intro?.trim() ? { intro: s.intro.trim() } : {}), questions: s.questions.map(tidyQuestion),
});

function tidyEdit(e: QuestionEdit): QuestionEdit {
  const out: QuestionEdit = {};
  for (const k of EDITABLE) {
    const v = e[k];
    if (v === undefined) continue;
    if (k === "options") out.options = (v as string[]).map((o) => o.trim()).filter(Boolean);
    else (out as Record<string, unknown>)[k] = (v as string).trim();
  }
  return out;
}

export function tidyTweak(t: QuestionTweak): QuestionTweak {
  const extra = t.extra && t.extra.questions.length ? tidySection({ ...t.extra, title: t.extra.title.trim() || DEFAULT_EXTRA_TITLE }) : null;
  const edits = Object.fromEntries(Object.entries(t.edits ?? {}).map(([id, e]) => [id, tidyEdit(e)]));
  return { hidden: [...new Set(t.hidden)], extra, edits };
}

export const tidyIntake = (b: IntakeBody): IntakeBody => ({
  title: b.title.trim(), ...(b.intro?.trim() ? { intro: b.intro.trim() } : {}), sections: b.sections.map(tidySection),
});

const str = (v: unknown, max: number) => typeof v === "string" && v.length <= max;
const ID = /^[A-Za-z0-9_-]{1,60}$/;

function isQuestion(q: unknown): q is Question {
  const x = q as Question;
  return !!x && typeof x === "object" && str(x.id, 60) && ID.test(x.id) && (KINDS as readonly string[]).includes(x.kind) && str(x.label, 300)
    && typeof x.required === "boolean" && (x.help === undefined || str(x.help, 300)) && (x.unit === undefined || str(x.unit, 20))
    && (x.low === undefined || str(x.low, 40)) && (x.high === undefined || str(x.high, 40)) && (x.placeholder === undefined || str(x.placeholder, 120))
    && (x.options === undefined || (Array.isArray(x.options) && x.options.length <= 12 && x.options.every((o) => str(o, 120))))
    && (x.prefillFrom === undefined || x.prefillFrom === "weight_avg" || x.prefillFrom === "steps_avg");
}

export function isSection(s: unknown): s is CheckinSection {
  const x = s as CheckinSection;
  return !!x && typeof x === "object" && str(x.id, 60) && str(x.title, 80) && (x.intro === undefined || str(x.intro, 300))
    && Array.isArray(x.questions) && x.questions.length <= MAX_QUESTIONS && x.questions.every(isQuestion);
}

/** Only the fields Rhys can reword. Anything else (an id, a kind, required) makes it a bad edit. */
export function isEdit(e: unknown): e is QuestionEdit {
  if (!e || typeof e !== "object" || Array.isArray(e)) return false;
  return Object.entries(e).every(([k, v]) => {
    if (!(EDITABLE as readonly string[]).includes(k)) return false;
    if (k === "options") return Array.isArray(v) && v.length <= 12 && v.every((o) => str(o, 120));
    return str(v, k === "label" || k === "help" ? 300 : 120);
  });
}

/** Shape only (what came over the wire). The rules are in tweakProblems. */
export function isTweak(t: unknown): t is QuestionTweak {
  const x = t as QuestionTweak;
  return !!x && typeof x === "object" && Array.isArray(x.hidden) && x.hidden.length <= MAX_QUESTIONS && x.hidden.every((h) => str(h, 60))
    && (x.extra === null || isSection(x.extra))
    && (x.edits === undefined || (!!x.edits && typeof x.edits === "object" && !Array.isArray(x.edits) && Object.keys(x.edits).length <= MAX_QUESTIONS
        && Object.entries(x.edits).every(([id, e]) => str(id, 60) && isEdit(e))));
}

export function isIntake(b: unknown): b is IntakeBody {
  const x = b as IntakeBody;
  return !!x && typeof x === "object" && str(x.title, 80) && (x.intro === undefined || str(x.intro, 1000))
    && Array.isArray(x.sections) && x.sections.length <= 12 && x.sections.every(isSection) && JSON.stringify(x).length < 100_000;
}

/* ------------------------------ answers ------------------------------ */

export type Answer = string | number | null;

/** An answer that fits its question, tidied, or undefined if it doesn't fit. */
export function fitAnswer(q: Question, v: unknown): Answer | undefined {
  if (v == null || v === "") return undefined;
  switch (q.kind) {
    case "number": {
      const n = typeof v === "number" ? v : typeof v === "string" && /^-?\d+(\.\d*)?$/.test(v.trim()) ? Number(v) : NaN;
      return Number.isFinite(n) && Math.abs(n) <= 10_000_000 ? n : undefined;
    }
    case "scale": return Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 10 ? (v as number) : undefined;
    case "choice": return typeof v === "string" && (q.options ?? []).includes(v) ? v : undefined;
    case "text": return typeof v === "string" && v.length <= 4000 && v.trim() ? v.trim() : undefined;
  }
}

/**
 * Keeps only answers to questions on the form, that fit their question. Anything else is
 * dropped rather than refused: the phone may have opened the form before Rhys changed it, and
 * refusing would lose the whole check-in.
 */
export function cleanAnswers(form: HasSections, answers: Record<string, unknown>): Record<string, Answer> {
  const out: Record<string, Answer> = {};
  for (const q of allQuestions(form)) {
    const a = fitAnswer(q, answers[q.id]);
    if (a !== undefined) out[q.id] = a;
  }
  return out;
}

export function missingAnswers(form: HasSections, answers: Record<string, unknown>): Question[] {
  return allQuestions(form).filter((q) => q.required && fitAnswer(q, answers[q.id]) === undefined);
}

/**
 * The tweak as it was when a check-in was sent (hidden, reworded and extra questions), limited to
 * the questions the phone showed (`asked`): an extra Rhys added after they opened it wasn't asked,
 * and a question Rhys took away after they opened it was. Rewording is kept as Rhys has it now.
 */
export function snapshotFor(form: HasSections, tweak: QuestionTweak | null | undefined, asked?: string[] | null): { merged: HasSections; snapshot: QuestionTweak } {
  const t = currentTweak(form, tweak);
  if (!asked) return { merged: mergeForm(form, t), snapshot: t };
  const shown = new Set(asked);
  const hidden = allQuestions(form).map((q) => q.id).filter((id) => !shown.has(id));
  const extra = t.extra ? { ...t.extra, questions: t.extra.questions.filter((q) => shown.has(q.id)) } : null;
  const edits = Object.fromEntries(Object.entries(t.edits ?? {}).filter(([id]) => shown.has(id)));
  const snapshot = { hidden, extra: extra && extra.questions.length ? extra : null, edits };
  return { merged: mergeForm(form, snapshot), snapshot };
}
