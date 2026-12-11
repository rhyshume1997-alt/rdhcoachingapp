import { applyToBests, detectRecords, estimateOneRepMax, fmtKg, headlineRecord, type ExerciseBests, type PersonalRecord } from "../training/records";
import type { LoadingConvention, LoggedSet, SetType } from "../training/types";
import { strengthSinceStart } from "./progress";

/**
 * Proof for Rhys's marketing: wins worked out from what clients logged, suggestions for when to
 * ask for a few words or a Google review, and the captions and story cards Rhys gets once a client
 * says yes.
 *
 * Rules (from the brief):
 *  - Wins quote real logged sets. Warm-ups and technique sets (rest-pause, cluster, drop, myo-reps)
 *    never count, and a first ever set is never a record.
 *  - Never bodyweight, photos, food or volume, and never extra sessions. Weeks on plan count
 *    sessions only up to the planned number.
 *  - Suggestions only. Nothing reaches a client until Rhys taps, and nothing is usable until the
 *    client says yes. They can take it back any time.
 *  - Review asks go the same way to everyone. Google's rules ban review gating (only asking happy
 *    clients), so nothing here looks at stars, answers or mood to decide who gets asked.
 */

export type AskKind = "testimonial" | "win" | "review";
export type TestimonialUse = "first_name" | "anonymous" | "private";
export type WinUse = "first_name" | "anonymous" | "no";
export type ProofUse = TestimonialUse | WinUse;
export type ProofStatus = "asked" | "yes" | "no" | "withdrawn" | "seen";
export type WinKind = "pr" | "lift" | "goal" | "weeks";

export const TESTIMONIAL_USES: TestimonialUse[] = ["first_name", "anonymous", "private"];
export const WIN_USES: WinUse[] = ["first_name", "anonymous", "no"];
export const isUsable = (u: ProofUse | null | undefined): u is "first_name" | "anonymous" => u === "first_name" || u === "anonymous";

/** The words the client picks from. Fixed, so everyone's asked the same way. */
export const USE_LABEL: Record<AskKind, Partial<Record<ProofUse, string>>> = {
  testimonial: { first_name: "Rhys can use this with my first name", anonymous: "Rhys can use this without my name", private: "Just for Rhys" },
  win: { first_name: "With your first name", anonymous: "Without your name", no: "No thanks" },
  review: {},
};

/* ---------------- sets and wins ---------------- */

export interface ProofSet { id: string; exerciseId: string; date: string; type: SetType | "myorep"; loadKg: number | null; reps: number | null }
export interface ProofExercise { id: string; name: string; loading: LoadingConvention }
export interface ProofGoal { id: string; title: string; exerciseId: string; targetKg: number; reps: number; setOn: string }

/** What Rhys would share, fixed when he asks. Lift numbers and weeks on plan only, by design: there's no field for anything else. */
export interface WinSnapshot {
  kind: WinKind;
  /** the lift, the goal, or "On plan" */
  title: string;
  /** the set or the number, e.g. "100kg × 5" or "12 weeks" */
  big: string;
  /** for a lift since starting: where it began, e.g. "80kg × 5" */
  from?: string;
  detail: string;
  date: string;
  /** one line, as the client sees it in the ask */
  text: string;
}
export interface ProofWin extends WinSnapshot { key: string; clientId: string }

/** Technique and warm-up sets add reps across mini-sets or aren't working sets: they never count. */
const NOT_COUNTED = new Set(["warmup", "restpause", "cluster", "drop", "myorep"]);
const counts = (s: ProofSet) => !NOT_COUNTED.has(s.type) && (s.reps ?? 0) > 0;
const weighted = (ex: ProofExercise) => ex.loading !== "bodyweight" && ex.loading !== "assisted";

export const fmtSet = (loadKg: number | null, reps: number) => (loadKg != null && loadKg > 0 ? `${fmtKg(loadKg)} × ${reps}` : `${reps} reps`);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const fmtDay = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;
const fmtMonth = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;

const DAY_MS = 86_400_000;
export const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / DAY_MS);
const mondayOf = (iso: string) => addDays(iso, -((new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7));

const asLogged = (s: ProofSet): LoggedSet => ({ id: s.id, exerciseId: s.exerciseId, setIndex: 0, type: s.type === "myorep" ? "restpause" : s.type, loadKg: s.loadKg, reps: s.reps, completedAt: `${s.date}T12:00:00Z` });

/**
 * Personal records, from the existing PR rules in `training/records.ts`. Each day's sets are
 * judged against everything before that day, so warming up to a top set on day one isn't a PR,
 * and a first ever session never has one. One record per lift per day: the best of the day.
 */
export function prWins(clientId: string, sets: ProofSet[], exercises: Record<string, ProofExercise>): ProofWin[] {
  const byDay = new Map<string, ProofSet[]>();
  for (const s of [...sets].filter(counts).sort((a, b) => a.date.localeCompare(b.date))) {
    if (!exercises[s.exerciseId]) continue;
    const k = `${s.date}|${s.exerciseId}`;
    (byDay.get(k) ?? byDay.set(k, []).get(k)!).push(s);
  }
  const bests = new Map<string, ExerciseBests>();
  const out: ProofWin[] = [];
  for (const [k, day] of byDay) {
    const [date, exId] = k.split("|") as [string, string];
    const ex = exercises[exId]!;
    const ref = { id: ex.id, name: ex.name, loading: ex.loading };
    const before = bests.get(exId) ?? { heaviest: null, e1rm: null, repsAtLoad: new Map() };
    let top: { r: PersonalRecord; s: ProofSet } | null = null;
    const rank = (r: PersonalRecord) => ["heaviest", "e1rm", "reps_at_load"].indexOf(r.kind);
    for (const s of day) {
      const r = headlineRecord(detectRecords(asLogged(s), ref, before));
      if (!r) continue;
      const better = !top || rank(r) < rank(top.r) || (rank(r) === rank(top.r) && estimateOneRepMax(r.loadKg || 1, r.reps) > estimateOneRepMax(top.r.loadKg || 1, top.r.reps));
      if (better) top = { r, s };
    }
    let next = before;
    for (const s of day) next = applyToBests(next, asLogged(s), ref);
    bests.set(exId, next);
    if (!top) continue;
    const { r, s } = top;
    const big = fmtSet(weighted(ex) ? s.loadKg : null, r.reps);
    const detail = r.kind === "heaviest" ? `Heaviest yet. Was ${fmtKg(r.previous ?? 0)}.`
      : r.kind === "e1rm" ? "Strongest set yet."
      : weighted(ex) ? `Most reps at this weight. Was ${r.previous}.` : `Most reps yet. Was ${r.previous}.`;
    out.push({ key: `pr:${s.id}`, clientId, kind: "pr", title: ex.name, big, detail, date, text: `${ex.name}: ${big}. ${detail}` });
  }
  return out;
}

/**
 * A lift since starting: their best set in the first two weeks against their best in the last
 * four (the same rule as the Progress page). Only weighted lifts, only if it's gone up by 5% or
 * more, and only once there's at least four weeks between them.
 */
export function liftWins(clientId: string, sets: ProofSet[], exercises: Record<string, ProofExercise>, today: string): ProofWin[] {
  const byEx = new Map<string, { date: string; loadKg: number; reps: number }[]>();
  for (const s of sets) {
    const ex = exercises[s.exerciseId];
    if (!ex || !weighted(ex) || !counts(s) || !s.loadKg || s.loadKg <= 0 || (s.reps ?? 0) > 12) continue;
    (byEx.get(ex.id) ?? byEx.set(ex.id, []).get(ex.id)!).push({ date: s.date, loadKg: s.loadKg, reps: s.reps! });
  }
  const out: ProofWin[] = [];
  for (const [id, points] of byEx) {
    const ex = exercises[id]!;
    const ch = strengthSinceStart({ exerciseId: id, name: ex.name, points }, today);
    if (!ch || ch.changePct < 5 || daysBetween(ch.then.date, ch.now.date) < 28) continue;
    const from = fmtSet(ch.then.loadKg, ch.then.reps), big = fmtSet(ch.now.loadKg, ch.now.reps);
    out.push({
      key: `lift:${id}:${ch.now.date}:${ch.now.loadKg}x${ch.now.reps}`, clientId, kind: "lift", title: ex.name, from, big,
      detail: `Since ${fmtMonth(ch.then.date)}`, date: ch.now.date, text: `${ex.name}: ${from} → ${big}`,
    });
  }
  return out;
}

/** A lift goal is hit by the first logged set, on or after the day it was set, at the weight for the reps. */
export function goalWins(clientId: string, goals: ProofGoal[], sets: ProofSet[], exercises: Record<string, ProofExercise>): ProofWin[] {
  const out: ProofWin[] = [];
  const sorted = [...sets].filter(counts).sort((a, b) => a.date.localeCompare(b.date));
  for (const g of goals) {
    const ex = exercises[g.exerciseId];
    if (!ex || !weighted(ex)) continue;
    const s = sorted.find((x) => x.exerciseId === g.exerciseId && x.date >= g.setOn && (x.loadKg ?? 0) >= g.targetKg && (x.reps ?? 0) >= g.reps);
    if (!s) continue;
    const big = fmtSet(s.loadKg, s.reps!);
    out.push({ key: `goal:${g.id}`, clientId, kind: "goal", title: g.title, big, detail: `Goal hit, ${fmtDay(s.date)}`, date: s.date, text: `${g.title}: done, ${big}` });
  }
  return out;
}

const PLAN_MILESTONES = [4, 8, 12, 26, 52, 104];

/**
 * Full weeks (Monday to Sunday) in a row, up to last week, with at least the planned sessions done.
 * Training days only: more sessions than planned earn nothing extra. Rest days never break it.
 */
export function weeksOnPlan(sessionDays: string[], plannedPerWeek: number, today: string): { weeks: number; since: string } | null {
  const planned = Math.min(7, Math.floor(plannedPerWeek));
  if (planned < 1 || !sessionDays.length) return null;
  const days = new Set(sessionDays);
  const first = mondayOf([...days].sort()[0]!);
  let week = addDays(mondayOf(today), -7);
  let weeks = 0;
  while (week >= first) {
    let n = 0;
    for (let i = 0; i < 7; i++) if (days.has(addDays(week, i))) n++;
    if (n < planned) break;
    weeks++;
    week = addDays(week, -7);
  }
  return weeks ? { weeks, since: addDays(week, 7) } : null;
}

/** Weeks on plan as a win, rounded down to a fixed milestone (4, 8, 12, 26, 52, 104). */
export function weeksWin(clientId: string, run: { weeks: number; since: string } | null): ProofWin | null {
  if (!run) return null;
  const m = [...PLAN_MILESTONES].reverse().find((x) => run.weeks >= x);
  if (!m) return null;
  return {
    key: `weeks:${run.since}:${m}`, clientId, kind: "weeks", title: "On plan", big: `${m} weeks`, detail: "In a row, no gaps",
    date: addDays(run.since, m * 7 - 1), text: `${m} weeks on plan in a row`,
  };
}

export interface ClientLog {
  clientId: string;
  sets: ProofSet[];
  exercises: Record<string, ProofExercise>;
  goals: ProofGoal[];
  sessionDays: string[];
  plannedPerWeek: number;
}

/** Every win for one client, newest first. Only from logs: no bodyweight, photos, food or volume ever goes in. */
export function proofWins(log: ClientLog, today: string): ProofWin[] {
  const wk = weeksWin(log.clientId, weeksOnPlan(log.sessionDays, log.plannedPerWeek, today));
  return [
    ...prWins(log.clientId, log.sets, log.exercises),
    ...liftWins(log.clientId, log.sets, log.exercises, today),
    ...goalWins(log.clientId, log.goals, log.sets, log.exercises),
    ...(wk ? [wk] : []),
  ].filter((w) => !winProblem(w)).sort((a, b) => b.date.localeCompare(a.date) || a.key.localeCompare(b.key));
}

/** Words that never go in anything shareable. Postgres checks a win snapshot for them too. */
const NEVER_SHARED = /(body ?weight|body ?fat|weigh-?in|calorie|kcal|macro|protein|carb|volume|tonnage|photo|\bstones?\b|\blbs?\b)/i;
export function winProblem(w: Pick<WinSnapshot, "kind" | "title" | "big" | "detail" | "text"> & { from?: string }): string | null {
  if (!(["pr", "lift", "goal", "weeks"] as WinKind[]).includes(w.kind)) return "Only lifts and weeks on plan can be shared.";
  if ([w.title, w.big, w.detail, w.text, w.from ?? ""].some((t) => NEVER_SHARED.test(t))) return "Bodyweight, photos, food and volume are never shared.";
  return null;
}

/* ---------------- when to ask ---------------- */

export type MilestoneKind = "weeks" | "goal" | "pr";
export interface Milestone { key: string; kind: MilestoneKind; date: string; label: string }

export interface ClientProofFacts {
  clientId: string;
  name: string;
  joined: boolean;
  /** when they started with Rhys; first logged session if it isn't set */
  startedOn: string | null;
  firstActivity: string | null;
  wins: ProofWin[];
}

export const WEEKS_WITH = [12, 26, 52, 104, 156];
/** A milestone is worth an ask for this long after it happens. */
export const MILESTONE_WINDOW_DAYS = 28;
export const PR_WINDOW_DAYS = 14;
/** After asking someone for a few words, wait this long before suggesting it again. */
export const TESTIMONIAL_COOLDOWN_DAYS = 90;

const firstName = (n: string) => n.trim().split(/\s+/)[0] ?? n;

/** Fixed milestones only: weeks with Rhys, a goal hit, a real PR. Never bodyweight, volume or extra sessions. */
export function milestonesFor(f: ClientProofFacts, today: string): Milestone[] {
  const out: Milestone[] = [];
  const start = f.startedOn ?? f.firstActivity;
  if (start) {
    for (const w of WEEKS_WITH) {
      const date = addDays(start, w * 7);
      const ago = daysBetween(date, today);
      if (ago >= 0 && ago <= MILESTONE_WINDOW_DAYS) out.push({ key: `weeks:${w}`, kind: "weeks", date, label: `${w} weeks with you` });
    }
  }
  for (const g of f.wins.filter((w) => w.kind === "goal")) {
    const ago = daysBetween(g.date, today);
    if (ago >= 0 && ago <= MILESTONE_WINDOW_DAYS) out.push({ key: g.key, kind: "goal", date: g.date, label: `Hit their goal: ${g.title}` });
  }
  const pr = f.wins.filter((w) => w.kind === "pr" && daysBetween(w.date, today) >= 0 && daysBetween(w.date, today) <= PR_WINDOW_DAYS)[0];
  if (pr) out.push({ key: pr.key, kind: "pr", date: pr.date, label: `PR: ${pr.title}, ${pr.big}` });
  return out.filter((m) => ALLOWED_MILESTONES.has(m.kind)).sort((a, b) => b.date.localeCompare(a.date));
}
const ALLOWED_MILESTONES = new Set<string>(["weeks", "goal", "pr"]);

export interface PastAsk { clientId: string; kind: AskKind; askedAt: string; open: boolean }
export interface AskSuggestion { key: string; clientId: string; name: string; ask: "testimonial" | "review"; text: string; why: string; milestone: Milestone }

/**
 * What Rhys might ask, worked out fresh. The newest milestone per client, for a few words and (if
 * Rhys has saved his link) a Google review. A dismissed one stays hidden. Someone with an open ask,
 * or asked for words in the last 90 days, isn't suggested again; a review is asked for once.
 *
 * Review gating is banned by Google: nothing here reads stars, answers or anything about how happy
 * someone is. Everyone who reaches a milestone is suggested the same way.
 */
export function askSuggestions(clients: ClientProofFacts[], ctx: { today: string; dismissed: Set<string>; asks: PastAsk[]; reviewLink: boolean }): AskSuggestion[] {
  const out: AskSuggestion[] = [];
  for (const c of clients) {
    if (!c.joined) continue;
    const m = milestonesFor(c, ctx.today)[0];
    if (!m) continue;
    const mine = ctx.asks.filter((a) => a.clientId === c.clientId);
    const first = firstName(c.name);
    const words = mine.some((a) => a.kind === "testimonial" && (a.open || daysBetween(a.askedAt.slice(0, 10), ctx.today) < TESTIMONIAL_COOLDOWN_DAYS));
    const tKey = `testimonial:${c.clientId}:${m.key}`;
    if (!words && !ctx.dismissed.has(tKey)) out.push({ key: tKey, clientId: c.clientId, name: c.name, ask: "testimonial", text: `Ask ${first} for a few words?`, why: m.label, milestone: m });
    const rKey = `review:${c.clientId}:${m.key}`;
    if (ctx.reviewLink && !mine.some((a) => a.kind === "review") && !ctx.dismissed.has(rKey)) {
      out.push({ key: rKey, clientId: c.clientId, name: c.name, ask: "review", text: `Ask ${first} for a Google review?`, why: m.label, milestone: m });
    }
  }
  return out.sort((a, b) => b.milestone.date.localeCompare(a.milestone.date) || a.name.localeCompare(b.name));
}

/* ---------------- answers ---------------- */

export interface AskState { kind: AskKind; answeredAt: string | null; use: ProofUse | null; withdrawnAt: string | null }

export function askStatus(a: AskState): ProofStatus {
  if (!a.answeredAt) return "asked";
  if (a.kind === "review") return "seen";
  if (isUsable(a.use)) return "yes";
  return a.withdrawnAt ? "withdrawn" : "no";
}

export const STATUS_LABEL: Record<ProofStatus, string> = { asked: "Asked", yes: "Yes", no: "No", withdrawn: "Withdrawn", seen: "Seen" };

/** First name with their yes to it; otherwise "A client". Never the name without that yes. */
export function shownAs(use: ProofUse | null, name: string): string | null {
  return use === "first_name" ? firstName(name) : null;
}

/* ---------------- Rhys's Google review link ---------------- */

const REVIEW_HOSTS = ["google.com", "g.page", "goo.gl"];

/**
 * The links that open Google's review form for a business, and nothing else (no redirects through
 * google.com/url, no Sites pages). The same rule as proof_setting's check in Postgres (0028), so a
 * link this takes can always be saved.
 */
export const REVIEW_LINK_RE = new RegExp(
  "^https://(g\\.page/r/[A-Za-z0-9_-]{1,100}(/review)?/?(\\?[A-Za-z0-9_.~=&%+-]{0,200})?"
  + "|search\\.google\\.com/local/writereview\\?[A-Za-z0-9_.~=&%+-]{1,250}"
  + "|maps\\.app\\.goo\\.gl/[A-Za-z0-9_-]{1,100}/?(\\?[A-Za-z0-9_.~=&%+-]{0,200})?)$",
);

/**
 * The link as it's stored: host in lower case, no default port, no #fragment. Null if it isn't a
 * link at all; check it with reviewLinkProblem().
 */
export function normaliseReviewLink(raw: string): string | null {
  const s = raw.trim();
  if (!s || s.length > 300 || /\s/.test(s)) return null;
  try {
    const u = new URL(s);
    u.hash = "";
    return u.toString();
  } catch {
    return null;
  }
}

/** https only, Google's review form for a business (g.page/r/…, search.google.com/local/writereview…, maps.app.goo.gl/…). */
export function reviewLinkProblem(raw: string): string | null {
  const s = raw.trim();
  if (!s) return "Paste your Google review link.";
  if (s.length > 300 || /\s/.test(s)) return "That doesn't look like a link.";
  let u: URL;
  try { u = new URL(s); } catch { return "That doesn't look like a link."; }
  if (u.protocol !== "https:") return "It needs to start with https://";
  if (u.username || u.password || u.port) return "That doesn't look like a Google link.";
  const h = u.hostname.toLowerCase();
  if (!REVIEW_HOSTS.some((d) => h === d || h.endsWith(`.${d}`))) return "It needs to be a Google link (g.page, google.com or goo.gl).";
  const norm = normaliseReviewLink(s);
  if (!norm || norm.length > 300 || !REVIEW_LINK_RE.test(norm)) {
    return "Use the link that opens your review form: it starts g.page/r/, search.google.com/local/writereview or maps.app.goo.gl/. In your Business Profile, tap Ask for reviews and copy that link.";
  }
  return null;
}

/* ---------------- what Rhys gets once they say yes ---------------- */

export type ProofItem = { kind: "testimonial"; quote: string } | { kind: "win"; win: WinSnapshot };

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/**
 * A caption for Rhys to edit, in Rhys's voice: plain, short, no hype. It quotes the real set or
 * the client's own words, and the first name only if they said so (`who` is null otherwise).
 */
export function captionFor(item: ProofItem, who: string | null): string {
  const them = who ?? "One of my clients";
  if (item.kind === "testimonial") {
    return [`"${item.quote.trim()}"`, who ? who : "One of my clients", "Want a hand with yours? Send me a message."].join("\n\n");
  }
  const w = item.win;
  const line = (() => {
    switch (w.kind) {
      case "pr": return `${them} hit ${w.big} on ${w.title.toLowerCase()}. ${w.detail.startsWith("Heaviest") ? "Heaviest yet." : "That's a PR."}`;
      case "lift": return `${who ? `${who}'s` : "A client's"} ${w.title.toLowerCase()}: ${w.from} when we started. ${w.big} now.`;
      case "goal": return `${them} set out to hit ${w.title}. Done: ${w.big}.`;
      case "weeks": return `${them}: ${w.big} on plan in a row.`;
    }
  })();
  const close: Record<WinKind, string> = {
    pr: "Nothing clever. The plan, done properly.",
    lift: "No shortcuts. The plan, done most weeks.",
    goal: "That's what a plan's for.",
    weeks: "Turning up is the bit that changes things.",
  };
  return `${line}\n\n${close[w.kind]}`;
}

/** What goes on the 1080×1920 story. There are no fields for bodyweight, photos or food. */
export interface StoryCard {
  kind: WinKind | "testimonial";
  eyebrow: string;
  title: string;
  big: string;
  from?: string;
  detail: string;
  /** first name with their yes, otherwise "A client" */
  who: string;
}

export function storyFor(item: ProofItem, who: string | null): StoryCard {
  const shown = who ?? "A client";
  if (item.kind === "testimonial") return { kind: "testimonial", eyebrow: "In their words", title: "", big: clip(item.quote.trim(), 320), detail: "", who: shown };
  const w = item.win;
  const eyebrow: Record<WinKind, string> = { pr: "New PR", lift: "Since starting", goal: "Goal hit", weeks: "On plan" };
  return { kind: w.kind, eyebrow: eyebrow[w.kind], title: w.title, big: w.big, ...(w.from ? { from: w.from } : {}), detail: w.detail, who: shown };
}
