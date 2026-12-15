/**
 * Shred 8 nudges: short notifications in Rhys's words that keep people moving. Plain rules only, so
 * they're tested without a database. Rhys edits each one's words and time and can turn each off.
 * Words never carry a number or health data (a notification can show on a lock screen), only {name}.
 * The weekly check-in reminder and the missed check-in nudge are Rhys's existing Reminders (they
 * already follow each person's check-in day), so they aren't repeated here.
 */
import { wordingProblems } from "./group-logins";

export type NudgeKind = "start" | "stopped" | "retest7" | "retest8" | "finish";
export interface NudgeSetting { kind: NudgeKind; enabled: boolean; title: string; body: string; hour: number; gapDays: number; repeatDays: number }

export const NUDGE_KINDS: NudgeKind[] = ["start", "stopped", "retest7", "retest8", "finish"];
export const NUDGE_INFO: Record<NudgeKind, { name: string; when: string }> = {
  start: { name: "Start of week 1", when: "Monday of week 1: pick your 2 or 3 lifts and run the test" },
  stopped: { name: "Stopped tracking", when: "Only for people tracking in this app: when they've gone a few days without logging food" },
  retest7: { name: "Re-test coming (week 7)", when: "Monday of week 7: the re-test is coming and what to do" },
  retest8: { name: "Re-test week (week 8)", when: "Monday of week 8: it's re-test week" },
  finish: { name: "End of week 8", when: "The last day: their before and after is ready" },
};

export const DEFAULT_NUDGES: NudgeSetting[] = [
  { kind: "start", enabled: true, hour: 9, gapDays: 2, repeatDays: 3,
    title: "Shred 8 starts today", body: "Morning {name}, pick your 2 or 3 lifts and do your first test this week, it takes about 10 minutes" },
  { kind: "stopped", enabled: true, hour: 10, gapDays: 2, repeatDays: 3,
    title: "How's it going?", body: "Hey {name}, you've not tracked for a couple of days, what got in the way?" },
  { kind: "retest7", enabled: true, hour: 9, gapDays: 2, repeatDays: 3,
    title: "Re-test next week", body: "{name}, your strength re-test is next week, same lifts as week 1, same way" },
  { kind: "retest8", enabled: true, hour: 9, gapDays: 2, repeatDays: 3,
    title: "Re-test week", body: "{name}, it's re-test week, do your same lifts and put your best set in" },
  { kind: "finish", enabled: true, hour: 17, gapDays: 2, repeatDays: 3,
    title: "Your Shred 8 results", body: "{name}, you've finished, open the app to see your before and after" },
];

export function nudgeProblem(n: NudgeSetting): string | null {
  if (!n.title.trim()) return "Give it a title.";
  if (n.title.length > 60) return "Keep the title under 60 characters.";
  if (!n.body.trim()) return "Write the message.";
  if (n.body.length > 200) return "Keep the message under 200 characters.";
  if (!Number.isInteger(n.hour) || n.hour < 7 || n.hour > 20) return "Pick an hour between 7am and 8pm.";
  if (!Number.isInteger(n.gapDays) || n.gapDays < 1 || n.gapDays > 14) return "Days without tracking: 1 to 14.";
  if (!Number.isInteger(n.repeatDays) || n.repeatDays < 1 || n.repeatDays > 14) return "Days before another: 1 to 14.";
  if (/\d[\d.,]*\s*(kg|kgs|lb|lbs|st|stone|%|kcal|cal|calories|steps|reps)\b|\d\s*%/i.test(n.title + " " + n.body)) return "Leave weights, calories and steps out of the words, a notification can show on a lock screen.";
  return null;
}

export const nudgeWording = (n: NudgeSetting) => wordingProblems(`${n.title}\n${n.body}`);
export const fillNudge = (text: string, name: string) => text.replaceAll("{name}", name);

const DAY = 86_400_000;
const dayNum = (s: string) => Math.floor(Date.parse(`${s}T00:00:00Z`) / DAY);
export const addDay = (s: string, n: number) => new Date(Date.parse(`${s}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

export interface NudgeMember {
  clientId: string; name: string; joined: boolean; paused: boolean;
  tracker: "app" | "mfp" | null;
  lastTrackedDay: string | null;
  lastStoppedNudgeDay: string | null;
}
export interface DueNudge { clientId: string; kind: NudgeKind; key: string }

/**
 * Who gets which nudge right now. `hour` is the London hour. A nudge for a day goes out from its hour
 * onwards that day (a tick that's a few minutes late still sends it), once: the key has the day in it.
 */
export function dueNudges(a: { groupId: string; today: string; hour: number; startsOn: string; endsOn: string; settings: NudgeSetting[]; members: NudgeMember[] }): DueNudge[] {
  const out: DueNudge[] = [];
  const by = new Map(a.settings.map((s) => [s.kind, s]));
  const on = (k: NudgeKind) => { const s = by.get(k); return s && s.enabled && a.hour >= s.hour ? s : null; };
  const day: Partial<Record<NudgeKind, string>> = { start: a.startsOn, retest7: addDay(a.startsOn, 42), retest8: addDay(a.endsOn, -6), finish: a.endsOn };
  for (const m of a.members) {
    if (!m.joined || m.paused) continue;
    const key = (k: NudgeKind) => `gn_${k}:${a.groupId}:${m.clientId}:${a.today}`;
    for (const k of ["start", "retest7", "retest8", "finish"] as const) if (on(k) && day[k] === a.today) out.push({ clientId: m.clientId, kind: k, key: key(k) });
    const st = on("stopped");
    if (st && m.tracker === "app" && a.today >= addDay(a.startsOn, st.gapDays) && a.today <= a.endsOn) {
      const since = m.lastTrackedDay ?? addDay(a.startsOn, -1);
      const missed = dayNum(a.today) - dayNum(since) - 1; // whole days with nothing, not counting today
      const gapOk = m.lastStoppedNudgeDay === null || dayNum(a.today) - dayNum(m.lastStoppedNudgeDay) >= st.repeatDays;
      if (missed >= st.gapDays && gapOk) out.push({ clientId: m.clientId, kind: "stopped", key: key("stopped") });
    }
  }
  return out;
}
