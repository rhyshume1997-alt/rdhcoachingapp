import type { PersonalRecord } from "../training/records";

/**
 * Automatic messages in Rhys's words. Rhys writes the lines once and switches a milestone on; after
 * that they go by themselves when it's confirmed from saved logs. The rules that never change:
 *  - one message per workout, whatever happened in it: a PB leads, and a week finished at the same
 *    time is one more sentence on the end
 *  - only milestones reached after it was switched on. Nothing from before is ever sent
 *  - sessions count up to what's planned for the week and no further, and extra earns nothing
 *  - every one is labelled automatic, and a line can't say Rhys watched, saw or checked anything
 *  - never bodyweight, food or measurements
 *  - nothing goes if they've written about pain or a setback: Rhys gets a private note instead
 */

export type AutoTrigger = "pb" | "first_workout" | "week_goal" | "habit_milestone";
/** In the order they lead when two land together. */
export const AUTO_TRIGGERS: AutoTrigger[] = ["pb", "first_workout", "week_goal", "habit_milestone"];

export interface AutoRule {
  trigger: AutoTrigger;
  enabled: boolean;
  /** one is picked per event, and the same event always gets the same one */
  lines: string[];
  /** habit_milestone only: days in one week with every habit ticked */
  days: number;
  /** only milestones confirmed after this count. Null for PBs, which were already automatic */
  activeFrom: string | null;
}

export type AutoPlaceholder = "first" | "lift" | "set" | "change" | "workout" | "sessions" | "days";
export const AUTO_PLACEHOLDERS: Record<AutoPlaceholder, string> = {
  first: "their first name", lift: "the lift", set: "the load and reps", change: "what it beat",
  workout: "the workout's name", sessions: "sessions planned that week, in words", days: "how many days, in words",
};

export const AUTO_META: Record<AutoTrigger, { name: string; rule: string; placeholders: AutoPlaceholder[]; needs?: AutoPlaceholder[] }> = {
  pb: { name: "New PB", rule: "When a finished workout has a new PB. One message, however many there are", placeholders: ["first", "lift", "set", "change", "workout"], needs: ["lift", "set"] },
  first_workout: { name: "First workout", rule: "When they finish their first workout in the app", placeholders: ["first", "workout"] },
  week_goal: { name: "Week's sessions done", rule: "When they reach the sessions planned for the week. Once a week, and extra sessions never count", placeholders: ["first", "sessions", "workout"] },
  habit_milestone: { name: "Habit milestone", rule: "When every habit's ticked on this many days in a week. Once a week", placeholders: ["first", "days"] },
};

export const MAX_LINES = 5;
export const MAX_LINE = 160;
export const HABIT_DAYS = { min: 3, max: 7, start: 5 };

export const DEFAULT_RULES: AutoRule[] = [
  { trigger: "pb", enabled: true, lines: ["{lift} PB, {first}. {set}. {change}"], days: HABIT_DAYS.start, activeFrom: null },
  { trigger: "first_workout", enabled: false, lines: ["That's your first workout logged, {first}. How did {workout} feel?"], days: HABIT_DAYS.start, activeFrom: null },
  { trigger: "week_goal", enabled: false, lines: ["That's all {sessions} sessions in this week, {first}. Which one felt best?"], days: HABIT_DAYS.start, activeFrom: null },
  { trigger: "habit_milestone", enabled: false, lines: ["{days} days this week with every habit ticked, {first}. What's made it easier?"], days: HABIT_DAYS.start, activeFrom: null },
];

/* ---------------- words ---------------- */

const WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven"];
const inWords = (n: number) => WORDS[n] ?? String(n);
const cap = (s: string) => s.replace(/^\p{Ll}/u, (c) => c.toUpperCase());
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

export function pbFacts(r: PersonalRecord): { set: string; change: string } {
  return {
    set: r.loadKg > 0 ? `${r.loadKg} kg for ${r.reps} ${r.reps === 1 ? "rep" : "reps"}` : `${r.reps} ${r.reps === 1 ? "rep" : "reps"}`,
    change: r.previous != null && r.kind === "heaviest" ? `That's up from ${r.previous} kg.`
      : r.previous != null && r.kind === "reps_at_load" ? `Your previous best was ${r.previous} ${r.previous === 1 ? "rep" : "reps"}.` : "That's your strongest set yet.",
  };
}

export interface AutoVars { first: string; lift?: string; set?: string; change?: string; workout?: string | null; sessions?: number; days?: number }

export function fillLine(line: string, v: AutoVars): string {
  // "all one sessions" and "all two sessions" aren't English
  const text = v.sessions === 1 ? line.replace(/\ball \{sessions\} sessions\b/gi, "your session").replace(/\{sessions\} sessions\b/g, "{sessions} session")
    : v.sessions === 2 ? line.replace(/\ball \{sessions\} sessions\b/gi, "both sessions") : line;
  const vals: Record<AutoPlaceholder, string> = {
    first: v.first, lift: clip(v.lift ?? "", 50), set: v.set ?? "", change: v.change ?? "", workout: clip(v.workout || "it", 40),
    sessions: inWords(v.sessions ?? 0), days: inWords(v.days ?? 0),
  };
  return cap(text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vals ? vals[k as AutoPlaceholder] : m)).replace(/\s{2,}/g, " ").trim());
}

/** Same event, same line, on any retry. */
export function pickLine(lines: string[], ref: string): string {
  let h = 7;
  for (const ch of ref) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return lines[h % lines.length]!;
}

/** The app keeps 200 characters. An extra sentence that won't fit is left off, never cut in half. */
export const MESSAGE_MAX = 200;
export function buildMessage(hits: { trigger: AutoTrigger; line: string }[], v: AutoVars, records = 0): string {
  const lead = AUTO_TRIGGERS.map((t) => hits.find((h) => h.trigger === t)).find(Boolean)!;
  let out = clip(fillLine(lead.line, v), MESSAGE_MAX);
  const extra: string[] = [];
  if (lead.trigger === "pb" && records > 1) extra.push(`${cap(inWords(records))} PBs in that workout.`);
  if (lead.trigger !== "week_goal" && hits.some((h) => h.trigger === "week_goal")) extra.push(fillLine("That's all {sessions} sessions in for the week too.", v));
  for (const e of extra) if (out.length + e.length + 1 <= MESSAGE_MAX) out += ` ${e}`;
  return out;
}

/** Made-up facts for the previews. */
export const EXAMPLE_VARS: AutoVars = { first: "Sam", lift: "Incline DB Press", set: "32.5 kg for 8 reps", change: "That's up from 30 kg.", workout: "Upper A", sessions: 3, days: 5 };

/* ---------------- checks ---------------- */

/** Words that mean it needs Rhys, not an automatic message. Broad on purpose: a miss is worse than a hold. */
const SENSITIVE = /\b(pain(s|ful|ing)?|hurt(s|ing)?|injur(y|ies|ed)|ach(e|es|ing|y)|twinges?|tweak(ed)?|sprain(ed)?|strain(ed)?|torn|dizzy|dizziness|faint(ed|ing)?|numb(ness)?|chest tight\w*|sick|ill|illness|unwell|poorly|flu|covid|hospital|doctor|gp|physio\w*|surgery|operation|medication|bereave\w*|funeral|passed away|died|death|grief|anxi(ous|ety)|panic\w*|depress\w*|burn(t|ed)? ?out|overwhelmed|struggling|bing(e|ed|ing)|purg(e|ed|ing)|eating disorder|pregnan\w*|miscarr\w*|self.?harm\w*|suicid\w*|gave up|giving up|given up|want to quit|setback)\b/i;
const NOT_ONE = /\b(no|without|zero|any|free of|free from)\s+(more\s+)?(pain|aches?|injur(y|ies)|twinges?)\b|\b(pain|injury)[- ]free\b/gi;
export const needsRhys = (texts: (string | null | undefined)[]): boolean => texts.some((t) => !!t && SENSITIVE.test(t.replace(NOT_ONE, " ")));

const SAW = /\b(i(['’]ve| have)?\s+(just\s+|been\s+)?(saw|seen|see|watch(ed|ing)?|noticed?|look(ed|ing)|check(ed|ing)?|read(ing)?|review(ed|ing)?|spotted)|(watching|saw|seen|noticed|spotted) (you|your|that|this))\b/i;
const MORE = /\b(extra|another|one more|bonus|additional) (session|workout|set|day)s?\b/i;

export function lineProblems(t: AutoTrigger, line: string): string[] {
  const m = AUTO_META[t], out: string[] = [], s = line.trim();
  if (!s) return ["Write something, or take this line out."];
  if (s.length > MAX_LINE) out.push(`Keep it under ${MAX_LINE} characters.`);
  const used = [...s.matchAll(/\{(\w*)\}/g)].map((x) => x[1]!);
  const bad = used.find((u) => !m.placeholders.includes(u as AutoPlaceholder));
  if (bad !== undefined) out.push(`{${bad}} doesn't work here. You can use ${m.placeholders.map((p) => `{${p}}`).join(", ")}.`);
  const need = (m.needs ?? []).find((p) => !used.includes(p));
  if (need) out.push(`Put {${need}} in, so it says what they did.`);
  if (SAW.test(s)) out.push("It goes by itself, so it can't say you've seen or checked anything.");
  if (SENSITIVE.test(s)) out.push("Leave pain, illness and setbacks for a message you write yourself.");
  if (/\b(body ?weight|body ?fat|weigh(t|ed)?|kcal|calories|macros?)\b/i.test(s)) out.push("Keep bodyweight and food out of it.");
  if (/streak|don['’]?t (miss|stop|break)|last chance|!!/i.test(s) || MORE.test(s)) out.push("No pressure, and nothing about doing extra.");
  if (/https?:|www\./i.test(s)) out.push("No links in these.");
  return out;
}

export function ruleProblems(r: AutoRule): string[] {
  const out: string[] = [];
  if (r.lines.length < 1) out.push("Write at least one line.");
  if (r.lines.length > MAX_LINES) out.push(`${MAX_LINES} lines at most.`);
  if (r.trigger === "habit_milestone" && !(Number.isInteger(r.days) && r.days >= HABIT_DAYS.min && r.days <= HABIT_DAYS.max)) out.push(`Pick ${HABIT_DAYS.min} to ${HABIT_DAYS.max} days.`);
  for (const l of r.lines) out.push(...lineProblems(r.trigger, l));
  return [...new Set(out)];
}

/* ---------------- milestones ---------------- */

export interface DaySession { id: string; day: string; finishedAt: string }
/**
 * When the week's planned sessions were reached: the first session finished on the day that made the
 * number, counting each day once. Null if they're not there, or this session came after it (extra).
 */
export function weekGoalReached(week: DaySession[], planned: number, thisDay: string): string | null {
  if (planned < 1) return null;
  const days = [...new Set(week.map((s) => s.day))].sort();
  const goalDay = days[planned - 1];
  if (!goalDay || thisDay > goalDay) return null;
  return week.filter((s) => s.day === goalDay).map((s) => s.finishedAt).sort()[0]!;
}
