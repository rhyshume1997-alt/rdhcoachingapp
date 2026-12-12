import { weekdayOf, type HabitDef, type Question } from "./plans";
import { addDays } from "./roadmap";
import { daysBetween, fullWeeks } from "./radar";
import { dayOnNumbers, type DayMacros, type MacroTarget } from "./roadmap-weeks";

/**
 * Moving up: Rhys's tiers are one ladder, in his order (coaching_tier.sort). A client earns the next
 * tier by meeting every rule below. The app checks once a day, moves anyone who's ready up one tier
 * and tells Rhys. Rhys can move anyone up or down by hand.
 *
 * Whether someone's ready is worked out fresh from their logs every time and never stored. Only
 * the moves themselves are kept (client_tier_move).
 *
 *  1. time:        at least `weeksOnTier` weeks on the tier they're on now
 *  2. checkins:    at least `checkinsPct`% of the last `checkinsOf` weekly check-ins sent on or
 *                  before check-in day, worked out as a floor (90% of 8 is 7)
 *  3. sessions:    at least `sessionsPct`% of planned sessions over the last `sessionsWeeks` full
 *                  weeks, each week capped at planned. Extra sessions never count
 *  4. habits:      at least `habitsPct`% of habit days ticked over the last `habitsWeeks` full weeks
 *  5. adherence:   an average of `adherencePct`% or more over the last `adherenceWeeks` full weeks,
 *                  from the adherence questions Rhys picked (daily and check-in) and food targets
 *                  hit. Each part only counts if there's data for it; with none, the rule's skipped
 *  6. understands: Rhys has ticked "Understands this level" on their page
 *
 * Rules 1 to 4 and 6 always apply. Rule 2, 3 or 4 is only left out when there's nothing to do
 * (their tier has no check-in, no habits, or no sessions are planned). Nothing counts from before
 * they joined the app or before they reached the tier they're on. Never bodyweight, photos or
 * volume. Clients who haven't joined, are paused or archived are never moved, and nobody moves
 * more than one tier at a time. The top tier has nowhere to go.
 */

export interface LadderRules {
  weeksOnTier: number;
  checkinsPct: number;
  checkinsOf: number;
  sessionsPct: number;
  sessionsWeeks: number;
  habitsPct: number;
  habitsWeeks: number;
  adherencePct: number;
  adherenceWeeks: number;
}

/** Which questions count toward adherence, per tier: ids on the tier's daily questions and check-in. */
export interface AdherencePicks { daily: string[]; checkin: string[] }

export interface LadderSettings {
  /** moving people up on their own. On unless Rhys switches it off */
  on: boolean;
  rules: LadderRules;
  /** tier id -> the questions Rhys picked. A tier missing here uses defaultPicks() */
  picks: Record<string, AdherencePicks>;
}

export const DEFAULT_RULES: LadderRules = {
  weeksOnTier: 8,
  checkinsPct: 90, checkinsOf: 8,
  sessionsPct: 90, sessionsWeeks: 4,
  habitsPct: 80, habitsWeeks: 4,
  adherencePct: 80, adherenceWeeks: 4,
};

export const DEFAULT_SETTINGS: LadderSettings = { on: true, rules: DEFAULT_RULES, picks: {} };

/** The numbers Rhys can set, and their limits. */
export const RULE_LIMITS: Record<keyof LadderRules, { min: number; max: number; label: string }> = {
  weeksOnTier: { min: 1, max: 52, label: "Weeks on their tier" },
  checkinsPct: { min: 0, max: 100, label: "Check-ins on time, %" },
  checkinsOf: { min: 1, max: 12, label: "Check-ins looked at" },
  sessionsPct: { min: 0, max: 100, label: "Sessions done, %" },
  sessionsWeeks: { min: 1, max: 12, label: "Weeks of sessions" },
  habitsPct: { min: 0, max: 100, label: "Habit days ticked, %" },
  habitsWeeks: { min: 1, max: 12, label: "Weeks of habits" },
  adherencePct: { min: 0, max: 100, label: "Adherence, %" },
  adherenceWeeks: { min: 1, max: 12, label: "Weeks of adherence" },
};

/** The question ids Rhys named as adherence questions, picked for a tier until he chooses his own. */
export const STARTER_PICK_IDS = ["adherence", "d_adherence", "days_on_plan"];

/** What can be scored: a choice or a scale. */
export const scorable = (q: Pick<Question, "kind" | "options">) => q.kind === "scale" || (q.kind === "choice" && (q.options?.length ?? 0) >= 2);

/** The picks for a tier: Rhys's own, or the starter ids that are on its questions. */
export function picksFor(settings: LadderSettings, tierId: string, daily: Question[], checkin: Question[]): AdherencePicks {
  const own = settings.picks[tierId];
  if (own) return own;
  const starter = (qs: Question[]) => qs.filter((q) => scorable(q) && STARTER_PICK_IDS.includes(q.id)).map((q) => q.id);
  return { daily: starter(daily), checkin: starter(checkin) };
}

export function rulesProblem(r: LadderRules): string | null {
  for (const [k, lim] of Object.entries(RULE_LIMITS) as [keyof LadderRules, (typeof RULE_LIMITS)[keyof LadderRules]][]) {
    const v = r[k];
    if (!Number.isInteger(v) || v < lim.min || v > lim.max) return `${lim.label} should be a whole number from ${lim.min} to ${lim.max}.`;
  }
  return null;
}

const ID_RE = /^[A-Za-z0-9_-]{1,60}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Rhys's settings as sent, checked. Null if they don't look right. Unknown tiers and odd ids are dropped. */
export function cleanSettings(input: unknown, tierIds: readonly string[]): LadderSettings | null {
  if (!input || typeof input !== "object") return null;
  const x = input as Partial<LadderSettings>;
  if (typeof x.on !== "boolean" || !x.rules || typeof x.rules !== "object") return null;
  const rules = Object.fromEntries((Object.keys(DEFAULT_RULES) as (keyof LadderRules)[]).map((k) => [k, (x.rules as Partial<LadderRules>)[k]])) as unknown as LadderRules;
  if (rulesProblem(rules)) return null;
  const picks: Record<string, AdherencePicks> = {};
  for (const [tier, p] of Object.entries(x.picks && typeof x.picks === "object" ? x.picks : {})) {
    if (!UUID_RE.test(tier) || !tierIds.includes(tier) || !p || typeof p !== "object") continue;
    const ids = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((s): s is string => typeof s === "string" && ID_RE.test(s)))].slice(0, 40) : []);
    picks[tier] = { daily: ids((p as AdherencePicks).daily), checkin: ids((p as AdherencePicks).checkin) };
  }
  return { on: x.on, rules, picks };
}

/** What a stored settings row reads as: anything missing or out of range is the default. */
export function readSettings(row: { enabled: boolean; rules: unknown } | null): LadderSettings {
  if (!row) return DEFAULT_SETTINGS;
  const r = (row.rules && typeof row.rules === "object" ? row.rules : {}) as Partial<LadderRules> & { picks?: unknown };
  const rules = { ...DEFAULT_RULES };
  for (const k of Object.keys(DEFAULT_RULES) as (keyof LadderRules)[]) {
    const v = r[k];
    if (Number.isInteger(v) && (v as number) >= RULE_LIMITS[k].min && (v as number) <= RULE_LIMITS[k].max) rules[k] = v as number;
  }
  const picks = cleanSettings({ on: row.enabled, rules, picks: r.picks }, Object.keys((r.picks as object) ?? {}))?.picks ?? {};
  return { on: row.enabled, rules, picks };
}

/** Check-ins on time needed out of the number looked at. A floor, as Rhys asked: 90% of 8 is 7. */
export const checkinsNeeded = (r: Pick<LadderRules, "checkinsPct" | "checkinsOf">) => Math.floor((r.checkinsPct * r.checkinsOf) / 100 + 1e-9);

/* ------------------------------ scoring answers ------------------------------ */

/**
 * One answer as a share from 0 to 1. A choice by where its option sits in the list (the first is 1,
 * the last 0, even steps between); a scale by where it sits between 1 and 10. Null if it can't be scored.
 */
export function scoreAnswer(q: Question | undefined, v: unknown): number | null {
  if (!q) return null;
  if (q.kind === "scale") return typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 10 ? (v - 1) / 9 : null;
  if (q.kind === "choice") {
    const opts = q.options ?? [];
    const i = typeof v === "string" ? opts.indexOf(v) : -1;
    return opts.length >= 2 && i >= 0 ? (opts.length - 1 - i) / (opts.length - 1) : null;
  }
  return null;
}

/* ------------------------------ the facts and the verdict ------------------------------ */

export interface LadderFacts {
  status: string;
  joined: boolean;
  /** London date they joined the app, null if they haven't */
  joinedOn: string | null;
  /** London date they reached the tier they're on */
  tierSince: string;
  tier: { id: string; name: string } | null;
  /** the next tier up by Rhys's order, null at the top */
  next: { id: string; name: string } | null;
  understands: boolean;
  /** sessions Rhys planned a week */
  plannedPerWeek: number;
  /** one entry per finished session, London date */
  sessionDates: string[];
  /** their habits now: the tier's with Rhys's changes for them (habitsFor) */
  habits: HabitDef[];
  /** ticked habits only */
  habitDone: { day: string; key: string }[];
  /** 1 = Monday ... 7 = Sunday; null when their tier has no check-in */
  checkinDueDay: number | null;
  /** submitted check-ins: the week it was for, the London date it was sent, and the answers with the questions as asked */
  checkins: { dueOn: string; sentOn: string; answers: Record<string, unknown> | null; questions: Question[] }[];
  /** daily answers, each with the questions on the version it was answered against */
  daily: { day: string; answers: Record<string, unknown>; questions: Question[] }[];
  picks: AdherencePicks;
  /** food logged, by day; with Rhys's targets, or null if they have none */
  food: DayMacros[];
  targets: { training: MacroTarget & { daysPerWeek: number }; rest: MacroTarget & { daysPerWeek: number } } | null;
}

export type RuleId = "time" | "checkins" | "sessions" | "habits" | "adherence" | "understands";
export interface RuleLine {
  id: RuleId;
  /** skip: not counted (nothing to measure). It never holds anyone back */
  state: "pass" | "fail" | "skip";
  text: string;
  /** a second line, when it helps */
  more?: string;
}

export interface LadderStatus {
  /** meets every rule and can be moved up now */
  ready: boolean;
  /** why they can't be moved up at all, whatever the rules say */
  blocked: string | null;
  /** the day the rules count from: the later of joining and reaching this tier */
  countsFrom: string | null;
  rules: RuleLine[];
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const pct = (share: number) => Math.floor(share * 100 + 1e-9);
const later = (a: string, b: string | null) => (b && b > a ? b : a);

/** The weeks to look at, newest first: the last `n` full weeks, only those that start on or after `from`. */
const weeksFrom = (today: string, n: number, from: string) => fullWeeks(today, n).filter((w) => w.from >= from);
/** Every day in the last `n` full weeks, from `from` on. */
function daysOf(today: string, n: number, from: string): string[] {
  const ws = fullWeeks(today, n);
  const out: string[] = [];
  for (let d = later(ws[ws.length - 1]!.from, from); d <= ws[0]!.to; d = addDays(d, 1)) out.push(d);
  return out;
}

export function timeRule(f: Pick<LadderFacts, "tier">, from: string, today: string, r: LadderRules): RuleLine {
  const weeks = Math.max(0, Math.floor(daysBetween(from, today) / 7));
  return { id: "time", state: weeks >= r.weeksOnTier ? "pass" : "fail", text: `Time on ${f.tier?.name ?? "this tier"}: ${plural(weeks, "week")}. Needs ${r.weeksOnTier}.` };
}

/**
 * Check-in days, newest first, from `from` on: today's only once a check-in for it is in (it isn't
 * late until the day's over). On time means sent on or before its check-in day.
 */
export function checkinRule(f: Pick<LadderFacts, "checkinDueDay" | "checkins">, from: string, today: string, r: LadderRules): RuleLine {
  const need = checkinsNeeded(r);
  if (f.checkinDueDay == null) return { id: "checkins", state: "skip", text: "Check-ins: their tier has no check-in, so this isn't counted." };
  const onTime = (d: string) => f.checkins.some((c) => c.dueOn === d && c.sentOn <= d);
  let d = addDays(today, -((weekdayOf(today) - f.checkinDueDay + 7) % 7));
  if (d === today && !onTime(d)) d = addDays(d, -7);
  const days: string[] = [];
  for (; d >= from && days.length < r.checkinsOf; d = addDays(d, -7)) days.push(d);
  const n = days.filter(onTime).length;
  const state = n >= need ? "pass" : "fail";
  if (days.length === r.checkinsOf) return { id: "checkins", state, text: `Check-ins on time: ${n} of the last ${r.checkinsOf}. Needs ${need}.` };
  if (!days.length) return { id: "checkins", state, text: `Check-ins on time: none due on this tier yet. Needs ${need} of the last ${r.checkinsOf}.` };
  return { id: "checkins", state, text: `Check-ins on time: ${n} of ${days.length} so far. Needs ${need} of the last ${r.checkinsOf}.` };
}

export function sessionRule(f: Pick<LadderFacts, "plannedPerWeek" | "sessionDates">, from: string, today: string, r: LadderRules): RuleLine {
  const planned = Math.min(7, Math.max(0, Math.floor(f.plannedPerWeek)));
  if (!planned) return { id: "sessions", state: "skip", text: "Planned sessions: none planned yet, so this isn't counted." };
  const of = planned * r.sessionsWeeks;
  const need = Math.ceil((r.sessionsPct * of) / 100 - 1e-9);
  const ws = weeksFrom(today, r.sessionsWeeks, from);
  // each week capped at planned: a fourth session in a three-session week counts for nothing
  const done = ws.reduce((s, w) => s + Math.min(planned, f.sessionDates.filter((d) => d >= w.from && d <= w.to).length), 0);
  const state = done >= need ? "pass" : "fail";
  if (ws.length === r.sessionsWeeks) return { id: "sessions", state, text: `Planned sessions done: ${done} of ${of} over the last ${plural(r.sessionsWeeks, "week")}. Needs ${need}.` };
  if (!ws.length) return { id: "sessions", state, text: `Planned sessions done: no full weeks on this tier yet. Needs ${need} of ${of} over ${plural(r.sessionsWeeks, "week")}.` };
  return { id: "sessions", state, text: `Planned sessions done: ${done} of ${planned * ws.length} in ${plural(ws.length, "full week")} on this tier so far. Needs ${need} of ${of} over ${plural(r.sessionsWeeks, "week")}.` };
}

export function habitRule(f: Pick<LadderFacts, "habits" | "habitDone">, from: string, today: string, r: LadderRules): RuleLine {
  if (!f.habits.length) return { id: "habits", state: "skip", text: "Daily habits: none on their tier, so this isn't counted." };
  const ticked = new Set(f.habitDone.map((h) => `${h.day}|${h.key}`));
  let n = 0, of = 0;
  for (const d of daysOf(today, r.habitsWeeks, from)) {
    for (const h of f.habits) {
      if (h.days.length && !h.days.includes(weekdayOf(d))) continue;
      of++;
      if (ticked.has(`${d}|${h.id}`)) n++;
    }
  }
  if (!of) return { id: "habits", state: "fail", text: `Daily habits: none due on this tier yet. Needs ${r.habitsPct}%.` };
  const share = n / of;
  return { id: "habits", state: share * 100 >= r.habitsPct - 1e-9 ? "pass" : "fail", text: `Daily habits: ${pct(share)}% ticked over the last ${plural(r.habitsWeeks, "week")}. Needs ${r.habitsPct}%.` };
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** Each part of adherence on its own (null when there's nothing for it), and the average of those that count. */
export function adherenceParts(f: Pick<LadderFacts, "daily" | "checkins" | "picks" | "food" | "targets" | "sessionDates">, from: string, today: string, weeks: number) {
  const days = daysOf(today, weeks, from);
  const first = days[0], last = days[days.length - 1];
  const inWindow = (d: string) => !!first && d >= first && d <= last!;
  const scores = (rows: { answers: Record<string, unknown> | null; questions: Question[] }[], ids: string[]) =>
    rows.flatMap((r) => ids.map((id) => scoreAnswer(r.questions.find((q) => q.id === id), r.answers?.[id])).filter((s): s is number => s != null));
  const daily = scores(f.daily.filter((r) => inWindow(r.day)), f.picks.daily);
  const checkin = scores(f.checkins.filter((c) => inWindow(c.dueOn)), f.picks.checkin);
  let food: number[] = [];
  if (f.targets) {
    const t = f.targets;
    const trained = new Set(f.sessionDates);
    const targetFor = (d: string) => (t.rest.daysPerWeek === 0 ? t.training : t.training.daysPerWeek === 0 ? t.rest : trained.has(d) ? t.training : t.rest);
    // only days with all three macros logged can be judged; calories alone can't
    food = f.food.filter((m) => inWindow(m.day) && m.proteinG != null && m.carbsG != null && m.fatG != null).map((m) => (dayOnNumbers(m, targetFor(m.day)) ? 1 : 0));
  }
  const parts = { daily: mean(daily), checkin: mean(checkin), food: mean(food) };
  const counts = { daily: daily.length, checkin: checkin.length, food: food.length };
  const used = Object.values(parts).filter((x): x is number => x != null);
  return { parts, counts, average: mean(used) };
}

export function adherenceRule(f: Parameters<typeof adherenceParts>[0], from: string, today: string, r: LadderRules): RuleLine {
  const { parts, counts, average } = adherenceParts(f, from, today, r.adherenceWeeks);
  const bits: string[] = [];
  if (parts.daily != null) bits.push(`daily answers ${pct(parts.daily)}% (${counts.daily})`);
  if (parts.checkin != null) bits.push(`check-in answers ${pct(parts.checkin)}% (${counts.checkin})`);
  if (parts.food != null) bits.push(`food targets hit ${pct(parts.food)}% (${plural(counts.food, "day")})`);
  if (average == null) return { id: "adherence", state: "skip", text: "Adherence: nothing to go on yet, so this isn't counted." };
  const more = bits.join(", ");
  return {
    id: "adherence", state: average * 100 >= r.adherencePct - 1e-9 ? "pass" : "fail",
    text: `Adherence: ${pct(average)}% over the last ${plural(r.adherenceWeeks, "week")}. Needs ${r.adherencePct}%.`,
    more: more.charAt(0).toUpperCase() + more.slice(1) + ".",
  };
}

export const understandsRule = (understands: boolean): RuleLine => ({
  id: "understands", state: understands ? "pass" : "fail",
  text: understands ? "Understands this level: ticked." : "Understands this level: not ticked yet.",
});

/** The verdict for one client today. */
export function ladderStatus(f: LadderFacts, settings: LadderSettings, today: string): LadderStatus {
  const r = settings.rules;
  const countsFrom = f.joined && f.joinedOn ? later(f.tierSince, f.joinedOn) : null;
  let blocked: string | null = null;
  if (!f.tier) blocked = "They're not on a tier yet.";
  else if (!f.joined) blocked = "They haven't joined the app yet.";
  else if (f.status === "archived") blocked = "They're archived.";
  else if (f.status === "paused") blocked = "Their coaching's paused.";
  else if (!f.next) blocked = `${f.tier.name} is the top tier.`;
  if (!f.tier || !countsFrom) return { ready: false, blocked, countsFrom, rules: [] };
  const rules = [
    timeRule(f, countsFrom, today, r),
    checkinRule(f, countsFrom, today, r),
    sessionRule(f, countsFrom, today, r),
    habitRule(f, countsFrom, today, r),
    adherenceRule(f, countsFrom, today, r),
    understandsRule(f.understands),
  ];
  return { ready: !blocked && rules.every((x) => x.state !== "fail"), blocked, countsFrom, rules };
}

/** What's kept with a move: the rule lines as they stood, for Rhys to read back. */
export const moveReasons = (s: LadderStatus) => s.rules.map((x) => (x.more ? `${x.text} ${x.more}` : x.text));

/** The one line a client sees on Today after moving up. */
export const movedUpLine = (tierName: string) => `You've moved up to ${tierName}.`;
