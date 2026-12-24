/**
 * Reminders and automations, all set by Rhys.
 *
 * Two kinds go to clients:
 *  - scheduled: worked out per client per day (check-in coming up, training day, habits, onboarding)
 *  - when something happens: Rhys replies, sends something, changes their plan, cancels their
 *    session or agrees a goal
 * Two kinds go to Rhys: a morning list of who needs Rhys (check-in late, gone quiet, stuck, phase
 * ending), and a note straight away when a client books, cancels or suggests a goal.
 *
 * The rules that never change, whatever is switched on:
 *  - Paused clients get nothing automatic. Clients who haven't joined get nothing in the app.
 *  - Rest days never get a training reminder. Nothing ever asks for extra sessions or more volume.
 *  - Nothing lands in the client's quiet hours: a reminder that would is dropped, not delayed.
 *  - At most MAX_PER_DAY scheduled reminders a day per client, most important first.
 *    What Rhys sends directly (replies, announcements, plan changes) doesn't count towards that.
 *  - The text never carries health data. Placeholders are limited to the ones in PLACEHOLDERS.
 *  - A client can switch off anything except the check-in day reminder.
 *  - Every notification has a dedupe key, so a job that runs twice sends once.
 */

export type ClientAutomationId =
  | "checkin_eve" | "checkin_day" | "checkin_late"
  | "session_morning" | "habits_evening" | "onboarding_nudge"
  | "rhys_replied" | "from_rhys" | "plan_changed" | "booking_cancelled" | "booking_moved" | "goal_agreed" | "rhys_reacted" | "rhys_asks" | "auto_rhys";
export type CoachAutomationId = "coach_digest" | "coach_checkin_late" | "coach_quiet" | "coach_onboarding_stuck" | "coach_phase_ending"
  | "coach_booking" | "coach_goal_proposed" | "coach_intake_answered" | "coach_proof" | "coach_moved_up" | "coach_notice" | "coach_session_done"
  | "coach_habits" | "coach_measure" | "coach_food" | "coach_checkin" | "coach_pr" | "coach_cardio" | "coach_daily" | "coach_private";
/** Client notifications that go when Rhys does something, rather than on a schedule. */
export type ClientEventId = "rhys_replied" | "from_rhys" | "plan_changed" | "booking_cancelled" | "booking_moved" | "goal_agreed" | "rhys_reacted" | "rhys_asks" | "auto_rhys";
export type AutomationId = ClientAutomationId | CoachAutomationId;

export type When = "scheduled" | "event";

export interface Automation {
  id: AutomationId;
  on: boolean;
  /** HH:MM local time, for scheduled ones */
  time?: string;
  /** a number of days, for "after N days" / "N days before" ones */
  days?: number;
  /** what shows in bold on the lock screen. ≤ 40 characters */
  title: string;
  /** one line under it. ≤ 120 characters */
  body: string;
  /** if they haven't turned on notifications on their phone, send it by email instead */
  emailIfNoPush: boolean;
}

export interface AutomationMeta {
  audience: "client" | "coach";
  when: When;
  name: string;
  /** plain description of when it goes, with {time} and {days} filled in */
  rule: string;
  /** clients can't switch this one off */
  required?: boolean;
  placeholders: Placeholder[];
  /** lower goes first when the daily cap bites */
  priority: number;
}

export type Placeholder = "first" | "day" | "minutes" | "session" | "step" | "left" | "what" | "count" | "when" | "reaction";
export const PLACEHOLDERS: Record<Placeholder, string> = {
  first: "their first name",
  day: "their check-in day",
  minutes: "how long it takes",
  session: "the session's name",
  step: "the next Start here step",
  left: "how many steps are left",
  what: "what changed (programme, meal plan, roadmap)",
  count: "how many things",
  when: "the day and time",
  reaction: "what you tapped (Love this or Strong AF)",
};

export const META: Record<AutomationId, AutomationMeta> = {
  checkin_eve: { audience: "client", when: "scheduled", name: "Check-in tomorrow", rule: "The evening before their check-in day, at {time}", placeholders: ["first", "day", "minutes"], priority: 2 },
  checkin_day: { audience: "client", when: "scheduled", name: "Check-in day", rule: "On their check-in day at {time}, if it's not in yet", required: true, placeholders: ["first", "day", "minutes"], priority: 1 },
  checkin_late: { audience: "client", when: "scheduled", name: "Check-in still open", rule: "The day after it was due, at {time}, if it's still not in. Once only", placeholders: ["first", "minutes"], priority: 0 },
  session_morning: { audience: "client", when: "scheduled", name: "Training day", rule: "On days with a session planned, at {time}, if it's not done yet. Never on rest days", placeholders: ["first", "session", "minutes"], priority: 3 },
  habits_evening: { audience: "client", when: "scheduled", name: "Habits", rule: "At {time}, if some of today's habits aren't ticked", placeholders: ["first", "left"], priority: 5 },
  onboarding_nudge: { audience: "client", when: "scheduled", name: "Finish setting up", rule: "If Start here isn't finished and nothing's been done for {days} days, at {time}. Twice at most", placeholders: ["first", "step", "left"], priority: 4 },
  rhys_replied: { audience: "client", when: "event", name: "You've replied to their check-in", rule: "As soon as you send it", placeholders: ["first"], priority: 0 },
  from_rhys: { audience: "client", when: "event", name: "You've sent them something", rule: "When an announcement, file or win reaches them", placeholders: ["first"], priority: 0 },
  plan_changed: { audience: "client", when: "event", name: "Their plan's changed", rule: "When you publish a new programme, meal plan or roadmap for them", placeholders: ["first", "what"], priority: 0 },
  booking_cancelled: { audience: "client", when: "event", name: "You've cancelled their session", rule: "As soon as you cancel a booking of theirs", placeholders: ["first", "session", "when"], priority: 0 },
  booking_moved: { audience: "client", when: "event", name: "You've moved their session", rule: "As soon as you move a booking of theirs. The words never say when", placeholders: ["first"], priority: 0 },
  goal_agreed: { audience: "client", when: "event", name: "A goal's agreed", rule: "When you agree a goal they suggested, or set one for them", placeholders: ["first"], priority: 0 },
  rhys_reacted: { audience: "client", when: "event", name: "You've reacted to a PR", rule: "When you tap Love this or Strong AF on one of their PRs. Only ever when you tap", placeholders: ["first", "reaction"], priority: 0 },
  rhys_asks: { audience: "client", when: "event", name: "You've asked them something", rule: "When you ask for a few words, a Google review or to use a win", placeholders: ["first"], priority: 0 },
  auto_rhys: { audience: "client", when: "event", name: "Automatic messages", rule: "The lock screen words when one of your automatic messages goes. The messages themselves are in Automatic messages", placeholders: ["first"], priority: 0 },
  coach_digest: { audience: "coach", when: "scheduled", name: "Morning list", rule: "Every day at {time}, if anyone needs you. One notification, never one per client", placeholders: ["count"], priority: 0 },
  coach_checkin_late: { audience: "coach", when: "scheduled", name: "Check-in late", rule: "The day after someone's check-in was due and it's not in", placeholders: [], priority: 0 },
  coach_quiet: { audience: "coach", when: "scheduled", name: "Gone quiet", rule: "No session logged for {days} days (paused clients left out)", placeholders: [], priority: 0 },
  coach_onboarding_stuck: { audience: "coach", when: "scheduled", name: "Stuck getting started", rule: "Invite not opened, or Start here not touched, for {days} days", placeholders: [], priority: 0 },
  coach_phase_ending: { audience: "coach", when: "scheduled", name: "Phase ending", rule: "A phase ends within {days} days and there's nothing planned after it", placeholders: [], priority: 0 },
  coach_booking: { audience: "coach", when: "event", name: "Bookings", rule: "Straight away when someone books, moves or cancels a session", placeholders: [], priority: 0 },
  coach_goal_proposed: { audience: "coach", when: "event", name: "Goal suggested", rule: "Straight away when someone suggests a goal for you to agree", placeholders: [], priority: 0 },
  coach_intake_answered: { audience: "coach", when: "event", name: "Q&A answered", rule: "Straight away when someone sends your Initial Q&A. Never what they wrote", placeholders: [], priority: 0 },
  coach_proof: { audience: "coach", when: "event", name: "Proof answers", rule: "Straight away when someone answers an ask, or changes what you can use", placeholders: [], priority: 0 },
  coach_moved_up: { audience: "coach", when: "event", name: "Moved up", rule: "When someone meets your rules and moves up a tier on their own. Just their name and the tier", placeholders: [], priority: 0 },
  coach_session_done: { audience: "coach", when: "event", name: "Workout done", rule: "When someone finishes a workout. Their name and the workout, nothing they lifted", placeholders: [], priority: 0 },
  coach_notice: { audience: "coach", when: "event", name: "Notice", rule: "Straight away when someone gives notice or takes it back. Their name and the end date, never the reason", placeholders: [], priority: 0 },
  coach_habits: { audience: "coach", when: "event", name: "Habits", rule: "When someone ticks some of their habits, and again when they've done them all", placeholders: [], priority: 0 },
  coach_measure: { audience: "coach", when: "event", name: "Measurements", rule: "When someone logs a weigh-in or another number. Never the number", placeholders: [], priority: 0 },
  coach_food: { audience: "coach", when: "event", name: "Food", rule: "When someone logs food. At most one buzz each in half an hour", placeholders: [], priority: 0 },
  coach_checkin: { audience: "coach", when: "event", name: "Check-in sent", rule: "When someone sends their check-in. Never what's in it", placeholders: [], priority: 0 },
  coach_pr: { audience: "coach", when: "event", name: "New PB", rule: "When a finished workout has a new PB. The lift, never the load", placeholders: [], priority: 0 },
  coach_cardio: { audience: "coach", when: "event", name: "Cardio", rule: "When someone logs cardio", placeholders: [], priority: 0 },
  coach_daily: { audience: "coach", when: "event", name: "Daily questions", rule: "When someone answers your daily questions. Never the answers", placeholders: [], priority: 0 },
  coach_private: { audience: "coach", when: "event", name: "Private previews", rule: "Your lock screen says something's in, with no names. Activity still has the full line", placeholders: [], priority: 0 },
};

/** Client activity. Switched off, it doesn't buzz but it still goes in Activity. */
export const ACTIVITY_SWITCHES: CoachAutomationId[] = ["coach_checkin", "coach_session_done", "coach_pr", "coach_habits", "coach_measure", "coach_food", "coach_cardio", "coach_daily"];

export const MAX_PER_DAY = 2;
export const DEFAULT_QUIET = { from: "21:30", to: "07:30" };

export const DEFAULT_AUTOMATIONS: Automation[] = [
  { id: "checkin_eve", on: true, time: "19:00", title: "Check-in's tomorrow", body: "Weigh in first thing, before you eat. The rest takes about {minutes} minutes.", emailIfNoPush: false },
  { id: "checkin_day", on: true, time: "09:00", title: "Check-in day", body: "About {minutes} minutes. Rhys reads every one.", emailIfNoPush: true },
  { id: "checkin_late", on: true, time: "10:00", title: "Your check-in's still open", body: "A quick one's better than none. Two minutes is fine.", emailIfNoPush: true },
  { id: "session_morning", on: true, time: "08:00", title: "{session} today", body: "About {minutes} minutes. Short on time? Open it and pick a shorter version.", emailIfNoPush: false },
  { id: "habits_evening", on: false, time: "20:00", title: "Today's habits", body: "{left} to tick. Ten seconds.", emailIfNoPush: false },
  { id: "onboarding_nudge", on: true, time: "18:00", days: 2, title: "Nearly set up", body: "{left} quick steps left. Next one's \"{step}\".", emailIfNoPush: true },
  { id: "rhys_replied", on: true, title: "Rhys has replied", body: "Your check-in reply's in the app.", emailIfNoPush: true },
  { id: "from_rhys", on: true, title: "New from Rhys", body: "Open the app to have a look.", emailIfNoPush: false },
  { id: "plan_changed", on: true, title: "Your {what}'s changed", body: "Have a look before your next session.", emailIfNoPush: true },
  { id: "booking_cancelled", on: true, title: "Session cancelled", body: "Rhys has had to cancel {session} on {when}. Book another time in the app.", emailIfNoPush: true },
  { id: "booking_moved", on: true, title: "Session moved", body: "Rhys has moved one of your sessions. The new time's in Book in the app.", emailIfNoPush: true },
  { id: "goal_agreed", on: true, title: "Goal's in", body: "Rhys has agreed a goal with you. It's on your Goals page.", emailIfNoPush: false },
  { id: "rhys_reacted", on: true, title: "{reaction} from Rhys", body: "Rhys has seen your new PR.", emailIfNoPush: false },
  { id: "rhys_asks", on: true, title: "Rhys has a quick ask", body: "Have a look when you've a minute. It's on your Today screen.", emailIfNoPush: false },
  { id: "auto_rhys", on: true, title: "From Rhys (automatic)", body: "There's a message for you in the app.", emailIfNoPush: false },
  { id: "coach_digest", on: true, time: "08:30", title: "{count} need you today", body: "Check-ins, quiet ones and anyone stuck.", emailIfNoPush: true },
  { id: "coach_checkin_late", on: true, title: "", body: "", emailIfNoPush: false },
  { id: "coach_quiet", on: true, days: 5, title: "", body: "", emailIfNoPush: false },
  { id: "coach_onboarding_stuck", on: true, days: 3, title: "", body: "", emailIfNoPush: false },
  { id: "coach_phase_ending", on: true, days: 10, title: "", body: "", emailIfNoPush: false },
  { id: "coach_booking", on: true, title: "", body: "", emailIfNoPush: false },
  { id: "coach_goal_proposed", on: true, title: "", body: "", emailIfNoPush: false },
  { id: "coach_intake_answered", on: true, title: "", body: "", emailIfNoPush: false },
  { id: "coach_proof", on: true, title: "", body: "", emailIfNoPush: false },
  { id: "coach_moved_up", on: true, title: "", body: "", emailIfNoPush: false },
  { id: "coach_notice", on: true, title: "", body: "", emailIfNoPush: false },
  { id: "coach_session_done", on: true, title: "", body: "", emailIfNoPush: false },
  { id: "coach_habits", on: true, title: "", body: "", emailIfNoPush: false },
  { id: "coach_measure", on: true, title: "", body: "", emailIfNoPush: false },
  { id: "coach_food", on: true, title: "", body: "", emailIfNoPush: false },
  { id: "coach_checkin", on: true, title: "", body: "", emailIfNoPush: false },
  { id: "coach_pr", on: true, title: "", body: "", emailIfNoPush: false },
  { id: "coach_cardio", on: true, title: "", body: "", emailIfNoPush: false },
  { id: "coach_daily", on: true, title: "", body: "", emailIfNoPush: false },
  { id: "coach_private", on: false, title: "", body: "", emailIfNoPush: false },
];

/* ---------------- dates ---------------- */

const DAY_MS = 86_400_000;
export const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / DAY_MS);
/** 1 = Monday … 7 = Sunday */
export const weekdayOf = (iso: string) => ((new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
const mins = (hhmm: string) => { const [h, m] = hhmm.split(":").map(Number); return (h ?? 0) * 60 + (m ?? 0); };

export function inQuietHours(time: string, quiet: { from: string; to: string }): boolean {
  const t = mins(time), f = mins(quiet.from), to = mins(quiet.to);
  if (f === to) return false;
  return f < to ? t >= f && t < to : t >= f || t < to;
}

/* ---------------- what we know about a client ---------------- */

export interface ClientPrefs {
  /** automations they've switched off (the required one is ignored if it's here) */
  off: ClientAutomationId[];
  quiet: { from: string; to: string };
  /** they've allowed notifications on a phone (Web Push subscription exists) */
  push: boolean;
}

export const DEFAULT_PREFS: ClientPrefs = { off: [], quiet: DEFAULT_QUIET, push: false };

export interface ClientFacts {
  id: string;
  first: string;
  status: "active" | "onboarding" | "paused";
  /** they've accepted the invite and have an account */
  joined: boolean;
  prefs: ClientPrefs;
  /** check-in day from their tier's published template, 1 = Monday */
  checkinDay: number;
  checkinMinutes: number;
  /** due dates whose check-in has been sent */
  checkinsIn: string[];
  /** date -> session name, for days with a session planned */
  plan: Record<string, string>;
  sessionMinutes: number;
  /** dates a session was logged */
  sessionsDone: string[];
  /** date -> habits left to tick (only needed for today) */
  habitsLeft?: Record<string, number>;
  onboarding?: { finished: boolean; lastActivity: string; nextStep?: string; left: number; nudgesSent: string[] };
  /**
   * Scheduled reminders already sent to them on the date being worked out (the tick runs all day).
   * They count toward the daily cap, so a reminder that's no longer needed (the check-in's in)
   * can't make room for a third.
   */
  sentToday?: string[];
}

/** The reminders that go out on a schedule (and count toward MAX_PER_DAY), as opposed to events. */
export const SCHEDULED_CLIENT_KINDS = ["checkin_eve", "checkin_day", "checkin_late", "session_morning", "habits_evening", "onboarding_nudge"] as const;

export interface Reminder {
  id: ClientAutomationId;
  clientId: string;
  date: string;
  at: string;
  title: string;
  body: string;
  /** where it goes: push if they've allowed it, else email if Rhys allows that, else only the in-app list */
  channel: "push" | "email" | "inbox";
  /** stable key so a job that runs twice sends once */
  key: string;
}

export function fill(text: string, vars: Partial<Record<Placeholder, string | number>>): string {
  return text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars && vars[k as Placeholder] !== undefined ? String(vars[k as Placeholder]) : m));
}

const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** The due date of the check-in that `date` relates to for the eve/day/late reminders. */
function checkinDueFor(id: "checkin_eve" | "checkin_day" | "checkin_late", date: string): string {
  return id === "checkin_eve" ? addDays(date, 1) : id === "checkin_late" ? addDays(date, -1) : date;
}

/**
 * The scheduled reminders one client gets on one date, with the daily cap and quiet hours applied.
 * It reflects what's known now: run it at send time with fresh facts, or for a preview with the plan.
 */
export function remindersForDay(autos: Automation[], c: ClientFacts, date: string): Reminder[] {
  if (c.status === "paused" || !c.joined) return [];
  const on = (id: ClientAutomationId) => {
    const a = autos.find((x) => x.id === id);
    if (!a?.on) return null;
    if (!META[id].required && c.prefs.off.includes(id)) return null;
    return a;
  };
  const stillSettingUp = c.onboarding && !c.onboarding.finished;
  const out: { a: Automation; vars: Partial<Record<Placeholder, string | number>> }[] = [];

  if (!stillSettingUp) {
    for (const id of ["checkin_eve", "checkin_day", "checkin_late"] as const) {
      const a = on(id);
      if (!a) continue;
      const due = checkinDueFor(id, date);
      if (weekdayOf(due) !== c.checkinDay) continue;
      if (c.checkinsIn.includes(due)) continue;
      out.push({ a, vars: { first: c.first, day: DAY_NAMES[c.checkinDay - 1], minutes: c.checkinMinutes } });
    }
    const s = on("session_morning");
    const session = c.plan[date];
    if (s && session && !c.sessionsDone.includes(date)) out.push({ a: s, vars: { first: c.first, session, minutes: c.sessionMinutes } });
    const h = on("habits_evening");
    const left = c.habitsLeft?.[date] ?? 0;
    if (h && left > 0) out.push({ a: h, vars: { first: c.first, left } });
  } else if (c.onboarding) {
    const a = on("onboarding_nudge");
    const o = c.onboarding;
    const idle = daysBetween(o.lastActivity, date);
    const lastNudge = o.nudgesSent.at(-1);
    const gap = lastNudge ? daysBetween(lastNudge, date) : Infinity;
    if (a && o.left > 0 && o.nudgesSent.length < 2 && !o.nudgesSent.includes(date) && idle >= (a.days ?? 2) && gap >= (a.days ?? 2)) {
      out.push({ a, vars: { first: c.first, step: o.nextStep ?? "", left: o.left } });
    }
  }

  // what's already gone out today uses up the cap first; the rest is filled by priority
  const sent = new Set(c.sentToday ?? []);
  const ranked = out
    .filter(({ a }) => a.time && !inQuietHours(a.time, c.prefs.quiet))
    .sort((x, y) => META[x.a.id].priority - META[y.a.id].priority);
  const room = Math.max(0, MAX_PER_DAY - sent.size);
  return [...ranked.filter(({ a }) => sent.has(a.id)), ...ranked.filter(({ a }) => !sent.has(a.id)).slice(0, room)]
    .slice(0, MAX_PER_DAY)
    .sort((x, y) => mins(x.a.time!) - mins(y.a.time!))
    .map(({ a, vars }) => ({
      id: a.id as ClientAutomationId,
      clientId: c.id,
      date,
      at: a.time!,
      title: fill(a.title, vars),
      body: fill(a.body, vars),
      channel: c.prefs.push ? "push" : a.emailIfNoPush ? "email" : "inbox",
      key: `${a.id}:${c.id}:${date}`,
    }));
}

/** What should go out now: today's reminders whose time has come and that haven't been sent. */
export function dueNow(autos: Automation[], c: ClientFacts, date: string, time: string, sentKeys: Set<string>): Reminder[] {
  return remindersForDay(autos, c, date).filter((r) => mins(r.at) <= mins(time) && !sentKeys.has(r.key));
}

/** The next `days` days for one client, for Rhys's preview. */
export function previewWeek(autos: Automation[], c: ClientFacts, from: string, days = 7): Reminder[] {
  return Array.from({ length: days }, (_, i) => remindersForDay(autos, c, addDays(from, i))).flat();
}

/** A notification for something Rhys did. Not capped, but still never in quiet hours (it waits in the list). */
export function eventNotification(autos: Automation[], c: ClientFacts, id: ClientEventId, ref: string, vars: Partial<Record<Placeholder, string>> = {}): Reminder | null {
  if (!c.joined) return null;
  const a = autos.find((x) => x.id === id);
  if (!a?.on || c.prefs.off.includes(id)) return null;
  const v = { first: c.first, ...vars };
  return { id, clientId: c.id, date: "", at: "", title: fill(a.title, v), body: fill(a.body, v), channel: c.prefs.push ? "push" : a.emailIfNoPush ? "email" : "inbox", key: `${id}:${c.id}:${ref}` };
}

/* ---------------- for Rhys ---------------- */

export interface CoachFacts {
  id: string;
  name: string;
  status: "active" | "onboarding" | "paused";
  checkinDay: number;
  checkinsIn: string[];
  lastSession?: string;
  invite?: { sentAt: string; acceptedAt?: string };
  onboarding?: { finished: boolean; lastActivity: string };
  phase?: { name: string; end: string; next?: string };
}

export interface CoachAlert { id: CoachAutomationId; clientId: string; name: string; text: string }

export function coachAlerts(autos: Automation[], clients: CoachFacts[], today: string): CoachAlert[] {
  const a = (id: CoachAutomationId) => autos.find((x) => x.id === id && x.on);
  const out: CoachAlert[] = [];
  const first = (n: string) => n.split(" ")[0]!;
  for (const c of clients) {
    if (c.status === "paused") continue;
    const setUp = c.invite?.acceptedAt && (!c.onboarding || c.onboarding.finished);
    const late = a("coach_checkin_late");
    if (late && setUp) {
      const due = addDays(today, -1);
      if (weekdayOf(due) === c.checkinDay && !c.checkinsIn.includes(due)) out.push({ id: "coach_checkin_late", clientId: c.id, name: c.name, text: `${first(c.name)}'s check-in was due yesterday and isn't in.` });
    }
    const quiet = a("coach_quiet");
    if (quiet && setUp && c.lastSession && daysBetween(c.lastSession, today) >= (quiet.days ?? 5)) {
      out.push({ id: "coach_quiet", clientId: c.id, name: c.name, text: `No session logged for ${daysBetween(c.lastSession, today)} days.` });
    }
    const stuck = a("coach_onboarding_stuck");
    if (stuck) {
      const n = stuck.days ?? 3;
      if (c.invite && !c.invite.acceptedAt && daysBetween(c.invite.sentAt.slice(0, 10), today) >= n) {
        out.push({ id: "coach_onboarding_stuck", clientId: c.id, name: c.name, text: `Hasn't opened the invite (sent ${daysBetween(c.invite.sentAt.slice(0, 10), today)} days ago).` });
      } else if (c.invite?.acceptedAt && c.onboarding && !c.onboarding.finished && daysBetween(c.onboarding.lastActivity, today) >= n) {
        out.push({ id: "coach_onboarding_stuck", clientId: c.id, name: c.name, text: `Start here not touched for ${daysBetween(c.onboarding.lastActivity, today)} days.` });
      }
    }
    const ending = a("coach_phase_ending");
    if (ending && c.phase && !c.phase.next) {
      const left = daysBetween(today, c.phase.end);
      if (left >= 0 && left <= (ending.days ?? 10)) out.push({ id: "coach_phase_ending", clientId: c.id, name: c.name, text: `${c.phase.name} ends in ${left} days. Nothing planned after it.` });
    }
  }
  return out;
}

/** What happened, for a note to Rhys straight away. The words are fixed: a name, a session and a time, nothing more. */
export type CoachEvent =
  | { kind: "booked" | "cancelled"; name: string; session: string; when: string }
  | { kind: "goal_proposed"; name: string }
  /** `to` is short, like "Thu 10:00" */
  | { kind: "moved"; name: string; session: string; when: string; to: string }
  /** fixed words, never any answers */
  | { kind: "intake_answered"; name: string }
  /** a client answered an ask, or changed what Rhys can use. Never what they said. */
  | { kind: "proof_answered"; name: string }
  | { kind: "proof_changed"; name: string }
  /** moved up a tier on their own. Just the name and the tier, nothing about why */
  | { kind: "moved_up"; name: string; tier: string }
  /** gave notice, or took it back. `ends` is written out, like "Sunday 14 February". Never the reason */
  | { kind: "notice_given"; name: string; ends: string }
  | { kind: "notice_withdrawn"; name: string };

export function coachEventNotification(autos: Automation[], e: CoachEvent): { id: CoachAutomationId; title: string; body: string } | null {
  const id: CoachAutomationId = e.kind === "goal_proposed" ? "coach_goal_proposed"
    : e.kind === "intake_answered" ? "coach_intake_answered"
    : e.kind === "proof_answered" || e.kind === "proof_changed" ? "coach_proof"
    : e.kind === "moved_up" ? "coach_moved_up"
    : e.kind === "notice_given" || e.kind === "notice_withdrawn" ? "coach_notice"
    : "coach_booking";
  if (!autos.find((x) => x.id === id && x.on)) return null;
  const name = first(e.name);
  if (e.kind === "intake_answered") return { id, title: `${name} has answered your questions`.slice(0, 60), body: "Their answers are on their page." };
  if (e.kind === "proof_answered") return { id, title: `${name} has answered your ask`.slice(0, 60), body: "It's on Proof." };
  if (e.kind === "proof_changed") return { id, title: `${name} has changed what you can use`.slice(0, 60), body: "Check Proof before you post anything of theirs." };
  if (e.kind === "moved_up") return { id, title: `${name} moved up to ${e.tier}.`.slice(0, 60), body: "Their new check-in and habits start now." };
  if (e.kind === "notice_given") return { id, title: `${name} has given notice`.slice(0, 60), body: `Their coaching ends on ${e.ends}.` };
  if (e.kind === "notice_withdrawn") return { id, title: `${name} has withdrawn their notice`.slice(0, 60), body: "Their coaching carries on as normal." };
  if (e.kind === "goal_proposed") return { id, title: `${name} has suggested a goal`.slice(0, 60), body: "It's waiting for you on Goals." };
  if (e.kind === "moved") return { id, title: `${name} moved their session to ${e.to}`.slice(0, 60), body: `${e.session}, ${e.when}.` };
  return e.kind === "booked"
    ? { id, title: `${name} booked ${e.session}`.slice(0, 60), body: `${e.when}.` }
    : { id, title: `${name} cancelled ${e.session}`.slice(0, 60), body: `It was ${e.when}. That time's free again.` };
}

const first = (n: string) => n.trim().split(/\s+/)[0] ?? n;

/** The one morning notification Rhys gets, or nothing if nobody needs Rhys. */
export function coachDigest(autos: Automation[], alerts: CoachAlert[]): { title: string; body: string } | null {
  const d = autos.find((x) => x.id === "coach_digest" && x.on);
  const people = new Set(alerts.map((x) => x.clientId)).size;
  if (!d || people === 0) return null;
  // "{count} need you" reads right for "2 people"; one person needs you
  const title = fill(d.title, { count: people === 1 ? "1 person" : `${people} people` }).replace(/\b1 person need\b/g, "1 person needs");
  return { title, body: fill(d.body, { count: people }) };
}

/* ---------------- checks before Rhys saves ---------------- */

const HEALTHY = /\b(\d+(\.\d+)?\s?(kg|lbs?|kcal|cal(orie)?s?)|weight|weigh(ed)? \d|body ?fat|calories|macros?)\b/i;

export function automationProblems(a: Automation): string[] {
  const m = META[a.id];
  if (m.audience === "coach" && a.id !== "coach_digest") return a.days !== undefined && (a.days < 1 || a.days > 30) ? ["Pick between 1 and 30 days."] : [];
  const out: string[] = [];
  if (!a.title.trim()) out.push("Give it a title.");
  if (a.title.length > 40) out.push("Keep the title under 40 characters. Lock screens cut it off.");
  if (a.body.length > 120) out.push("Keep it under 120 characters.");
  const used = [...`${a.title} ${a.body}`.matchAll(/\{(\w+)\}/g)].map((x) => x[1]!);
  const bad = used.filter((u) => !m.placeholders.includes(u as Placeholder));
  if (bad.length) out.push(`{${bad[0]}} doesn't work in this one. You can use ${m.placeholders.map((p) => `{${p}}`).join(", ") || "no placeholders"}.`);
  if (HEALTHY.test(`${a.title} ${a.body}`.replace(/weigh in/gi, ""))) out.push("Keep weights and food numbers out. Notifications show on the lock screen.");
  if (/streak|don't miss|dont miss|last chance|!!/i.test(`${a.title} ${a.body}`)) out.push("No streak threats or pressure. Say what's due and leave it there.");
  if (a.time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(a.time)) out.push("Use a time like 09:00.");
  else if (a.time && m.when === "scheduled" && inQuietHours(a.time, DEFAULT_QUIET)) out.push(`That's inside most people's quiet hours (${DEFAULT_QUIET.from}–${DEFAULT_QUIET.to}), so most won't get it.`);
  if (a.days !== undefined && (a.days < 1 || a.days > 30)) out.push("Pick between 1 and 30 days.");
  if (a.id === "auto_rhys" && !/automatic/i.test(a.title)) out.push("Keep the word automatic in the title, so nobody thinks you've just typed it.");
  return out;
}

/** What actually runs: anything with a problem is held back until Rhys fixes it. */
export const effectiveAutomations = (autos: Automation[]) => autos.map((a) => (automationProblems(a).length ? { ...a, on: false } : a));

export const clientAutomations = (autos: Automation[]) => autos.filter((a) => META[a.id].audience === "client");
export const coachAutomations = (autos: Automation[]) => autos.filter((a) => META[a.id].audience === "coach");

export function ruleText(a: Automation): string {
  return META[a.id].rule.replace("{time}", a.time ?? "").replace("{days}", String(a.days ?? ""));
}
