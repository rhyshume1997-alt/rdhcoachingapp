import { weekdayOf, type HabitDef, type Question } from "../coaching/plans";
import { addDays } from "../coaching/roadmap";
import {
  BEFORE_WEEKS, cancelSignal, checkinSignal, CHECKIN_GRACE, daysBetween, DROP_SHARE, FIRST_DAYS, moodSignal, RECENT_WEEKS, type RadarFacts, type SignalId,
} from "../coaching/radar";

/**
 * Numbers (/rhys/insights): Rhys's business and coaching dashboard, worked out fresh from the logs
 * every time and never stored. Pure functions only: the server reads the rows, this does the maths.
 *
 * Definitions, used the same way everywhere on the page and in the export:
 * - On the books: from the day someone started (their start date, else the day they joined) until
 *   the day they left. Paused clients are still on the books; they haven't left.
 * - Left: archived (client.ended_on, set by Postgres), or gave notice and the paid period has ended.
 *   Someone who comes back starts a new stint, counted as "came back", never as new.
 * - Monthly churn: left during the month ÷ on the books on the 1st. No one on the books on the 1st
 *   means there's no churn figure for that month (never 0%, never a divide by zero).
 * - Cohort retention: everyone who first started in a month; still on the books 3, 6 and 12 months
 *   after their own start. A cell only shows once everyone in the cohort has had that long.
 * - Adherence: full Monday-to-Sunday weeks only, sessions capped at what Rhys planned each week, so
 *   doing more never counts for more. Habits as ticked of due. Never bodyweight, never volume.
 * - Lifts going up: the checkin-insights rule (best working set by estimated 1RM, last 4 weeks
 *   against the 4 before, warm-ups and technique sets left out, the exercise actually done).
 */

export type Period = "30d" | "90d" | "12m";
export const PERIODS: Period[] = ["30d", "90d", "12m"];
export const PERIOD_LABEL: Record<Period, string> = { "30d": "Last 30 days", "90d": "Last 90 days", "12m": "Last 12 months" };
/** how the period is said inside a sentence */
export const PERIOD_WORDS: Record<Period, { now: string; before: string }> = {
  "30d": { now: "in the last 30 days", before: "the 30 before" },
  "90d": { now: "in the last 90 days", before: "the 90 before" },
  "12m": { now: "in the last 12 months", before: "the 12 before" },
};
const PERIOD_DAYS: Record<Period, number> = { "30d": 30, "90d": 90, "12m": 365 };
/** full calendar months the churn average covers */
export const PERIOD_MONTHS: Record<Period, number> = { "30d": 1, "90d": 3, "12m": 12 };
/** weeks the weekly charts go back */
export const PERIOD_WEEKS: Record<Period, number> = { "30d": 8, "90d": 13, "12m": 52 };
/** months the monthly charts go back */
export const CHART_MONTHS = 12;
/** start months shown in the cohort table */
export const COHORT_MONTHS = 24;

export const parsePeriod = (v: unknown): Period => (PERIODS.includes(v as Period) ? (v as Period) : "90d");

export interface Range { from: string; to: string }

/** The period ending today and the same length before it. */
export function periodRanges(p: Period, today: string): { now: Range; before: Range } {
  const n = PERIOD_DAYS[p];
  const from = addDays(today, -(n - 1));
  return { now: { from, to: today }, before: { from: addDays(from, -n), to: addDays(from, -1) } };
}

export const inRange = (d: string | null | undefined, r: Range) => !!d && d >= r.from && d <= r.to;

/* ------------------------------ dates ------------------------------ */

export const monthOf = (d: string) => d.slice(0, 7);
export const monthStart = (m: string) => `${m}-01`;
export function addMonths(d: string, n: number): string {
  const [y, m, day] = d.split("-").map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(day, last));
  return t.toISOString().slice(0, 10);
}
export const monthEnd = (m: string) => addDays(addMonths(monthStart(m), 1), -1);
/** The last `n` calendar months, oldest first, this month included. */
export function lastMonths(today: string, n: number): string[] {
  return Array.from({ length: n }, (_, i) => monthOf(addMonths(monthStart(monthOf(today)), i - (n - 1))));
}
export const mondayOf = (d: string) => addDays(d, 1 - weekdayOf(d));
/** Mondays of the last `n` full weeks, oldest first (this week, which hasn't ended, is left out). */
export function lastFullWeeks(today: string, n: number): string[] {
  const thisMonday = mondayOf(today);
  return Array.from({ length: n }, (_, i) => addDays(thisMonday, -7 * (n - i)));
}
export const pct = (n: number, d: number): number | null => (d > 0 ? Math.round((n / d) * 100) : null);
const DAYS_PER_MONTH = 365.25 / 12;
export const monthsOf = (days: number) => Math.round((days / DAYS_PER_MONTH) * 10) / 10;

/** Linear interpolation between the closest ranks (the spreadsheet PERCENTILE.INC). Null for no values. */
export function percentile(values: number[], p: number): number | null {
  if (!values.length) return null;
  const a = [...values].sort((x, y) => x - y);
  const i = (a.length - 1) * Math.min(1, Math.max(0, p));
  const lo = Math.floor(i), hi = Math.ceil(i);
  return a[lo]! + (a[hi]! - a[lo]!) * (i - lo);
}
export const median = (values: number[]) => percentile(values, 0.5);
export const mean = (values: number[]) => (values.length ? values.reduce((s, v) => s + v, 0) / values.length : null);

/* ------------------------------ clients, stints, churn ------------------------------ */

export type ClientStatus = "invited" | "onboarding" | "active" | "paused" | "archived";

export interface ClientFacts {
  id: string;
  name: string;
  status: ClientStatus;
  tierId: string | null;
  /** their start date, else the day they joined; null if they never started */
  startOn: string | null;
  joinedOn: string | null;
  /** first invite made; null if Rhys never made one */
  invitedOn: string | null;
  /** the day they left: ended_on when archived, else the end of a paid period they gave notice on, once it's passed */
  endedOn: string | null;
}

export interface StatusEvent { clientId: string; from: ClientStatus | null; to: ClientStatus; on: string; backfilled: boolean }

export interface Stint { clientId: string; from: string; to: string | null; returning: boolean }

/**
 * A client's time on the books: from their start until they left, and again from each time they
 * came back (archived to anything else) until they left again.
 */
export function stintsOf(c: ClientFacts, events: StatusEvent[]): Stint[] {
  if (!c.startOn) return [];
  const evs = events.filter((e) => e.clientId === c.id).sort((a, b) => a.on.localeCompare(b.on));
  const out: Stint[] = [];
  let open: Stint | null = { clientId: c.id, from: c.startOn, to: null, returning: false };
  for (const e of evs) {
    if (e.to === "archived" && open) {
      open.to = e.on < open.from ? open.from : e.on;
      out.push(open);
      open = null;
    } else if (e.from === "archived" && e.to !== "archived" && !open && out.length) {
      open = { clientId: c.id, from: e.on, to: null, returning: true };
    }
  }
  if (open) {
    // archived with no event on record, or gave notice and the period's over
    if (c.endedOn) open.to = c.endedOn < open.from ? open.from : c.endedOn;
    out.push(open);
  }
  return out;
}

export const onBooks = (stints: Stint[], day: string) => stints.some((s) => s.from <= day && (s.to === null || day < s.to));
const countOn = (all: Stint[][], day: string) => all.filter((s) => onBooks(s, day)).length;

export interface MonthRow {
  month: string;
  /** on the books on the 1st */
  start: number;
  joined: number;
  back: number;
  left: number;
  net: number;
  /** left ÷ on the books on the 1st, null when nobody was */
  churn: number | null;
  /** this month, so far */
  partial: boolean;
}

/** New, back, left and churn for each month (YYYY-MM), from everyone's stints. */
export function monthly(stints: Stint[][], months: string[], today: string): MonthRow[] {
  const flat = stints.flat();
  return months.map((m) => {
    const from = monthStart(m), to = monthEnd(m);
    const r: Range = { from, to: to < today ? to : today };
    const start = countOn(stints, from);
    const joined = flat.filter((s) => !s.returning && inRange(s.from, r)).length;
    const back = flat.filter((s) => s.returning && inRange(s.from, r)).length;
    const left = flat.filter((s) => inRange(s.to, r)).length;
    return { month: m, start, joined, back, left, net: joined + back - left, churn: start > 0 ? Math.round((left / start) * 1000) / 10 : null, partial: to >= today };
  });
}

/** The average of the monthly churn figures that exist (months with nobody on the 1st are skipped). */
export function averageChurn(rows: MonthRow[]): number | null {
  const v = rows.map((r) => r.churn).filter((x): x is number => x != null);
  const m = mean(v);
  return m == null ? null : Math.round(m * 10) / 10;
}

export interface Movement { joined: number; back: number; left: number; net: number }
export function movement(stints: Stint[][], r: Range): Movement {
  const flat = stints.flat();
  const joined = flat.filter((s) => !s.returning && inRange(s.from, r)).length;
  const back = flat.filter((s) => s.returning && inRange(s.from, r)).length;
  const left = flat.filter((s) => inRange(s.to, r)).length;
  return { joined, back, left, net: joined + back - left };
}

export interface CohortRow { month: string; size: number; m3: number | null; m6: number | null; m12: number | null }
export const COHORT_STEPS = [3, 6, 12] as const;

/**
 * Retention by the month people first started: the share still on the books 3, 6 and 12 months
 * after their own start date. A cell is null until everyone in the cohort has had that long.
 */
export function cohorts(stints: Stint[][], months: string[], today: string): CohortRow[] {
  const firsts = stints.filter((s) => s.length).map((s) => ({ s, start: s.reduce((a, b) => (b.from < a ? b.from : a), s[0]!.from) }));
  return months.map((m) => {
    const members = firsts.filter((x) => monthOf(x.start) === m);
    const cell = (k: number) => {
      if (!members.length || addMonths(monthEnd(m), k) > today) return null;
      return pct(members.filter((x) => onBooks(x.s, addMonths(x.start, k))).length, members.length);
    };
    return { month: m, size: members.length, m3: cell(3), m6: cell(6), m12: cell(12) };
  });
}

export interface Tenure { count: number; avgDays: number | null; medianDays: number | null }
/** Days on the books, all stints added up: for everyone on the books today (so far), and for everyone who's left. */
export function tenure(stints: Stint[][], today: string): { current: Tenure; left: Tenure } {
  const cur: number[] = [], gone: number[] = [];
  for (const s of stints) {
    if (!s.length) continue;
    const days = s.reduce((n, x) => n + Math.max(0, daysBetween(x.from, x.to && x.to < today ? x.to : today)), 0);
    (onBooks(s, today) ? cur : gone).push(days);
  }
  const t = (v: number[]): Tenure => ({ count: v.length, avgDays: v.length ? Math.round(mean(v)!) : null, medianDays: v.length ? Math.round(median(v)!) : null });
  return { current: t(cur), left: t(gone) };
}

export interface InviteStats { invited: number; joined: number; rate: number | null; avgDays: number | null }
/** Of the clients first invited in the range, how many joined, and how long it took them on average. */
export function invites(clients: ClientFacts[], r: Range): InviteStats {
  const inv = clients.filter((c) => inRange(c.invitedOn, r));
  const joined = inv.filter((c) => c.joinedOn && c.joinedOn >= c.invitedOn!);
  const days = joined.map((c) => daysBetween(c.invitedOn!, c.joinedOn!));
  const avg = mean(days);
  return { invited: inv.length, joined: joined.length, rate: pct(joined.length, inv.length), avgDays: avg == null ? null : Math.round(avg * 10) / 10 };
}

/**
 * The days a client was paused: from each pause until the day before their next change (or today).
 * `pausedOn` covers someone paused now with no change on record.
 */
export function pausedRanges(clientId: string, events: StatusEvent[], pausedOn: string | null, today: string): Range[] {
  const evs = events.filter((e) => e.clientId === clientId).sort((a, b) => a.on.localeCompare(b.on));
  const out: Range[] = [];
  evs.forEach((e, i) => {
    if (e.to !== "paused") return;
    const next = evs.slice(i + 1).find((x) => x.to !== "paused");
    out.push({ from: e.on, to: next ? addDays(next.on, -1) : today });
  });
  if (pausedOn && !out.some((r) => r.to === today)) out.push({ from: pausedOn, to: today });
  return out.filter((r) => r.to >= r.from);
}

export interface PauseOutcomes { pauses: number; left: number; back: number; still: number; since: string | null }
/** What happened after each pause: left (archived next), back (active again) or still paused. */
export function pauseOutcomes(events: StatusEvent[]): PauseOutcomes {
  const byClient = new Map<string, StatusEvent[]>();
  for (const e of events) (byClient.get(e.clientId) ?? byClient.set(e.clientId, []).get(e.clientId)!).push(e);
  let pauses = 0, left = 0, back = 0, still = 0;
  let since: string | null = null;
  for (const evs of byClient.values()) {
    evs.sort((a, b) => a.on.localeCompare(b.on));
    evs.forEach((e, i) => {
      if (e.to !== "paused") return;
      pauses++;
      if (!since || e.on < since) since = e.on;
      const next = evs.slice(i + 1).find((x) => x.to !== "paused");
      if (!next) still++;
      else if (next.to === "archived") left++;
      else back++;
    });
  }
  return { pauses, left, back, still, since };
}

/* ------------------------------ check-ins ------------------------------ */

export interface SentCheckin {
  dueOn: string;
  /** London date it was sent */
  sentOn: string;
  /** ISO timestamps */
  submittedAt: string;
  repliedAt: string | null;
  extras: { loom: boolean; numbers: boolean; photos: boolean };
  /** scale answers that the radar's mood rule reads */
  answers: Record<string, unknown> | null;
}

export interface CheckinClient {
  clientId: string;
  /** 1 = Monday ... 7 = Sunday; null when their tier has no published check-in */
  dueDay: number | null;
  /** the later of their start and the day they joined (the radar's start) */
  startOn: string | null;
  endedOn: string | null;
  /** days they were paused: no check-in is due while paused */
  paused: Range[];
  checkins: SentCheckin[];
}

export interface Due { clientId: string; dueOn: string; sent: boolean; onTime: boolean }

const pausedOn = (paused: Range[], d: string) => paused.some((p) => d >= p.from && d <= p.to);

/**
 * The check-in days due in the range that can be judged by today (the radar's grace days gone),
 * plus any day they sent one for. Sent: one for that day, or sent up to CHECKIN_GRACE days after
 * it. On time: sent for that day, on or before it.
 */
export function checkinDues(f: CheckinClient, r: Range, today: string): Due[] {
  if (!f.startOn || f.dueDay == null) return [];
  const days = new Set<string>();
  for (let d = r.from; d <= r.to; d = addDays(d, 1)) {
    if (weekdayOf(d) !== f.dueDay || d < f.startOn || (f.endedOn && d >= f.endedOn) || pausedOn(f.paused, d)) continue;
    if (addDays(d, CHECKIN_GRACE) < today) days.add(d);
  }
  for (const k of f.checkins) if (inRange(k.dueOn, r) && k.dueOn >= f.startOn) days.add(k.dueOn);
  return [...days].sort().map((d) => {
    const own = f.checkins.find((k) => k.dueOn === d);
    const sent = !!own || f.checkins.some((k) => k.sentOn > d && k.sentOn <= addDays(d, CHECKIN_GRACE));
    return { clientId: f.clientId, dueOn: d, sent, onTime: !!own && own.sentOn <= d };
  });
}

export interface CheckinStats {
  due: number; sent: number; onTime: number;
  sentPct: number | null;
  /** of those sent */
  onTimePct: number | null;
  replies: number;
  medianHours: number | null;
  p90Hours: number | null;
  loomPct: number | null; numbersPct: number | null; photosPct: number | null; anyExtraPct: number | null;
}

export const hoursBetween = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 3_600_000;
const round1 = (v: number | null) => (v == null ? null : Math.round(v * 10) / 10);

export function checkinStats(clients: CheckinClient[], r: Range, today: string): CheckinStats {
  const dues = clients.flatMap((f) => checkinDues(f, r, today));
  const sent = dues.filter((d) => d.sent).length;
  const onTime = dues.filter((d) => d.onTime).length;
  const replied = clients.flatMap((f) => f.checkins).filter((k) => k.repliedAt && inRange(k.sentOn, r));
  const hours = replied.map((k) => Math.max(0, hoursBetween(k.submittedAt, k.repliedAt!)));
  const share = (fn: (k: SentCheckin) => boolean) => pct(replied.filter(fn).length, replied.length);
  return {
    due: dues.length, sent, onTime, sentPct: pct(sent, dues.length), onTimePct: pct(onTime, sent),
    replies: replied.length, medianHours: round1(median(hours)), p90Hours: round1(percentile(hours, 0.9)),
    loomPct: share((k) => k.extras.loom), numbersPct: share((k) => k.extras.numbers), photosPct: share((k) => k.extras.photos),
    anyExtraPct: share((k) => k.extras.loom || k.extras.numbers || k.extras.photos),
  };
}

export interface WeekPoint { week: string; value: number | null; n: number }
/** Median reply time in hours for check-ins sent each week (Monday dates), null for a week with no replies. */
export function replyTrend(clients: CheckinClient[], weeks: string[]): WeekPoint[] {
  const byWeek = new Map<string, number[]>();
  for (const k of clients.flatMap((f) => f.checkins)) {
    if (!k.repliedAt || k.sentOn < weeks[0]!) continue;
    const w = mondayOf(k.sentOn);
    (byWeek.get(w) ?? byWeek.set(w, []).get(w)!).push(Math.max(0, hoursBetween(k.submittedAt, k.repliedAt)));
  }
  return weeks.map((w) => {
    const hs = byWeek.get(w) ?? [];
    return { week: w, value: round1(median(hs)), n: hs.length };
  });
}

/* ------------------------------ adherence ------------------------------ */

export interface AdherenceClient {
  clientId: string;
  startOn: string | null;
  endedOn: string | null;
  paused: Range[];
  /** sessions a week Rhys planned (0 = none planned) */
  planned: number;
  /** finished sessions per week, keyed by the Monday */
  sessions: Record<string, number>;
  habits: HabitDef[];
  /** habit ticks per week and habit: `${monday}|${habitId}` */
  ticks: Record<string, number>;
  /** they have published food targets */
  hasTargets: boolean;
  /** days with food logged per week, keyed by the Monday */
  foodDays: Record<string, number>;
}

/** The full weeks inside the range that have ended by today, as Monday dates. */
const weeksCache = new Map<string, { w: string; end: string }[]>();
function fullWeeksIn(r: Range, today: string): { w: string; end: string }[] {
  const key = `${r.from}|${r.to}|${today}`;
  let out = weeksCache.get(key);
  if (!out) {
    out = [];
    for (let w = mondayOf(r.from) < r.from ? addDays(mondayOf(r.from), 7) : r.from; addDays(w, 6) <= r.to && addDays(w, 6) < today; w = addDays(w, 7)) out.push({ w, end: addDays(w, 6) });
    if (weeksCache.size > 50) weeksCache.clear();
    weeksCache.set(key, out);
  }
  return out;
}

/** The full weeks inside the range that they were on the books and not paused for the whole of. */
export function countedWeeks(f: Pick<AdherenceClient, "startOn" | "endedOn" | "paused">, r: Range, today: string): string[] {
  if (!f.startOn) return [];
  return fullWeeksIn(r, today)
    .filter(({ w, end }) => w >= f.startOn! && !(f.endedOn && end >= f.endedOn) && !f.paused.some((p) => p.from <= end && p.to >= w))
    .map(({ w }) => w);
}

const habitDueInWeek = (h: HabitDef) => (h.days.length ? new Set(h.days.filter((d) => d >= 1 && d <= 7)).size : 7);

export interface ClientAdherence { clientId: string; sessions: { done: number; planned: number } | null; habits: { done: number; due: number } | null; food: { days: number; of: number } | null }

/** Sessions done of planned (each week capped at planned), habits ticked of due, food days of days. */
export function clientAdherence(f: AdherenceClient, r: Range, today: string): ClientAdherence {
  const weeks = countedWeeks(f, r, today);
  if (!weeks.length) return { clientId: f.clientId, sessions: null, habits: null, food: null };
  const sessions = f.planned > 0
    ? { done: weeks.reduce((n, w) => n + Math.min(f.planned, f.sessions[w] ?? 0), 0), planned: f.planned * weeks.length }
    : null;
  let hDone = 0, hDue = 0;
  for (const w of weeks) for (const h of f.habits) {
    const due = habitDueInWeek(h);
    hDue += due;
    hDone += Math.min(due, f.ticks[`${w}|${h.id}`] ?? 0);
  }
  const food = f.hasTargets ? { days: weeks.reduce((n, w) => n + Math.min(7, f.foodDays[w] ?? 0), 0), of: weeks.length * 7 } : null;
  return { clientId: f.clientId, sessions, habits: hDue ? { done: hDone, due: hDue } : null, food };
}

export interface AdherenceStats {
  sessions: { done: number; planned: number; pct: number | null };
  habits: { done: number; due: number; pct: number | null };
  food: { days: number; of: number; pct: number | null };
  /** clients counted for sessions */
  clients: number;
}
export function adherence(rows: ClientAdherence[]): AdherenceStats {
  const s = rows.filter((x) => x.sessions), h = rows.filter((x) => x.habits), f = rows.filter((x) => x.food);
  const sd = s.reduce((n, x) => n + x.sessions!.done, 0), sp = s.reduce((n, x) => n + x.sessions!.planned, 0);
  const hd = h.reduce((n, x) => n + x.habits!.done, 0), hu = h.reduce((n, x) => n + x.habits!.due, 0);
  const fd = f.reduce((n, x) => n + x.food!.days, 0), fo = f.reduce((n, x) => n + x.food!.of, 0);
  return {
    sessions: { done: sd, planned: sp, pct: pct(sd, sp) },
    habits: { done: hd, due: hu, pct: pct(hd, hu) },
    food: { days: fd, of: fo, pct: pct(fd, fo) },
    clients: s.length,
  };
}

export const BUCKETS = [
  { label: "Under 25%", lo: 0, hi: 24 },
  { label: "25 to 49%", lo: 25, hi: 49 },
  { label: "50 to 74%", lo: 50, hi: 74 },
  { label: "75 to 99%", lo: 75, hi: 99 },
  { label: "All planned", lo: 100, hi: 100 },
] as const;
/** How many clients did what share of their planned sessions (capped, so never over 100%). */
export function adherenceBuckets(rows: ClientAdherence[]): { label: string; n: number }[] {
  const shares = rows.filter((x) => x.sessions && x.sessions.planned > 0).map((x) => Math.floor((x.sessions!.done / x.sessions!.planned) * 100));
  return BUCKETS.map((b) => ({ label: b.label, n: shares.filter((v) => v >= b.lo && v <= b.hi).length }));
}

/** Of the clients with lifts to compare, how many have more of them up than not. */
export function liftsUp(rows: { up: number; of: number }[]): { up: number; of: number; pct: number | null } {
  const comparable = rows.filter((r) => r.of > 0);
  const up = comparable.filter((r) => r.up * 2 > r.of).length;
  return { up, of: comparable.length, pct: pct(up, comparable.length) };
}

/* ------------------------------ at risk, week by week ------------------------------ */

export interface RiskHistoryClient {
  clientId: string;
  name: string;
  /** the radar's start: the later of their start and the day they joined */
  startOn: string | null;
  joinedOn: string | null;
  stints: Stint[];
  paused: Range[];
  plannedPerWeek: number;
  sessions: Record<string, number>;
  habits: HabitDef[];
  ticks: Record<string, number>;
  checkinDueDay: number | null;
  questions: Question[];
  checkins: { dueOn: string; sentOn: string; answers: Record<string, unknown> | null }[];
  cancelledOn: string[];
}

/** The signals the history can replay. App opens aren't kept day by day, so that one's left out here. */
export const HISTORY_SIGNALS: SignalId[] = ["sessions", "habits", "checkins", "mood", "cancels"];

/** The radar reads at most this many full weeks back (2 recent + 4 before). */
const RADAR_WEEKS = 6;

/** Weekly counts as dates the radar's rules can read: n sessions in a week become n entries on its Monday. */
function asSessionDates(sessions: Record<string, number>, before: string): string[] {
  const out: string[] = [];
  for (let i = 1; i <= RADAR_WEEKS; i++) {
    const w = addDays(before, -7 * i);
    for (let n = sessions[w] ?? 0; n > 0; n--) out.push(w);
  }
  return out;
}
/** Weekly habit ticks as ticked days: the first due days of that week, up to the count. */
function asHabitDone(habits: HabitDef[], ticks: Record<string, number>, before: string): { day: string; key: string }[] {
  const out: { day: string; key: string }[] = [];
  for (let i = 1; i <= RADAR_WEEKS; i++) {
    const w = addDays(before, -7 * i);
    for (const h of habits) {
      let left = ticks[`${w}|${h.id}`] ?? 0;
      for (let d = 0; d < 7 && left > 0; d++) {
        if (h.days.length && !h.days.includes(d + 1)) continue;
        out.push({ day: addDays(w, d), key: h.id });
        left--;
      }
    }
  }
  return out;
}

/** The radar's "fell" rule (domain/coaching/radar.ts): the recent share at or under half the one before. */
const fell = (now: { n: number; of: number }, was: { n: number; of: number }) =>
  now.of > 0 && was.of > 0 && was.n > 0 && now.n / now.of <= (was.n / was.of) * DROP_SHARE;

/**
 * Whether the radar would have had them at risk on `day`, from what was logged before it. The
 * session and habit rules are the radar's, worked on the weekly counts directly (the radar only
 * reads whole weeks, so the answer's the same and it's quick enough to replay a year of Mondays).
 * `weeks` are the 6 full weeks before `day`, newest first.
 */
export function atRiskOn(f: RiskHistoryClient, day: string, weeks: string[] = lastWeeksBefore(day)): boolean {
  if (!f.startOn || !f.joinedOn || f.joinedOn > day) return false;
  if (!onBooks(f.stints, day) || pausedOn(f.paused, day)) return false;
  if (daysBetween(f.startOn, day) < FIRST_DAYS) return false;
  const ws = weeks.filter((w) => w >= f.startOn!);
  const recent = ws.slice(0, RECENT_WEEKS), before = ws.slice(RECENT_WEEKS);
  if (recent.length === RECENT_WEEKS && before.length >= 2) {
    if (f.plannedPerWeek > 0) {
      const count = (xs: string[]) => ({ n: xs.reduce((t, w) => t + Math.min(f.plannedPerWeek, f.sessions[w] ?? 0), 0), of: f.plannedPerWeek * xs.length });
      if (fell(count(recent), count(before))) return true;
    }
    if (f.habits.length) {
      const count = (xs: string[]) => {
        let n = 0, of = 0;
        for (const w of xs) for (const h of f.habits) { const due = habitDueInWeek(h); of += due; n += Math.min(due, f.ticks[`${w}|${h.id}`] ?? 0); }
        return { n, of };
      };
      if (fell(count(recent), count(before))) return true;
    }
  }
  // check-ins: the radar looks at the last 4 due days (with grace) and the last 3 sent
  const sent = f.checkins.filter((k) => k.sentOn < day);
  const near = addDays(day, -7 * (RECENT_WEEKS + BEFORE_WEEKS));
  if (checkinSignal({ startOn: f.startOn, checkinDueDay: f.checkinDueDay, checkins: sent.filter((k) => k.sentOn >= near || k.dueOn >= near) }, day)) return true;
  if (moodSignal({ questions: f.questions, checkins: sent })) return true;
  return !!cancelSignal({ cancelledOn: f.cancelledOn.filter((d) => d < day) }, day);
}

/** The 6 full Monday-to-Sunday weeks before `day`, newest first (as Monday dates). */
export function lastWeeksBefore(day: string): string[] {
  const m = mondayOf(day);
  return Array.from({ length: RECENT_WEEKS + BEFORE_WEEKS }, (_, i) => addDays(m, -7 * (i + 1)));
}

/**
 * Today's radar facts from the same weekly counts, for "at risk now": the radar only judges full
 * weeks, so weekly counts give it the same answer as Today (a habit ticked on a day it wasn't due
 * is the one thing that can differ).
 */
export function radarFactsNow(f: RiskHistoryClient, x: { status: string; lastSeenOn: string | null; snoozedUntil: string | null }, today: string): RadarFacts {
  const before = mondayOf(today);
  return {
    id: f.clientId, name: f.name, status: x.status, joined: !!f.joinedOn, startOn: f.startOn ?? today, lastSeenOn: x.lastSeenOn,
    plannedPerWeek: f.plannedPerWeek, sessionDates: asSessionDates(f.sessions, before), habits: f.habits, habitDone: asHabitDone(f.habits, f.ticks, before),
    checkinDueDay: f.checkinDueDay, questions: f.questions, checkins: f.checkins, cancelledOn: f.cancelledOn, snoozedUntil: x.snoozedUntil,
  };
}

/** How many the radar would have flagged, each Monday. */
export function riskByWeek(clients: RiskHistoryClient[], mondays: string[]): WeekPoint[] {
  return mondays.map((w) => {
    const weeks = lastWeeksBefore(w);
    const n = clients.filter((c) => atRiskOn(c, w, weeks)).length;
    return { week: w, value: n, n };
  });
}

/* ------------------------------ money (an estimate) ------------------------------ */

export interface MoneyEstimate {
  /** active clients with a price: their own, else their tier's */
  priced: number;
  /** active clients with neither */
  unpriced: number;
  monthlyPence: number | null;
  perClientPence: number | null;
  /** average months with Rhys of those who've left, times the average a client pays */
  lifetimePence: number | null;
  lifetimeMonths: number | null;
}

/**
 * From the prices Rhys typed in: each client's own (Set up → Payments), else their tier's. Never
 * from payments: there aren't any in the app.
 */
export function moneyEstimate(active: { tierId: string | null; pence?: number | null }[], prices: Record<string, number>, leftTenure: Tenure): MoneyEstimate {
  const priceOf = (c: { tierId: string | null; pence?: number | null }) => c.pence ?? (c.tierId ? prices[c.tierId] : undefined) ?? null;
  const paying = active.filter((c) => priceOf(c) != null);
  const total = paying.reduce((n, c) => n + priceOf(c)!, 0);
  const per = paying.length ? Math.round(total / paying.length) : null;
  const months = leftTenure.count && leftTenure.avgDays != null ? monthsOf(leftTenure.avgDays) : null;
  return {
    priced: paying.length, unpriced: active.length - paying.length,
    monthlyPence: paying.length ? total : null, perClientPence: per,
    lifetimePence: per != null && months != null ? Math.round(per * months) : null, lifetimeMonths: months,
  };
}

/** £1,234 (whole pounds) or £12.50. */
export function money(pence: number): string {
  const pounds = pence / 100;
  return `£${pounds.toLocaleString("en-GB", { minimumFractionDigits: Number.isInteger(pounds) ? 0 : 2, maximumFractionDigits: 2 })}`;
}

/** "£49" or "49.50" typed in, as pence. Null for anything that isn't a sensible monthly price. */
export function parsePrice(raw: string): number | null {
  const v = raw.trim().replace(/^£/, "").replace(/,/g, "");
  if (!/^\d{1,5}(\.\d{1,2})?$/.test(v)) return null;
  const p = Math.round(Number(v) * 100);
  return p >= 0 && p <= 1_000_000 ? p : null;
}

/* ------------------------------ words ------------------------------ */

const fmt = (v: number, unit: "%" | "" | "h") => `${Number.isInteger(v) ? v.toLocaleString("en-GB") : v.toFixed(1)}${unit}`;

/**
 * "up from 7%", "down from 7%", "the same as before", or "" when there's nothing to compare with.
 * Says what changed, never why.
 */
export function change(now: number | null, before: number | null, unit: "%" | "" | "h" = ""): string {
  if (now == null || before == null) return "";
  if (now === before) return `the same as ${unit === "%" || unit === "h" ? "before" : "the period before"}`;
  return `${now > before ? "up" : "down"} from ${fmt(before, unit)}`;
}

/** One sentence with the change on the end: "Churn's 4% this month, down from 7%." */
export function line(lead: string, now: number | null, before: number | null, unit: "%" | "" | "h" = ""): string {
  const c = change(now, before, unit);
  return c ? `${lead}, ${c}.` : `${lead}.`;
}

/** CSV with every cell quoted, and formulas defused (a leading = + - @ gets an apostrophe). */
export function toCsv(rows: (string | number | null)[][]): string {
  const cell = (v: string | number | null) => {
    if (v == null) return "";
    let s = String(v);
    if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };
  return rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}
