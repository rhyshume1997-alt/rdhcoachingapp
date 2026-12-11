import { checkinCharts, findPatterns, logCharts, type Chart, type ReviewCheckin } from "./checkin-insights";
import { DAY_LONG, weekdayOf, type HabitDef } from "./plans";
import { addDays } from "./roadmap";
import { fullWeeks, isMoodQuestion, type SignalId } from "./radar";

/**
 * "Patterns" on Rhys's Today, across active clients. Worked out fresh from logs every time; only
 * Rhys's "Got it" (hide this one for this client for 21 days) is stored.
 *
 * The rules:
 *  - a pattern is only said when the data shows it at least MIN_POINTS times;
 *  - nothing says one thing caused another ("around the same time" at most);
 *  - never bodyweight, body measurements or food; check-in number answers aren't read at all;
 *  - nothing ever praises extra sessions or extra volume: sessions are capped at planned, and a
 *    missed day only counts in a week where they did fewer than planned.
 *
 * Today only lists things worth a look (drops and misses). Ups stay on the check-in review.
 */

export const MIN_POINTS = 3;
export const DISMISS_DAYS = 21;
export const WEEKDAY_WEEKS = 6;
export const WEEKEND_WEEKS = 4;
/** weekend habit ticks this many points under the week, overall */
export const WEEKEND_GAP = 25;
/** steps down by this share or more on the 4 weeks before */
export const STEPS_DROP = 1 / 3;
/** logged step days needed in each 4-week window */
export const STEPS_DAYS = 7;

export interface PatternFacts {
  id: string;
  name: string;
  startOn: string;
  plannedPerWeek: number;
  /** 1 = Monday ... 7 = Sunday, the days they picked */
  trainingDays: number[];
  sessionDates: string[];
  habits: HabitDef[];
  habitDone: { day: string; key: string }[];
  /** submitted check-ins with the form they were sent on, any order */
  checkins: ReviewCheckin[];
  sleep: { day: string; hours: number }[];
  steps: { day: string; steps: number }[];
  /** pattern key -> last day it's hidden */
  dismissed: Record<string, string>;
}

export interface Pattern {
  /** stable for a client, so "Got it" keeps hiding it while the numbers move */
  key: string;
  text: string;
  /** the radar signal it would repeat, if any */
  overlaps?: SignalId;
}

/** Scale questions where a higher answer is better (stress, soreness, hunger and the like are left out). */
const LOW_IS_GOOD = /stress|sore|hung|crav|anx|pain|tired|fatigue|weigh|food|\beat|diet/i;
export const highIsGood = (q: { kind: string; id: string; label: string }) => q.kind === "scale" && !LOW_IS_GOOD.test(q.label) && !LOW_IS_GOOD.test(q.id);

const pct = (n: number, d: number) => Math.round((n / d) * 100);
const fmtInt = (n: number) => Math.floor(n).toLocaleString("en-GB");

/** "Misses Friday sessions most weeks (4 of the last 6)", for each picked day. */
export function weekdayMisses(f: Pick<PatternFacts, "startOn" | "plannedPerWeek" | "trainingDays" | "sessionDates">, today: string): Pattern[] {
  if (!(f.plannedPerWeek > 0) || !f.trainingDays.length) return [];
  const weeks = fullWeeks(today, WEEKDAY_WEEKS).filter((w) => w.from >= f.startOn);
  if (weeks.length < MIN_POINTS + 1) return [];
  const trained = new Set(f.sessionDates);
  const out: { day: number; missed: number }[] = [];
  for (const day of [...new Set(f.trainingDays)].sort()) {
    let missed = 0;
    for (const w of weeks) {
      const date = addDays(w.from, day - 1);
      const done = f.sessionDates.filter((d) => d >= w.from && d <= w.to).length;
      // they got their planned sessions in some other way: nothing was missed
      if (!trained.has(date) && done < f.plannedPerWeek) missed++;
    }
    if (missed >= MIN_POINTS && missed * 2 > weeks.length) out.push({ day, missed });
  }
  return out.sort((a, b) => b.missed - a.missed).slice(0, 2).map(({ day, missed }) => ({
    key: `weekday:${day}`, text: `Misses ${DAY_LONG[day - 1]} sessions most weeks (${missed} of the last ${weeks.length}).`,
  }));
}

/** "Energy's dropped", but "Recovery between sessions has dropped" (never "sessions's"). */
const hasDropped = (label: string) => { const l = label.trim().replace(/[?.:!]+$/, ""); return /s$/i.test(l) ? `${l} has dropped` : `${l}'s dropped`; };

/** "Energy's dropped 3 check-ins running": the last three answers each lower than the one before. */
export function runningDrops(f: Pick<PatternFacts, "checkins">): Pattern[] {
  const last = [...f.checkins].sort((a, b) => b.dueOn.localeCompare(a.dueOn)).slice(0, MIN_POINTS).reverse();
  if (last.length < MIN_POINTS) return [];
  const newest = last[last.length - 1]!.template.sections.flatMap((s) => s.questions);
  const out: Pattern[] = [];
  for (const q of newest.filter(highIsGood)) {
    const vs = last.map((c) => toNum(c.answers?.[q.id]));
    if (vs.some((v) => v == null)) continue;
    if (vs.every((v, i) => i === 0 || v! < vs[i - 1]!)) {
      out.push({ key: `drop:${q.id}`, text: `${hasDropped(q.label)} ${MIN_POINTS} check-ins running (${vs.join(", ")}).`, overlaps: isMoodQuestion(q) ? "mood" : undefined });
    }
  }
  return out;
}
const toNum = (v: unknown): number | null => {
  if (v == null || v === "" || typeof v === "boolean") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** "Habits slip at weekends": Saturday and Sunday ticks well under the week, in most of the last 4 weeks. */
export function weekendHabits(f: Pick<PatternFacts, "startOn" | "habits" | "habitDone">, today: string): Pattern | null {
  if (!f.habits.length) return null;
  const weeks = fullWeeks(today, WEEKEND_WEEKS).filter((w) => w.from >= f.startOn);
  if (weeks.length < MIN_POINTS) return null;
  const ticked = new Set(f.habitDone.map((h) => `${h.day}|${h.key}`));
  let wdN = 0, wdOf = 0, weN = 0, weOf = 0, lower = 0;
  for (const w of weeks) {
    let a = 0, aOf = 0, b = 0, bOf = 0;
    for (let d = w.from; d <= w.to; d = addDays(d, 1)) {
      const wd = weekdayOf(d);
      for (const h of f.habits) {
        if (h.days.length && !h.days.includes(wd)) continue;
        const hit = ticked.has(`${d}|${h.id}`) ? 1 : 0;
        if (wd >= 6) { bOf++; b += hit; } else { aOf++; a += hit; }
      }
    }
    if (aOf && bOf && b / bOf < a / aOf) lower++;
    wdN += a; wdOf += aOf; weN += b; weOf += bOf;
  }
  if (!wdOf || !weOf || lower < MIN_POINTS) return null;
  const wd = pct(wdN, wdOf), we = pct(weN, weOf);
  if (wd - we < WEEKEND_GAP) return null;
  return { key: "habits:weekend", text: `Habits slip at weekends: ${we}% ticked on Saturdays and Sundays, ${wd}% in the week (last ${weeks.length} weeks).` };
}

/** "Steps are down a third since last month": the last 4 weeks' daily average against the 4 before. */
export function stepsDown(f: Pick<PatternFacts, "steps">, today: string): Pattern | null {
  const end = addDays(today, -1);
  const mid = addDays(end, -27);
  const start = addDays(mid, -28);
  const now = f.steps.filter((s) => s.day >= mid && s.day <= end).map((s) => s.steps);
  const was = f.steps.filter((s) => s.day >= start && s.day < mid).map((s) => s.steps);
  if (now.length < STEPS_DAYS || was.length < STEPS_DAYS) return null;
  const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const a = avg(now), b = avg(was);
  if (!(b > 0) || (b - a) / b < STEPS_DROP) return null;
  return { key: "steps:down", text: `Steps are down ${Math.floor(((b - a) / b) * 100)}% on the 4 weeks before (about ${fmtInt(a)} a day, from ${fmtInt(b)}).` };
}

/**
 * The check-in review's own pattern finder, on the charts Today is allowed to use: scale answers
 * where higher is better, and logged sleep and habits. Only the drops are kept.
 */
export function insightPatterns(f: PatternFacts, today: string): Pattern[] {
  const end = addDays(today, -1);
  const scale = checkinCharts(f.checkins).filter((c) => c.scale && highIsGood({ kind: "scale", id: c.id, label: c.label }));
  const charts: Chart[] = [...scale, ...logCharts({ end, startedOn: f.startOn, sleep: f.sleep, habits: f.habits, habitDone: f.habitDone })];
  const lines = findPatterns(charts, { end, startedOn: f.startOn, trainingDays: f.trainingDays, sessionDates: f.sessionDates, sleep: f.sleep });
  const out: Pattern[] = [];
  for (const line of lines) {
    if (line.startsWith("Sleep was under 6h")) { out.push({ key: "sleep:missed", text: line }); continue; }
    const c = charts.find((x) => line.startsWith(`${x.label}: down `));
    if (!c) continue; // ups, and pairs (each one shows as its own drop)
    const q = f.checkins.flatMap((k) => k.template.sections.flatMap((s) => s.questions)).find((x) => x.id === c.id);
    out.push({ key: `trend:${c.id}`, text: line, overlaps: c.id === "log:habits" ? "habits" : q && isMoodQuestion(q) ? "mood" : undefined });
  }
  return out;
}

/** Everything for one client, without repeats and without what Rhys has said "Got it" to. */
export function spotPatterns(f: PatternFacts, today: string): Pattern[] {
  const all = [...weekdayMisses(f, today), ...runningDrops(f), ...insightPatterns(f, today)];
  const w = weekendHabits(f, today);
  if (w) all.push(w);
  const s = stepsDown(f, today);
  if (s) all.push(s);
  const seen = new Set<string>();
  const out: Pattern[] = [];
  for (const p of all) {
    // one line per question: "dropped 3 running" wins over "down since"
    const about = p.key.replace(/^(drop|trend):/, "q:");
    if (seen.has(about) || seen.has(p.key)) continue;
    seen.add(about); seen.add(p.key);
    const until = f.dismissed[p.key];
    if (until && until >= today) continue;
    out.push(p);
  }
  return out;
}

/** The last day a "Got it" hides a pattern. */
export const dismissUntil = (today: string) => addDays(today, DISMISS_DAYS - 1);

/** Pattern keys Rhys can send back: a short known prefix and nothing else. */
export const PATTERN_KEY_RE = /^(weekday:[1-7]|drop:[\w-]{1,40}|trend:(log:)?[\w-]{1,40}|habits:weekend|steps:down|sleep:missed)$/;
