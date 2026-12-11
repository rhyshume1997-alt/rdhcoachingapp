import { weekdayOf, type HabitDef, type Question } from "./plans";
import { addDays } from "./roadmap";

/**
 * "At risk" on Rhys's Today: clients who might be about to quit, from fixed rules on their logs.
 * Worked out fresh every time and never stored. Only the "Spoke to them" snooze is kept.
 *
 * Each signal is a plain rule with one threshold. The score is how many signals someone has.
 *  - app:      hasn't opened the app for APP_DAYS days or more
 *  - sessions: sessions done of planned (each week capped at planned) in the last 2 full weeks is
 *              half or less of the rate in the 4 full weeks before
 *  - habits:   habit ticks over the same windows, the same "half or less"
 *  - checkins: missed the last check-in, or 2 of the last 4
 *  - mood:     an energy, motivation, mood or how-did-the-week-go scale answer down MOOD_DROP
 *              points or more from the first to the last of the last 3 check-ins
 *  - cancels:  cancelled CANCELS sessions or more themselves in the last 30 days
 *
 * Never used: bodyweight, food, photos. Paused, archived and not-yet-joined clients are skipped,
 * and so is anyone in their first FIRST_DAYS days. Doing more than planned never counts for
 * anything. Clients never see any of this.
 */

export const APP_DAYS = 7;
export const FIRST_DAYS = 14;
export const RECENT_WEEKS = 2;
export const BEFORE_WEEKS = 4;
/** "fell by half or more": recent rate at or below this share of the rate before */
export const DROP_SHARE = 0.5;
export const MOOD_DROP = 3;
export const CANCELS = 2;
export const CANCEL_DAYS = 30;
export const SNOOZE_DAYS = 14;
/** a check-in sent this many days late still counts as sent; a due day is judged only after it */
export const CHECKIN_GRACE = 2;

export type SignalId = "app" | "sessions" | "checkins" | "habits" | "mood" | "cancels";
export const SIGNAL_COUNT = 6;
export interface Signal { id: SignalId; text: string }

export interface RadarFacts {
  id: string;
  name: string;
  /** Rhys's label for them (server only; the domain never words anything with it) */
  fullName?: string;
  status: string;
  joined: boolean;
  /** London date they started in the app: the later of their start date and the day they joined */
  startOn: string;
  /** London date the app was last opened, null if never */
  lastSeenOn: string | null;
  plannedPerWeek: number;
  /** one entry per finished session, London date */
  sessionDates: string[];
  habits: HabitDef[];
  /** ticked habits only */
  habitDone: { day: string; key: string }[];
  /** 1 = Monday ... 7 = Sunday; null when their tier has no check-in */
  checkinDueDay: number | null;
  /** the questions on their tier's published check-in now: only these are read */
  questions: Question[];
  /** submitted check-ins, any order */
  checkins: { dueOn: string; sentOn: string; answers: Record<string, unknown> | null }[];
  /** London dates of sessions they cancelled themselves */
  cancelledOn: string[];
  snoozedUntil: string | null;
}

export interface RiskRow { clientId: string; name: string; score: number; signals: Signal[]; /** Rhys's label for them: the full name from an import, else the first name */ fullName?: string }

export const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);
const mondayOf = (d: string) => addDays(d, 1 - weekdayOf(d));
const pct = (n: number, d: number) => Math.round((n / d) * 100);

/** The last `n` Monday-to-Sunday weeks that have ended, newest first. */
export function fullWeeks(today: string, n: number): { from: string; to: string }[] {
  const thisMonday = mondayOf(today);
  return Array.from({ length: n }, (_, i) => ({ from: addDays(thisMonday, -7 * (i + 1)), to: addDays(thisMonday, -7 * i - 1) }));
}

/** The two windows, keeping only whole weeks after they started. Null if there isn't enough to compare. */
function windows(f: Pick<RadarFacts, "startOn">, today: string) {
  const weeks = fullWeeks(today, RECENT_WEEKS + BEFORE_WEEKS).filter((w) => w.from >= f.startOn);
  const recent = weeks.slice(0, RECENT_WEEKS);
  const before = weeks.slice(RECENT_WEEKS);
  // two whole recent weeks, and at least two to compare them with
  return recent.length === RECENT_WEEKS && before.length >= 2 ? { recent, before } : null;
}

const fell = (now: { n: number; of: number }, was: { n: number; of: number }) =>
  now.of > 0 && was.of > 0 && was.n > 0 && now.n / now.of <= (was.n / was.of) * DROP_SHARE;

export function appSignal(f: Pick<RadarFacts, "lastSeenOn" | "startOn">, today: string): Signal | null {
  if (!f.lastSeenOn) return daysBetween(f.startOn, today) >= APP_DAYS ? { id: "app", text: "No app opens on record." } : null;
  const n = daysBetween(f.lastSeenOn, today);
  return n >= APP_DAYS ? { id: "app", text: `Hasn't opened the app for ${n} days.` } : null;
}

export function sessionSignal(f: Pick<RadarFacts, "startOn" | "plannedPerWeek" | "sessionDates">, today: string): Signal | null {
  const w = windows(f, today);
  if (!w || !(f.plannedPerWeek > 0)) return null;
  const count = (ws: { from: string; to: string }[]) => ({
    n: ws.reduce((s, x) => s + Math.min(f.plannedPerWeek, f.sessionDates.filter((d) => d >= x.from && d <= x.to).length), 0),
    of: f.plannedPerWeek * ws.length,
  });
  const now = count(w.recent), was = count(w.before);
  if (!fell(now, was)) return null;
  return { id: "sessions", text: `Sessions: ${now.n} of ${now.of} planned in the last 2 weeks, against ${was.n} of ${was.of} in the ${w.before.length} before.` };
}

function habitCount(f: Pick<RadarFacts, "habits" | "habitDone">, ws: { from: string; to: string }[]) {
  const ticked = new Set(f.habitDone.map((h) => `${h.day}|${h.key}`));
  let n = 0, of = 0;
  for (const w of ws) {
    for (let d = w.from; d <= w.to; d = addDays(d, 1)) {
      for (const h of f.habits) {
        if (h.days.length && !h.days.includes(weekdayOf(d))) continue;
        of++;
        if (ticked.has(`${d}|${h.id}`)) n++;
      }
    }
  }
  return { n, of };
}

export function habitSignal(f: Pick<RadarFacts, "startOn" | "habits" | "habitDone">, today: string): Signal | null {
  const w = windows(f, today);
  if (!w || !f.habits.length) return null;
  const now = habitCount(f, w.recent), was = habitCount(f, w.before);
  if (!fell(now, was)) return null;
  return { id: "habits", text: `Habits: ${pct(now.n, now.of)}% ticked in the last 2 weeks, down from ${pct(was.n, was.of)}% in the ${w.before.length} before.` };
}

/**
 * The check-in due days that can be judged now (newest first): after they started, and with the
 * grace days gone. A due day counts as sent if a check-in was sent for it, or sent up to
 * CHECKIN_GRACE days after it (a late one lands on the next week's due day).
 */
export function checkinMisses(f: Pick<RadarFacts, "startOn" | "checkinDueDay" | "checkins">, today: string, n = 4): { dueOn: string; missed: boolean }[] {
  if (f.checkinDueDay == null) return [];
  const out: { dueOn: string; missed: boolean }[] = [];
  let d = addDays(mondayOf(today), f.checkinDueDay - 1);
  while (out.length < n) {
    if (addDays(d, CHECKIN_GRACE) < today) {
      if (d < f.startOn) break;
      const due = d;
      const sent = f.checkins.some((c) => c.dueOn === due || (c.sentOn > due && c.sentOn <= addDays(due, CHECKIN_GRACE)));
      out.push({ dueOn: due, missed: !sent });
    }
    d = addDays(d, -7);
  }
  return out;
}

export function checkinSignal(f: Pick<RadarFacts, "startOn" | "checkinDueDay" | "checkins">, today: string): Signal | null {
  const last = checkinMisses(f, today);
  if (!last.length) return null;
  const missed = last.filter((x) => x.missed).length;
  if (missed >= 2 && missed === last.length) return { id: "checkins", text: `Missed all of the last ${missed} check-ins.` };
  if (missed >= 2) return { id: "checkins", text: `Missed ${missed} of the last ${last.length} check-ins${last[0]!.missed ? ", including the last one" : ""}.` };
  if (last[0]!.missed) return { id: "checkins", text: "Missed the last check-in." };
  return null;
}

/** Scale questions about how they're getting on. Ones where high is bad (stress, soreness, hunger) are left out. */
const MOOD = /energy|motivat|mood|enjoy|confiden|week|training|overall|how.*(going|feel)/i;
const INVERSE = /stress|sore|hung|tired|fatigue|pain|crav|anx|sleep|weigh|food|\beat|diet/i;
export const isMoodQuestion = (q: Pick<Question, "id" | "kind" | "label">) =>
  q.kind === "scale" && (MOOD.test(q.label) || MOOD.test(q.id)) && !INVERSE.test(q.label) && !INVERSE.test(q.id);

const num = (v: unknown): number | null => {
  if (v == null || v === "" || typeof v === "boolean") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

export function moodSignal(f: Pick<RadarFacts, "questions" | "checkins">): Signal | null {
  const last3 = [...f.checkins].sort((a, b) => b.dueOn.localeCompare(a.dueOn)).slice(0, 3).reverse();
  if (last3.length < 3) return null;
  const drops: string[] = [];
  for (const q of f.questions.filter(isMoodQuestion)) {
    const vs = last3.map((c) => num(c.answers?.[q.id]));
    if (vs.some((v) => v == null)) continue;
    const first = vs[0]!, end = vs[2]!;
    if (first - end >= MOOD_DROP) drops.push(`${q.label} ${first} to ${end}`);
  }
  if (!drops.length) return null;
  return { id: "mood", text: `${drops.join(", ")} over the last 3 check-ins.` };
}

export function cancelSignal(f: Pick<RadarFacts, "cancelledOn">, today: string): Signal | null {
  const since = addDays(today, -(CANCEL_DAYS - 1));
  const n = f.cancelledOn.filter((d) => d >= since && d <= today).length;
  return n >= CANCELS ? { id: "cancels", text: `Cancelled ${n} sessions in the last ${CANCEL_DAYS} days.` } : null;
}

/** Why someone's skipped, or null if they're judged. */
export function skipReason(f: Pick<RadarFacts, "status" | "joined" | "startOn" | "snoozedUntil">, today: string): "status" | "new" | "snoozed" | null {
  if (!f.joined || (f.status !== "active" && f.status !== "onboarding")) return "status";
  if (daysBetween(f.startOn, today) < FIRST_DAYS) return "new";
  if (f.snoozedUntil && f.snoozedUntil >= today) return "snoozed";
  return null;
}

export function radarSignals(f: RadarFacts, today: string): Signal[] {
  return [appSignal(f, today), sessionSignal(f, today), checkinSignal(f, today), habitSignal(f, today), moodSignal(f), cancelSignal(f, today)]
    .filter((s): s is Signal => s !== null);
}

/** Everyone with at least one signal, most signals first. */
export function atRiskList(clients: RadarFacts[], today: string): RiskRow[] {
  const out: RiskRow[] = [];
  for (const f of clients) {
    if (skipReason(f, today)) continue;
    const signals = radarSignals(f, today);
    if (signals.length) out.push({ clientId: f.id, name: f.name, score: signals.length, signals });
  }
  return out.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
}

/** The last day a "Spoke to them" snooze covers. */
export const snoozeUntil = (today: string) => addDays(today, SNOOZE_DAYS - 1);

/** wa.me with no number: WhatsApp asks Rhys who to send it to. A hello, nothing about their data. */
export function whatsAppHello(name: string): string {
  const first = name.trim().split(/\s+/)[0] || name;
  return `https://wa.me/?text=${encodeURIComponent(`Hi ${first}, how's things?`)}`;
}
