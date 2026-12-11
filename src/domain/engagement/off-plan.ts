/**
 * Off-plan sessions: a class, cardio, sport or another gym session the client did outside Rhys's
 * plan. They're kept on the cardio log (`cardio.ts`), so there's one place for anything extra.
 *
 * The rules:
 * - They never count toward planned sessions or consistency. Only sessions from the plan do.
 * - They never earn anything: no XP, badges, levels, confetti or celebrations.
 * - Cardio kinds count toward Rhys's cardio number, capped at it (`cardioWeek`).
 * - A lot more than planned is flagged to Rhys only, never shown to the client as a number to beat.
 * - No calorie numbers, anywhere.
 */
import type { DayRecord, PlannedDay } from "./consistency";
import { addDays, cardioWeek, isCardio, KIND_LABEL, weekOf, type CardioEntry, type CardioKind } from "./cardio";

export type OffPlanType = "class" | "cardio" | "sport" | "gym";

export const OFF_PLAN_TYPES: { id: OffPlanType; label: string }[] = [
  { id: "class", label: "A class" },
  { id: "cardio", label: "Cardio" },
  { id: "sport", label: "Sport" },
  { id: "gym", label: "Gym session" },
];
/** The cardio choices under "Cardio". */
export const CARDIO_CHOICES: CardioKind[] = ["walk", "run", "bike", "row", "swim", "other"];

export const typeOf = (kind: CardioKind): OffPlanType => (kind === "class" || kind === "sport" || kind === "gym" ? kind : "cardio");
export const kindFor = (type: OffPlanType, cardio: CardioKind = "walk"): CardioKind => (type === "cardio" ? (CARDIO_CHOICES.includes(cardio) ? cardio : "other") : type);

const CARDIO_NOUN: Partial<Record<CardioKind, string>> = { walk: "walk", run: "run", bike: "bike ride", row: "row", swim: "swim" };

/** "a spin class", "a 40 min walk", "football", "a gym session". Plain, for Rhys and the client's list. */
export function describeOffPlan(e: Pick<CardioEntry, "kind" | "minutes" | "label">): string {
  const label = e.label?.trim().toLowerCase();
  switch (e.kind) {
    case "class": return label ? (/\bclass$/.test(label) ? `a ${label}` : `a ${label} class`) : "a class";
    case "sport": return label || "some sport";
    case "gym": return "a gym session";
    case "other": return `${e.minutes} min of cardio`;
    default: return `a ${e.minutes} min ${CARDIO_NOUN[e.kind] ?? KIND_LABEL[e.kind].toLowerCase()}`;
  }
}

/** "2 off-plan sessions: a spin class, a 40 min walk", or null when there are none. */
export function offPlanSummary(entries: Pick<CardioEntry, "kind" | "minutes" | "label" | "date">[]): string | null {
  if (!entries.length) return null;
  const sorted = [...entries].sort((a, b) => a.date.localeCompare(b.date));
  const shown = sorted.slice(0, 6).map(describeOffPlan);
  const more = sorted.length - shown.length;
  return `${sorted.length} off-plan session${sorted.length === 1 ? "" : "s"}: ${shown.join(", ")}${more > 0 ? ` and ${more} more` : ""}`;
}

export interface OffPlanInput {
  type: OffPlanType;
  cardio?: CardioKind;
  minutes: number;
  /** 1 to 10, optional */
  rpe?: number;
  label?: string;
  note?: string;
  date: string;
}

export function offPlanProblems(e: OffPlanInput, today: string): string[] {
  const out: string[] = [];
  if (!OFF_PLAN_TYPES.some((t) => t.id === e.type)) out.push("Pick what you did.");
  if (!Number.isFinite(e.minutes) || e.minutes < 5) out.push("At least 5 minutes.");
  else if (e.minutes > 300) out.push("That's over 5 hours. Split it, or message Rhys.");
  if (e.rpe != null && (!Number.isInteger(e.rpe) || e.rpe < 1 || e.rpe > 10)) out.push("Effort is 1 to 10.");
  if ((e.label ?? "").trim().length > 40) out.push("Keep what it was under 40 characters.");
  if ((e.note ?? "").trim().length > 120) out.push("Keep the note under 120 characters.");
  if (e.date > today) out.push("You can't log tomorrow yet.");
  if (e.date < addDays(today, -7)) out.push("You can log up to a week back.");
  return out;
}

/* ---------------- history, consistency and rewards ---------------- */

/** One line in a client's history: a session from the plan, or something off plan. */
export interface HistoryItem { id: string; date: string; title: string; sub: string; offPlan: boolean; finished: boolean }

export function offPlanItem(e: CardioEntry): HistoryItem {
  const what = describeOffPlan(e);
  const title = what.charAt(0).toUpperCase() + what.slice(1);
  const bits = [e.kind === "class" || e.kind === "sport" || e.kind === "gym" ? `${e.minutes} min` : null, e.rpe ? `effort ${e.rpe}/10` : null].filter(Boolean);
  return { id: e.id, date: e.date, title, sub: bits.join(" · "), offPlan: true, finished: true };
}

/** Plan sessions and off-plan ones together, newest first. Off-plan ones are marked, never hidden. */
export function mergeHistory(plan: HistoryItem[], offPlan: CardioEntry[]): HistoryItem[] {
  return [...plan.map((p) => ({ ...p, offPlan: false })), ...offPlan.map(offPlanItem)].sort((a, b) => b.date.localeCompare(a.date));
}

/** How many planned sessions are done. Off-plan ones are never counted. */
export const plannedSessionsDone = (items: HistoryItem[]) => items.filter((i) => !i.offPlan && i.finished).length;

/**
 * The days consistency is worked out from. Only a finished session from the plan makes a training
 * day done; an off-plan session never does, and never turns a rest or unscheduled day into anything.
 */
export function dayRecords(planned: Record<string, PlannedDay>, items: HistoryItem[]): DayRecord[] {
  return Object.entries(planned).map(([date, p]) => ({
    date, planned: p, completedSession: items.some((i) => i.date === date && !i.offPlan && i.finished),
  }));
}

/** What a history item can earn. Off-plan earns nothing, ever: celebrations and XP check this first. */
export interface Earnings { countsAsPlanned: boolean; countsForConsistency: boolean; xp: number; badges: string[]; celebrate: boolean }
export const NOTHING: Earnings = Object.freeze({ countsAsPlanned: false, countsForConsistency: false, xp: 0, badges: [], celebrate: false }) as Earnings;
export function canEarn(item: Pick<HistoryItem, "offPlan">): boolean { return !item.offPlan; }
export function earningsFor(item: Pick<HistoryItem, "offPlan">, fromThePlan: () => Earnings): Earnings {
  return canEarn(item) ? fromThePlan() : NOTHING;
}

/* ---------------- what Rhys sees ---------------- */

export interface OffPlanWeek {
  sessions: number;
  /** class, sport and gym sessions */
  extra: number;
  /** cardio minutes, and the part that counts (never more than Rhys's number) */
  cardioMinutes: number;
  cardioCounted: number;
  /** Rhys only: well over plan */
  flag: string | null;
}

/**
 * A week of off-plan sessions as Rhys sees it. Flagged when the cardio is well over his number
 * (the cardio rule), or when there are at least as many extra sessions as planned ones (and 3+).
 */
export function offPlanWeek(entries: CardioEntry[], clientId: string, date: string, cardioTarget: number, plannedPerWeek: number): OffPlanWeek {
  const ws = weekOf(date), we = addDays(ws, 6);
  const mine = entries.filter((e) => e.clientId === clientId && e.date >= ws && e.date <= we);
  const extra = mine.filter((e) => !isCardio(e.kind)).length;
  const cw = cardioWeek(entries, clientId, date, cardioTarget);
  const flags: string[] = [];
  if (cw.flagForRhys) flags.push(cardioTarget > 0 ? `${cw.minutes} min of cardio against ${cardioTarget} planned` : `${cw.minutes} min of cardio with none planned`);
  if (extra >= Math.max(3, plannedPerWeek)) flags.push(`${extra} extra sessions on top of ${plannedPerWeek} planned`);
  return { sessions: mine.length, extra, cardioMinutes: cw.minutes, cardioCounted: cw.counted, flag: flags.length ? `Well over plan: ${flags.join(", ")}. Worth a word?` : null };
}
