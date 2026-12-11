import { suggestNext, type Suggestion } from "../training/progression";
import { estimateOneRepMax } from "../training/records";
import { performedId, type ExerciseRef, type LoggedSet } from "../training/types";
import { badges, countedSessionDays, type GameFacts } from "./game";
import { addDays, type DatedSet } from "./motivation";

/**
 * Small hooks that make progress feel close: the next target, then vs now, plate talk and the
 * monthly Wrapped. All of it comes from real, completed working sets of the exercise actually done
 * (swaps count as the swapped-in exercise). Warm-ups and technique sets never count, nor do
 * bodyweight or assisted lifts. Nothing here is about volume, extra sessions or bodyweight, nothing
 * is random, and nothing is stored: it's worked out from the logs each time.
 */

/** A library exercise with the two extra facts these hooks need. */
export type HookRef = ExerciseRef & { incrementKg?: number; equipment?: string };

export interface LiftPoint { date: string; loadKg: number; reps: number }

const TECHNIQUE = new Set(["warmup", "restpause", "cluster", "drop"]);
const NOT_LOADED = new Set(["bodyweight", "assisted"]);
const e1 = (p: { loadKg: number; reps: number }) => estimateOneRepMax(p.loadKg, p.reps);
const byE1 = (a: LiftPoint, b: LiftPoint) => e1(b) - e1(a) || b.loadKg - a.loadKg || a.date.localeCompare(b.date);
const best = (xs: LiftPoint[]) => [...xs].sort(byE1)[0] ?? null;
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

/** "102.5kg", "1.25kg", "100kg". */
export const kg = (n: number) => `${Number(n.toFixed(2))}kg`;
export const setText = (p: { loadKg: number; reps: number }) => `${kg(p.loadKg)} × ${p.reps}`;

/** Can this set count? Done, loaded, a working set, 1 to 12 reps. */
function counts(s: Pick<LoggedSet, "type" | "completedAt" | "loadKg" | "reps">, ref: HookRef | undefined): boolean {
  return !!s.completedAt && !TECHNIQUE.has(s.type) && !!ref && !NOT_LOADED.has(ref.loading)
    && (s.loadKg ?? 0) > 0 && (s.reps ?? 0) >= 1 && (s.reps ?? 0) <= 12;
}

/** Real working sets per exercise actually done, as dated points. */
export function liftPoints(sets: DatedSet[], refs: Record<string, HookRef>): Record<string, LiftPoint[]> {
  const out: Record<string, LiftPoint[]> = {};
  for (const s of sets) {
    const id = performedId(s);
    if (!counts(s, refs[id])) continue;
    (out[id] ??= []).push({ date: s.date, loadKg: s.loadKg!, reps: s.reps! });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// 1. Next time

export interface NextTarget { exerciseId: string; name: string; loadKg: number; reps: number; reason: Suggestion["reason"] }

/**
 * The next target for the session's main lift(s), from Rhys's prescription on the set and the same
 * double progression the workout uses to prefill. Main lifts are the ones with a top set; if the
 * session has none, the first exercise done. At most two. Nothing when there's no prescription,
 * no increment, or nothing loaded to go on: a load is never made up.
 */
export function nextTargets(sets: LoggedSet[], refs: Record<string, HookRef>, max = 2): NextTarget[] {
  const firstSet = new Map<string, LoggedSet>();
  const hasTop = new Set<string>();
  for (const s of sets) {
    const id = performedId(s);
    if (!s.prescription || !counts(s, refs[id])) continue;
    if (s.type === "top") hasTop.add(id);
    const cur = firstSet.get(id);
    // the top set leads; otherwise the first working set
    if (!cur || (s.type === "top" && cur.type !== "top")) firstSet.set(id, s);
  }
  const order = [...firstSet.keys()];
  const main = hasTop.size ? order.filter((id) => hasTop.has(id)) : order.slice(0, 1);
  const out: NextTarget[] = [];
  for (const id of main.slice(0, max)) {
    const s = firstSet.get(id)!;
    const ref = refs[id]!;
    if (!ref.incrementKg || ref.incrementKg <= 0) continue;
    const next = suggestNext({ loadKg: s.loadKg!, reps: s.reps! }, s.prescription!, ref.incrementKg);
    if (!next || next.loadKg <= 0) continue;
    out.push({ exerciseId: id, name: ref.name, loadKg: next.loadKg, reps: next.reps, reason: next.reason });
  }
  return out;
}

export const nextText = (t: NextTarget) => `Next session: ${setText(t)} on ${t.name}`;

// ---------------------------------------------------------------------------------------------
// 2. Then vs now

export interface ThenNow { exerciseId: string; name: string; then: LiftPoint; now: LiftPoint; ago: string; pct: number }

/** The window "then" is picked from: the best set 8 to 16 weeks before today. */
export const THEN_WINDOW = { fromDays: 112, toDays: 56 } as const;
/** It only shows when the estimated max is up at least this much, with no less weight on the bar. */
export const MEANINGFUL = 0.05;

export function agoText(days: number): string {
  if (days >= 84) return `${Math.round(days / 30.44)} months ago`;
  return `${Math.round(days / 7)} weeks ago`;
}

/** The fixed comparison for one lift: best set 8–16 weeks ago vs `now`. Null unless it's moved meaningfully. */
export function thenAndNow(points: LiftPoint[], now: LiftPoint, today: string): { then: LiftPoint; ago: string; pct: number } | null {
  const lo = addDays(today, -THEN_WINDOW.fromDays), hi = addDays(today, -THEN_WINDOW.toDays);
  const then = best(points.filter((p) => p.date >= lo && p.date <= hi));
  if (!then) return null;
  const pct = e1(now) / e1(then) - 1;
  if (pct < MEANINGFUL || now.loadKg < then.loadKg) return null;
  return { then, ago: agoText(daysBetween(then.date, today)), pct };
}

/** For the finish screen: today's best set on each lift done, against 8–16 weeks ago. Biggest moves first. */
export function thenVsNowToday(history: DatedSet[], today: DatedSet[], refs: Record<string, HookRef>, date: string, max = 2): ThenNow[] {
  const past = liftPoints(history, refs), now = liftPoints(today, refs);
  const out: ThenNow[] = [];
  for (const [id, pts] of Object.entries(now)) {
    const n = best(pts);
    const t = n && thenAndNow(past[id] ?? [], n, date);
    if (t) out.push({ exerciseId: id, name: refs[id]!.name, now: n, ...t });
  }
  return sortMoves(out).slice(0, max);
}

/** For Progress: the best set in the last four weeks on each lift, against 8–16 weeks ago. */
export function thenVsNowRecent(sets: DatedSet[], refs: Record<string, HookRef>, today: string, max = 3): ThenNow[] {
  const out: ThenNow[] = [];
  for (const [id, pts] of Object.entries(liftPoints(sets, refs))) {
    const n = best(pts.filter((p) => p.date > addDays(today, -28) && p.date <= today));
    const t = n && thenAndNow(pts, n, today);
    if (t) out.push({ exerciseId: id, name: refs[id]!.name, now: n, ...t });
  }
  return sortMoves(out).slice(0, max);
}

const sortMoves = (xs: ThenNow[]) => xs.sort((a, b) => b.pct - a.pct || a.name.localeCompare(b.name));

export const thenText = (x: ThenNow) => `${cap(x.ago)}: ${x.name} ${setText(x.then)}.`;
export const nowText = (x: ThenNow, when = "Today") => `${when}: ${setText(x.now)}.`;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ---------------------------------------------------------------------------------------------
// 5. Plate talk

export type PlateKind = "barbell" | "plate_loaded";

/** Plates only make sense on a bar or a plate-loaded machine. Stacks, cables and dumbbells get nothing. */
export function plateKind(ref: HookRef | undefined): PlateKind | null {
  if (!ref) return null;
  if (ref.loading === "plate_loaded_per_side") return "plate_loaded";
  if (ref.loading === "bilateral_total" && /barbell|squat rack|smith|\brack\b/i.test(`${ref.equipment ?? ""} ${ref.name}`)) return "barbell";
  return null;
}

const PLATES = [20, 15, 10, 5, 2.5, 1.25];
const WORDS = ["", "a", "two", "three", "four", "five"];

/** "a 20kg plate", "two 20kg plates", "a 20kg and a 5kg plate". Null if it isn't plain plate maths. */
export function platesText(perSideKg: number): string | null {
  if (perSideKg < 5 || Math.abs(perSideKg / 1.25 - Math.round(perSideKg / 1.25)) > 1e-6) return null;
  let left = perSideKg;
  const used: [number, number][] = [];
  for (const p of PLATES) {
    const n = Math.floor(left / p + 1e-9);
    if (n) { used.push([p, n]); left -= n * p; }
  }
  const count = used.reduce((a, [, n]) => a + n, 0);
  if (left > 1e-6 || count > 4) return null;
  if (used.length === 1) { const [p, n] = used[0]!; return `${WORDS[n]} ${kg(p)} plate${n > 1 ? "s" : ""}`; }
  const parts = used.map(([p, n]) => `${WORDS[n]} ${kg(p)}`);
  return `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)} plate`;
}

/** A standard Olympic bar. */
export const BAR_KG = 20;

export interface PlateStack {
  /** kg on each side, heaviest first (what goes on the sleeve first) */
  plates: number[];
  perSideKg: number;
  /** the bar, for a barbell; 0 on a plate-loaded machine */
  barKg: number;
}

/**
 * What to load on each side for a weight, for the plate maths in the calculator. A barbell takes
 * off the 20kg bar and halves the rest; a plate-loaded machine's number is already per side. Null
 * when it isn't plain plate maths: nothing to load, or a weight the usual plates can't make exactly.
 */
export function platesPerSide(loadKg: number, kind: PlateKind): PlateStack | null {
  const barKg = kind === "barbell" ? BAR_KG : 0;
  const perSideKg = kind === "barbell" ? (loadKg - BAR_KG) / 2 : loadKg;
  if (!(perSideKg > 0) || Math.abs(perSideKg / 1.25 - Math.round(perSideKg / 1.25)) > 1e-6) return null;
  let left = perSideKg;
  const plates: number[] = [];
  for (const p of PLATES) while (left >= p - 1e-9) { plates.push(p); left -= p; }
  return left > 1e-6 ? null : { plates, perSideKg, barKg };
}

export interface PlateTalk { exerciseId: string; name: string; then: LiftPoint; now: LiftPoint; text: string }

/**
 * "That's a 20kg plate each side on Squat since you started." Then: the best set in their first two
 * weeks on the lift. Now: the heaviest set in the last four weeks for at least as many reps. Only
 * when the difference is plain plate maths; nothing if it isn't true.
 */
export function plateTalk(points: LiftPoint[], ref: HookRef, today: string): PlateTalk | null {
  const kind = plateKind(ref);
  if (!kind || !points.length) return null;
  const first = [...points].map((p) => p.date).sort()[0]!;
  // the same "first two weeks" as the Since you started table, so both quote the same set
  const then = best(points.filter((p) => daysBetween(first, p.date) < 14));
  if (!then) return null;
  const now = [...points].filter((p) => p.date > addDays(today, -28) && p.date <= today && p.reps >= then.reps && daysBetween(first, p.date) >= 14)
    .sort((a, b) => b.loadKg - a.loadKg || b.reps - a.reps)[0];
  if (!now) return null;
  const diff = now.loadKg - then.loadKg;
  const plates = platesText(kind === "barbell" ? diff / 2 : diff);
  if (!plates) return null;
  return { exerciseId: ref.id, name: ref.name, then, now, text: `That's ${plates} each side on ${ref.name} since you started.` };
}

export function plateTalks(sets: DatedSet[], refs: Record<string, HookRef>, today: string, max = 3): PlateTalk[] {
  const out: PlateTalk[] = [];
  for (const [id, pts] of Object.entries(liftPoints(sets, refs))) {
    const t = plateTalk(pts, refs[id]!, today);
    if (t) out.push(t);
  }
  return out.sort((a, b) => (b.now.loadKg - b.then.loadKg) - (a.now.loadKg - a.then.loadKg) || a.name.localeCompare(b.name)).slice(0, max);
}

// ---------------------------------------------------------------------------------------------
// 3. Monthly Wrapped

export type WrappedCard =
  | { kind: "sessions"; done: number; planned: number }
  | { kind: "prs"; count: number; top: { name: string; text: string }[] }
  | { kind: "jump"; name: string; then: LiftPoint; now: LiftPoint }
  | { kind: "badges"; titles: string[] }
  | { kind: "checkins"; count: number };

export interface Wrapped { month: string; name: string; from: string; to: string; cards: WrappedCard[] }

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** The month before `today`: first and last day. */
export function lastMonth(today: string): { month: string; from: string; to: string; name: string } {
  const to = addDays(`${today.slice(0, 7)}-01`, -1);
  const from = `${to.slice(0, 7)}-01`;
  return { month: to.slice(0, 7), from, to, name: MONTHS[Number(to.slice(5, 7)) - 1]! };
}

/**
 * Planned sessions in a date range: the weekly plan, pro rata for the days of each week that fall in
 * the range on or after they started. Rounded once at the end.
 */
export function plannedIn(from: string, to: string, planned: number, startedOn: string | null): number {
  let days = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) if (!startedOn || d >= startedOn) days++;
  return Math.round((planned * days) / 7);
}

/**
 * Last month, from the 1st: sessions done of planned (each week capped at the plan), PRs, the biggest
 * lift jump, badges earned and check-ins sent. A card with nothing in it is left out, never shown as
 * a zero. No bodyweight, no volume. Null when there's nothing to show.
 */
export function monthlyWrapped(f: GameFacts, refs: Record<string, HookRef> = f.refs): Wrapped | null {
  const m = lastMonth(f.today);
  if (f.startedOn && f.startedOn > m.to) return null;
  const inMonth = (d: string | null) => !!d && d >= m.from && d <= m.to;
  const cards: WrappedCard[] = [];

  // the weekly cap runs over whole weeks, so days from a week that started last month count first
  const counted = countedSessionDays(f.trainedDays, f.planned, f.startedOn, m.to).filter(inMonth);
  const planned = plannedIn(m.from, m.to, f.planned, f.startedOn);
  if (counted.length && planned > 0) cards.push({ kind: "sessions", done: Math.min(counted.length, planned), planned });

  const prs = f.records.filter((r) => inMonth(r.date));
  if (prs.length) {
    const latest = new Map<string, (typeof prs)[number]>();
    for (const r of prs) latest.set(r.exerciseId, r);
    const top = [...latest.values()].sort((a, b) => b.record.loadKg - a.record.loadKg || a.name.localeCompare(b.name)).slice(0, 3)
      .map((r) => ({ name: r.name, text: setText(r.record) }));
    cards.push({ kind: "prs", count: prs.length, top });
  }

  let jump: { name: string; then: LiftPoint; now: LiftPoint; pct: number } | null = null;
  for (const [id, pts] of Object.entries(liftPoints(f.sets, refs))) {
    const before = best(pts.filter((p) => p.date < m.from));
    const during = best(pts.filter((p) => inMonth(p.date)));
    if (!before || !during) continue;
    const pct = e1(during) / e1(before) - 1;
    if (pct > 0 && during.loadKg >= before.loadKg && (!jump || pct > jump.pct || (pct === jump.pct && refs[id]!.name < jump.name))) {
      jump = { name: refs[id]!.name, then: before, now: during, pct };
    }
  }
  if (jump) cards.push({ kind: "jump", name: jump.name, then: jump.then, now: jump.now });

  const earned = badges(f).filter((b) => inMonth(b.earnedOn)).map((b) => b.title);
  if (earned.length) cards.push({ kind: "badges", titles: earned });

  const sent = f.checkins.filter(inMonth).length;
  if (sent) cards.push({ kind: "checkins", count: sent });

  return cards.length ? { month: m.month, name: m.name, from: m.from, to: m.to, cards } : null;
}

/** Wrapped is on Today for the first week of the month; it stays on Progress all month. */
export const wrappedOnToday = (today: string) => Number(today.slice(8, 10)) <= 7;
