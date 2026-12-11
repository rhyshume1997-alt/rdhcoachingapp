import { FIT_ORDER } from "../training/time-fit";
import { SET_TYPES, type ProgrammeBody } from "./programme";

/**
 * Templates: a programme or a set of food targets Rhys writes once and gives to many clients.
 * Each save is a new version. A client's programme (or targets) remembers the template version it
 * came from, so Rhys can see who's on an older one, and who's been changed by hand since.
 *
 * Everything here is pure: the server feeds it what each client has now and gets back what
 * applying would do to each of them, in words Rhys can check before anything's saved.
 */

export type TemplateKind = "programme" | "targets";
export type ApplyMode = "draft" | "publish";

export interface DayTargets { proteinG: number; carbsG: number; fatG: number; daysPerWeek: number }
export interface TargetBody { training: DayTargets; rest: DayTargets }

export const MAX_TEMPLATE_NAME = 80;
export const MAX_TEMPLATE_NOTE = 500;
/** How many clients one apply can reach. Rhys has 33; this leaves room. */
export const MAX_APPLY = 200;

export function templateMetaProblem(m: { name: unknown; note?: unknown }): string | null {
  if (typeof m.name !== "string" || !m.name.trim()) return "Give the template a name.";
  if (m.name.trim().length > MAX_TEMPLATE_NAME) return `Keep the name under ${MAX_TEMPLATE_NAME} characters.`;
  if (m.note != null && (typeof m.note !== "string" || m.note.length > MAX_TEMPLATE_NOTE)) return `Keep the note under ${MAX_TEMPLATE_NOTE} characters.`;
  return null;
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const isNum = (x: unknown) => typeof x === "number" && Number.isFinite(x);
const optNum = (x: unknown) => x === undefined || x === null || isNum(x);
const optStr = (x: unknown, max: number) => x === undefined || x === null || (typeof x === "string" && x.length <= max);

/**
 * Whether something from the browser is shaped like a programme at all, before it's stored as a
 * template draft. Whether it's a programme Rhys can give anyone is programmeProblems' job.
 */
export function programmeShapeProblem(x: unknown): string | null {
  const bad = "That programme doesn't look right.";
  if (!isObj(x) || typeof x.name !== "string" || x.name.length > 200) return bad;
  if (!isObj(x.timeFit) || !Array.isArray(x.timeFit.allowed) || !isNum(x.timeFit.minMinutes)) return bad;
  if (x.timeFit.allowed.some((m) => !FIT_ORDER.includes(m as never))) return bad;
  if (!Array.isArray(x.workouts) || x.workouts.length > 30) return bad;
  for (const w of x.workouts) {
    if (!isObj(w) || typeof w.title !== "string" || w.title.length > 200 || !optStr(w.subtitle, 200) || !Array.isArray(w.exercises) || w.exercises.length > 40) return bad;
    for (const e of w.exercises) {
      if (!isObj(e) || typeof e.exerciseId !== "string" || e.exerciseId.length > 64 || !optStr(e.supersetGroup, 4) || !optStr(e.note, 600) || !Array.isArray(e.sets) || e.sets.length > 30) return bad;
      for (const s of e.sets) {
        if (!isObj(s) || !SET_TYPES.some((t) => t.id === s.type) || !isNum(s.repsMin) || !isNum(s.repsMax)) return bad;
        if (!optNum(s.rir) || !optNum(s.restSeconds) || !optNum(s.loadDropFromTop)) return bad;
      }
    }
  }
  return null;
}

const clampInt = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(Number(n) || lo)));

/**
 * A programme exactly as a client's copy of it is stored: trimmed, whole reps, the drop from the
 * top set to 3 places, time-fit methods in the usual order. Templates are stored this way too, so
 * a client who's had a template applied and not been touched compares equal to it.
 */
export function cleanProgramme(p: ProgrammeBody): ProgrammeBody {
  return {
    name: p.name.trim().slice(0, 80),
    timeFit: { allowed: FIT_ORDER.filter((m) => p.timeFit.allowed.includes(m)), minMinutes: clampInt(p.timeFit.minMinutes, 15, 90) },
    workouts: p.workouts.map((w, wi) => ({
      title: w.title.trim().slice(0, 60) || `Workout ${wi + 1}`,
      ...(w.subtitle?.trim() ? { subtitle: w.subtitle.trim().slice(0, 60) } : {}),
      exercises: w.exercises.map((e) => ({
        exerciseId: e.exerciseId,
        ...(e.supersetGroup ? { supersetGroup: e.supersetGroup } : {}),
        ...(e.note?.trim() ? { note: e.note.trim().slice(0, 300) } : {}),
        sets: e.sets.map((s) => {
          const repsMin = clampInt(s.repsMin, 1, 100);
          return {
            type: s.type, repsMin, repsMax: clampInt(Math.max(s.repsMin, s.repsMax), 1, 100),
            ...(s.rir != null ? { rir: Math.round(s.rir * 10) / 10 } : {}),
            ...(s.restSeconds != null ? { restSeconds: Math.round(s.restSeconds) } : {}),
            ...(s.loadDropFromTop ? { loadDropFromTop: -Math.round(Math.abs(s.loadDropFromTop) * 1000) / 1000 } : {}),
          };
        }),
      })),
    })),
  };
}

const programmeKey = (p: ProgrammeBody) => {
  const c = cleanProgramme(p);
  return JSON.stringify([c.name, c.timeFit.allowed, c.timeFit.minMinutes, c.workouts.map((w) => [w.title, w.subtitle ?? null,
    w.exercises.map((e) => [e.exerciseId, e.supersetGroup ?? null, e.note ?? null, e.sets.map((s) => [s.type, s.repsMin, s.repsMax, s.rir ?? null, s.restSeconds ?? null, s.loadDropFromTop ?? null])])])]);
};
/** The same programme, whatever order the keys came back in or how it was spaced. */
export const sameProgramme = (a: ProgrammeBody, b: ProgrammeBody) => programmeKey(a) === programmeKey(b);

const DAY_KEYS = ["proteinG", "carbsG", "fatG", "daysPerWeek"] as const;
export function targetShapeProblem(x: unknown): string | null {
  if (!isObj(x)) return "Those targets don't look right.";
  for (const k of ["training", "rest"] as const) {
    const d = x[k];
    if (!isObj(d) || DAY_KEYS.some((f) => !Number.isInteger(d[f]))) return "Those targets don't look right.";
  }
  return null;
}
export const cleanTargets = (t: TargetBody): TargetBody => ({
  training: { proteinG: t.training.proteinG, carbsG: t.training.carbsG, fatG: t.training.fatG, daysPerWeek: t.training.daysPerWeek },
  rest: { proteinG: t.rest.proteinG, carbsG: t.rest.carbsG, fatG: t.rest.fatG, daysPerWeek: t.rest.daysPerWeek },
});
export const sameTargets = (a: TargetBody, b: TargetBody) => JSON.stringify(cleanTargets(a)) === JSON.stringify(cleanTargets(b));

/* ------------------------------ what each client has, and what applying would do ------------------------------ */

/** The template version a client's programme or targets came from. */
export interface SourceRef { templateId: string; templateName: string; version: number }

export interface ClientPlanFacts<B> {
  clientId: string; name: string; tierId: string | null; tierName: string | null;
  /** what they have live now */
  published: { version: number; label: string; body: B | null; source: SourceRef | null; sourceBody: B | null } | null;
  /** an unpublished draft Rhys has for them */
  draft: { source: SourceRef | null } | null;
}

/**
 * - new: nothing published yet
 * - replace: they have something else (written for them, or from another template)
 * - update: they're on an older version of this template
 * - same: they're on this version already
 */
export type ApplyKind = "new" | "replace" | "update" | "same";

export interface ApplyLine {
  clientId: string; name: string; tierId: string | null; tierName: string | null;
  kind: ApplyKind;
  /** what they have now, in words: "Block 1, v4" */
  current: string | null;
  /** their version of this template, when they're on it */
  onVersion: number | null;
  /** it came from a template and was changed for them after */
  editedSince: boolean;
  /** there's an unpublished draft for them that applying would replace */
  hasDraft: boolean;
  /** nothing to do: already on this version, untouched */
  skip: boolean;
}

export function applyLine<B>(f: ClientPlanFacts<B>, templateId: string, latest: number, same: (a: B, b: B) => boolean): ApplyLine {
  const p = f.published;
  const fromThis = !!p?.source && p.source.templateId === templateId;
  const editedSince = !!p?.source && !!p.body && !!p.sourceBody && !same(p.body, p.sourceBody);
  const kind: ApplyKind = !p ? "new" : !fromThis ? "replace" : p.source!.version < latest ? "update" : "same";
  return {
    clientId: f.clientId, name: f.name, tierId: f.tierId, tierName: f.tierName, kind,
    current: p ? p.label : null,
    onVersion: fromThis ? p!.source!.version : null,
    editedSince, hasDraft: !!f.draft,
    skip: kind === "same" && !editedSince,
  };
}

/**
 * What the preview showed for a client, so the server can refuse if it's changed in between
 * (say Rhys edited one of them in another tab). Applying never overwrites what Rhys didn't see.
 */
export const lineSignature = (l: ApplyLine) => [l.kind, l.onVersion ?? "-", l.editedSince ? "e" : "-", l.hasDraft ? "d" : "-"].join(":");

/** Plain words for one client in the preview. */
export function lineWords(l: ApplyLine, latest: number, mode: ApplyMode, what = "programme"): string {
  const head =
    l.kind === "new" ? `Gets v${latest}. Nothing published for them yet.`
    : l.kind === "update" ? `Moves from v${l.onVersion} to v${latest}.`
    : l.kind === "same" ? (l.skip ? `Already on v${latest}. Left as it is.` : `On v${latest}, changed since. Goes back to v${latest}.`)
    : `Replaces ${l.current ?? `their ${what}`}.`;
  const after = l.skip ? "" : mode === "draft"
    ? (l.kind === "new" ? "" : " Their live one stays until you publish the draft.")
    : (l.kind === "new" ? "" : " The old one stays in their history.");
  return head + after;
}

export interface ApplySummary { gets: number; skipped: number; replacing: number; edited: number; drafts: number }
export function summarise(lines: ApplyLine[]): ApplySummary {
  const go = lines.filter((l) => !l.skip);
  return {
    gets: go.length,
    skipped: lines.length - go.length,
    replacing: go.filter((l) => l.kind !== "new").length,
    edited: go.filter((l) => l.editedSince).length,
    drafts: go.filter((l) => l.hasDraft).length,
  };
}

/* ------------------------------ who's on a template ------------------------------ */

export interface TemplateUser { clientId: string; name: string; version: number | null; older: boolean; edited: boolean; draft: boolean }
export interface TemplateUsage { usedBy: number; older: number; edited: number; drafts: number; clients: TemplateUser[] }

/**
 * "Used by 12 clients · 3 on an older version". A client counts once they've a published
 * version from this template; a draft from it that's not out yet is counted on its own.
 */
export function templateUsage<B>(facts: ClientPlanFacts<B>[], templateId: string, latest: number, same: (a: B, b: B) => boolean): TemplateUsage {
  const clients: TemplateUser[] = [];
  for (const f of facts) {
    const onIt = f.published?.source?.templateId === templateId;
    const draft = f.draft?.source?.templateId === templateId;
    if (!onIt && !draft) continue;
    const l = applyLine(f, templateId, latest, same);
    clients.push({ clientId: f.clientId, name: f.name, version: onIt ? f.published!.source!.version : null, older: onIt && l.kind === "update", edited: onIt && l.editedSince, draft });
  }
  const on = clients.filter((c) => c.version != null);
  return { usedBy: on.length, older: on.filter((c) => c.older).length, edited: on.filter((c) => c.edited).length, drafts: clients.filter((c) => c.draft).length, clients };
}

export function usageWords(u: TemplateUsage): string {
  if (!u.usedBy && !u.drafts) return "Not given to anyone yet";
  const parts = [`Used by ${u.usedBy} client${u.usedBy === 1 ? "" : "s"}`];
  if (u.older) parts.push(`${u.older} on an older version`);
  if (u.edited) parts.push(`${u.edited} changed since`);
  if (u.drafts) parts.push(`${u.drafts} draft${u.drafts === 1 ? "" : "s"} not published`);
  return parts.join(" · ");
}

/** "From Hybrid – 4 day, v3", for a client's programme. */
export const sourceWords = (s: SourceRef) => `From ${s.templateName}, v${s.version}`;
