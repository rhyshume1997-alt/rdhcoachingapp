import "server-only";
import { createHash } from "node:crypto";
import {
  addDays, coachAlerts, coachDigest, coachEventNotification, DEFAULT_AUTOMATIONS, DEFAULT_QUIET, effectiveAutomations, eventNotification, inQuietHours, META,
  remindersForDay, weekdayOf, automationProblems, SCHEDULED_CLIENT_KINDS,
  type Automation, type AutomationId, type ClientAutomationId, type ClientEventId, type ClientFacts, type CoachEvent, type CoachAlert, type CoachFacts, type Placeholder, type Reminder,
} from "@/domain/coaching/automations";
import { activityWords, ALERT_SWITCH, PRIVATE_PREVIEW, type Activity, type ActivityKind } from "@/domain/coaching/coach-alerts";
import { whatsAppLink } from "@/domain/business/billing";
import { habitsForDay, type CheckinTemplate } from "@/domain/coaching/plans";
import type { ProgrammeWorkout } from "@/domain/coaching/programme";
import { estimateSeconds, type FitExercise } from "@/domain/training/time-fit";
import { all, asLogin, asUser, one, type Tx, type Who } from "../db";
import { loadProgramme, loadTargets } from "./coach";
import { habitsFor } from "./questions";
import { isUuid } from "../crypto";
import { appUrl, londonDate } from "../env";
import { emailConfigured, reminderEmail, sendEmail } from "../email";
import { pushConfigured, pushSubProblem, sendPush, vapidPublicKey, type PushTarget } from "../push";

/**
 * Reminders, live. Rhys sets what goes, when and the words (`automation` rows over the defaults).
 * The rules in `domain/coaching/automations.ts` decide who gets what: at most 2 scheduled a day,
 * never in quiet hours, nothing for paused clients, training reminders only on the days the client
 * trains and only up to the sessions planned that week. Every send is written once per dedupe key
 * by `record_notification()`, so a tick that runs twice sends once.
 *
 * The tick (`runTick`) runs every few minutes from the homelab's cron container. It works as each
 * coach, so it reads only what that coach can, through RLS.
 */

type Me = Who & { clientId: string };
type Result = { ok: true } | { ok: false; error: string };
const TZ = "Europe/London";
/** A reminder more than this late (the server was down) isn't sent: it'd be out of date. */
const LATE_LIMIT_MIN = 90;

export const londonTime = (d = new Date()) => new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
const mins = (hhmm: string) => { const [h, m] = hhmm.split(":").map(Number); return (h ?? 0) * 60 + (m ?? 0); };

/* ------------------------------ Rhys's settings ------------------------------ */

interface AutoRow { kind: AutomationId; enabled: boolean; time: string | null; days: number | null; title: string; body: string; email_if_no_push: boolean }

export async function readAutos(c: Tx, coachId: string): Promise<Automation[]> {
  const rows = await all<AutoRow>(c, "select kind, enabled, to_char(send_at, 'HH24:MI') \"time\", days, title, body, email_if_no_push from automation where coach_id = $1", [coachId]);
  return DEFAULT_AUTOMATIONS.map((d) => {
    const r = rows.find((x) => x.kind === d.id);
    if (!r) return d;
    return {
      ...d, on: r.enabled,
      ...(d.time !== undefined ? { time: r.time ?? d.time } : {}),
      ...(d.days !== undefined ? { days: r.days ?? d.days } : {}),
      title: r.title, body: r.body, emailIfNoPush: r.email_if_no_push,
    };
  });
}

export async function coachAutomationsLive(coach: Who): Promise<Automation[]> {
  return asUser(coach, (c) => readAutos(c, coach.userId));
}

function cleanAutos(input: unknown): Automation[] | null {
  if (!Array.isArray(input)) return null;
  const out: Automation[] = [];
  for (const d of DEFAULT_AUTOMATIONS) {
    const a = input.find((x) => x && typeof x === "object" && (x as Automation).id === d.id) as Partial<Automation> | undefined;
    if (!a) { out.push(d); continue; }
    if (typeof a.on !== "boolean" || typeof a.title !== "string" || typeof a.body !== "string" || typeof a.emailIfNoPush !== "boolean") return null;
    const time = d.time !== undefined ? (typeof a.time === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(a.time) ? a.time : null) : undefined;
    const days = d.days !== undefined ? (Number.isInteger(a.days) && a.days! >= 1 && a.days! <= 30 ? a.days! : null) : undefined;
    if (time === null || days === null) return null;
    out.push({ ...d, on: a.on, title: a.title.slice(0, 40), body: a.body.slice(0, 120), emailIfNoPush: a.emailIfNoPush, ...(time !== undefined ? { time } : {}), ...(days !== undefined ? { days } : {}) });
  }
  return out;
}

/** Saves all of them. Anything switched on has to pass the checks (no health data, no pressure). */
export async function saveAutomations(coach: Who, input: unknown): Promise<Result> {
  const autos = cleanAutos(input);
  if (!autos) return { ok: false, error: "Something's not filled in right." };
  for (const a of autos) {
    if (!a.on) continue;
    const p = automationProblems(a);
    if (p.length) return { ok: false, error: `${META[a.id].name}: ${p[0]}` };
  }
  await asUser(coach, async (c) => {
    for (const a of autos) {
      await c.query(`
        insert into automation (coach_id, kind, enabled, send_at, days, title, body, email_if_no_push, updated_at)
        values ($1, $2, $3, $4, $5, $6, $7, $8, now())
        on conflict (coach_id, kind) do update set enabled = excluded.enabled, send_at = excluded.send_at, days = excluded.days,
          title = excluded.title, body = excluded.body, email_if_no_push = excluded.email_if_no_push, updated_at = now()`,
        [coach.userId, a.id, a.on, a.time ?? null, a.days ?? null, a.title, a.body, a.emailIfNoPush]);
    }
  });
  return { ok: true };
}

/* ------------------------------ what we know about each client ------------------------------ */

export interface LivePrefs { off: ClientAutomationId[]; quiet: { from: string; to: string }; trainingDays: number[] }
const DEFAULT_LIVE_PREFS: LivePrefs = { off: [], quiet: DEFAULT_QUIET, trainingDays: [] };

export async function readPrefs(c: Tx, clientId: string): Promise<LivePrefs> {
  const r = await one<{ off: string[]; qf: string; qt: string; td: number[] }>(c,
    "select off, to_char(quiet_from, 'HH24:MI') qf, to_char(quiet_to, 'HH24:MI') qt, training_days td from notification_pref where client_id = $1", [clientId]);
  return r ? { off: r.off as ClientAutomationId[], quiet: { from: r.qf, to: r.qt }, trainingDays: r.td } : DEFAULT_LIVE_PREFS;
}

function minutesOf(w: ProgrammeWorkout | undefined): number {
  if (!w) return 0;
  const exs = w.exercises.map((e, i) => ({ id: `${e.exerciseId}:${i}`, name: "", pattern: "other", compound: false, techniques: [], supersetGroup: e.supersetGroup, sets: e.sets.map((s, j) => ({ ...s, src: j })) })) as unknown as FitExercise[];
  return Math.max(5, Math.round(estimateSeconds(exs) / 60 / 5) * 5);
}
const checkinMinutes = (b: CheckinTemplate) => Math.max(3, Math.round(b.sections.reduce((n, s) => n + s.questions.length, 0) * 0.4 + b.photos.slots.length * 0.5));

export interface LiveClientFacts { facts: ClientFacts; coach: CoachFacts; email: string | null; trainingDays: number[]; planned: number }

/** Everything the reminder rules need about Rhys's clients, read as Rhys. Archived clients are left out. */
async function readFacts(c: Tx, coach: Who, today: string, only?: string): Promise<LiveClientFacts[]> {
  const clients = await all<{ id: string; name: string; status: string; user_id: string | null; tier_id: string | null; email: string | null }>(c,
    `select id, preferred_name name, status::text status, user_id, tier_id, email from client where status <> 'archived' ${only ? "and id = $1" : ""} order by preferred_name`, only ? [only] : []);
  const since = addDays(today, -21);
  const out: LiveClientFacts[] = [];
  for (const cl of clients) {
    const prefs = await readPrefs(c, cl.id);
    const push = Boolean((await one<{ p: boolean }>(c, "select client_has_push($1) p", [cl.id]))?.p);
    const ci = cl.tier_id ? await one<{ body: CheckinTemplate }>(c, "select body from checkin_template_version where tier_id = $1 and status = 'published'", [cl.tier_id]) : null;
    const hb = cl.tier_id ? await habitsFor(c, cl.id) : null;
    const checkinsIn = (await all<{ d: string }>(c, "select to_char(due_on, 'YYYY-MM-DD') d from checkin where client_id = $1 and status = 'submitted' and due_on >= $2", [cl.id, since])).map((r) => r.d);
    const sessionsDone = (await all<{ d: string }>(c, `select distinct to_char((started_at at time zone '${TZ}')::date, 'YYYY-MM-DD') d from workout_session where client_id = $1 and status = 'finished' and started_at >= $2::date - 1 order by 1`, [cl.id, since])).map((r) => r.d);
    const lastEver = (await one<{ d: string | null }>(c, `select to_char(max((started_at at time zone '${TZ}')::date), 'YYYY-MM-DD') d from workout_session where client_id = $1 and status = 'finished'`, [cl.id]))?.d ?? undefined;
    // the published programme's workouts, and which one's next
    const ws = await all<{ title: string; position: number }>(c, `
      select t.title, t.position from workout_template t
        join programme_version v on v.id = t.programme_version_id and v.status = 'published'
        join programme p on p.id = v.programme_id and p.active and p.client_id = $1
       order by t.position`, [cl.id]);
    const last = await one<{ position: number | null }>(c, "select t.position from workout_session s left join workout_template t on t.id = s.workout_template_id where s.client_id = $1 and s.status = 'finished' order by s.started_at desc limit 1", [cl.id]);
    const nextIdx = ws.length ? (last?.position != null ? (ws.findIndex((w) => w.position === last.position) + 1) % ws.length : 0) : -1;
    const next = nextIdx >= 0 ? ws[nextIdx] ?? ws[0] : undefined;
    let sessionMinutes = 0;
    if (next) {
      const prog = await loadProgramme(coach, cl.id, c);
      sessionMinutes = minutesOf(prog.published?.body.workouts[next.position]);
    }
    const targets = await loadTargets(coach, cl.id, c);
    const planned = Math.min(7, targets?.targets.training.daysPerWeek || ws.length);

    // training days ahead, never more than planned in a week (rest days never get one)
    const plan: Record<string, string> = {};
    if (next && planned > 0) {
      const perWeek = new Map<string, number>();
      for (let i = -6; i < 14; i++) {
        const d = addDays(today, i);
        const monday = addDays(d, 1 - weekdayOf(d));
        if (!perWeek.has(monday)) perWeek.set(monday, sessionsDone.filter((x) => x >= monday && x <= addDays(monday, 6) && x < today).length);
        if (i < 0 || !prefs.trainingDays.includes(weekdayOf(d))) continue;
        const used = perWeek.get(monday)!;
        if (used >= planned) continue;
        perWeek.set(monday, used + 1);
        plan[d] = next.title;
      }
    }
    const logs = hb ? await all<{ habit_key: string }>(c, "select habit_key from habit_log where client_id = $1 and day = $2 and done", [cl.id, today]) : [];
    const habitsToday = hb ? habitsForDay(hb.body, weekdayOf(today)) : [];
    // someone who has tapped "Complete for the day" has said they're finished: no nudge about what's left
    const finished = hb ? !!(await one(c, "select 1 from habit_day_done where client_id = $1 and day = $2", [cl.id, today])) : false;
    const habitsLeft = { [today]: finished ? 0 : habitsToday.filter((h) => !logs.some((l) => l.habit_key === h.id)).length };

    const inv = await one<{ sent: string; used: string | null }>(c, `select to_char(created_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') sent, to_char(used_at, 'YYYY-MM-DD') used from client_invite where client_id = $1 order by created_at desc limit 1`, [cl.id]);
    const phases = await all<{ title: string; starts: string; weeks: number }>(c, "select title, to_char(starts_on, 'YYYY-MM-DD') starts, weeks from roadmap_phase where client_id = $1 order by starts_on", [cl.id]);
    const curI = phases.findIndex((p) => p.starts <= today && addDays(p.starts, p.weeks * 7 - 1) >= today);
    const cur = curI >= 0 ? phases[curI]! : null;

    // scheduled reminders already recorded for them today (the key ends in the date): they count toward the cap
    const sentToday = (await all<{ kind: string }>(c, "select distinct kind from notification where client_id = $1 and kind = any($2::text[]) and right(dedupe_key, 10) = $3",
      [cl.id, [...SCHEDULED_CLIENT_KINDS], today])).map((r) => r.kind);

    const status: ClientFacts["status"] = cl.status === "paused" ? "paused" : "active";
    const first = cl.name.trim().split(/\s+/)[0] ?? cl.name;
    out.push({
      email: cl.email, trainingDays: prefs.trainingDays, planned,
      facts: {
        id: cl.id, first, status, joined: Boolean(cl.user_id),
        prefs: { off: prefs.off, quiet: prefs.quiet, push },
        checkinDay: ci?.body.dueDay ?? 0, checkinMinutes: ci ? checkinMinutes(ci.body) : 0,
        checkinsIn, plan, sessionMinutes, sessionsDone, habitsLeft, sentToday,
      },
      coach: {
        id: cl.id, name: cl.name, status, checkinDay: ci?.body.dueDay ?? 0, checkinsIn,
        ...(lastEver ? { lastSession: lastEver } : {}),
        ...(inv ? { invite: { sentAt: inv.sent, ...(inv.used || cl.user_id ? { acceptedAt: inv.used ?? today } : {}) } } : cl.user_id ? { invite: { sentAt: today, acceptedAt: today } } : {}),
        ...(cur ? { phase: { name: cur.title, end: addDays(cur.starts, cur.weeks * 7 - 1), ...(phases[curI + 1] ? { next: phases[curI + 1]!.title } : {}) } } : {}),
      },
    });
  }
  return out;
}

/**
 * Only what Rhys's morning list needs (CoachFacts), for all his clients in a few queries rather than
 * readFacts()'s dozen per client. Worked out the same way as the `coach` part of readFacts().
 */
async function readCoachFacts(c: Tx, today: string): Promise<CoachFacts[]> {
  const rows = await all<{
    id: string; name: string; status: string; joined: boolean; dueDay: number | null; checkinsIn: string[]; lastSession: string | null;
    sent: string | null; used: string | null; phases: { title: string; starts: string; weeks: number }[];
  }>(c, `
    select cl.id, cl.preferred_name name, cl.status::text status, cl.user_id is not null joined,
           (select (v.body->>'dueDay')::int from checkin_template_version v where v.tier_id = cl.tier_id and v.status = 'published') "dueDay",
           array(select to_char(k.due_on, 'YYYY-MM-DD') from checkin k where k.client_id = cl.id and k.status = 'submitted' and k.due_on >= $1) "checkinsIn",
           (select to_char(max((s.started_at at time zone '${TZ}')::date), 'YYYY-MM-DD') from workout_session s where s.client_id = cl.id and s.status = 'finished') "lastSession",
           i.sent, i.used,
           coalesce((select json_agg(json_build_object('title', p.title, 'starts', to_char(p.starts_on, 'YYYY-MM-DD'), 'weeks', p.weeks) order by p.starts_on)
                       from roadmap_phase p where p.client_id = cl.id), '[]') phases
      from client cl
      left join lateral (select to_char(created_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') sent, to_char(used_at, 'YYYY-MM-DD') used
                           from client_invite where client_id = cl.id order by created_at desc limit 1) i on true
     where cl.status <> 'archived' order by cl.preferred_name`, [addDays(today, -21)]);
  return rows.map((cl) => {
    const curI = cl.phases.findIndex((p) => p.starts <= today && addDays(p.starts, p.weeks * 7 - 1) >= today);
    const cur = curI >= 0 ? cl.phases[curI]! : null;
    const status: CoachFacts["status"] = cl.status === "paused" ? "paused" : "active";
    return {
      id: cl.id, name: cl.name, status, checkinDay: cl.dueDay ?? 0, checkinsIn: cl.checkinsIn,
      ...(cl.lastSession ? { lastSession: cl.lastSession } : {}),
      ...(cl.sent ? { invite: { sentAt: cl.sent, ...(cl.used || cl.joined ? { acceptedAt: cl.used ?? today } : {}) } } : cl.joined ? { invite: { sentAt: today, acceptedAt: today } } : {}),
      ...(cur ? { phase: { name: cur.title, end: addDays(cur.starts, cur.weeks * 7 - 1), ...(cl.phases[curI + 1] ? { next: cl.phases[curI + 1]!.title } : {}) } } : {}),
    };
  });
}

/** Rhys's morning list inside a transaction he already has open. */
export async function morningAlerts(c: Tx, coach: Who, today = londonDate()): Promise<CoachAlert[]> {
  return coachAlerts(effectiveAutomations(await readAutos(c, coach.userId)), await readCoachFacts(c, today), today);
}

/** For Rhys's page: settings, each client's facts (for the week preview) and this morning's list. */
export async function automationBoard(coach: Who): Promise<{ autos: Automation[]; clients: LiveClientFacts[]; today: string; pushReady: boolean; emailReady: boolean; coachPush: boolean }> {
  const today = londonDate();
  return asUser(coach, async (c) => {
    const autos = await readAutos(c, coach.userId);
    const clients = await readFacts(c, coach, today);
    const coachPush = Boolean(await one(c, "select 1 from push_subscription where user_id = $1 limit 1", [coach.userId]));
    return { autos, clients, today, pushReady: pushConfigured(), emailReady: emailConfigured(), coachPush };
  });
}

/** Rhys's morning list, for the client list page. */
export async function morningList(coach: Who): Promise<CoachAlert[]> {
  const today = londonDate();
  return asUser(coach, (c) => morningAlerts(c, coach, today));
}

/* ------------------------------ sending ------------------------------ */

export interface Delivery { clientId: string | null; kind: string; title: string; body: string; channel: Reminder["channel"]; key: string; email: string | null; url: string;
  /** which slot on the lock screen it takes. Left out, it's the kind */
  tag?: string; renotify?: boolean }

/** An opaque lock-screen slot for one event, so two clients doing the same thing never replace each other. */
export const slot = (event: string) => createHash("sha256").update(event).digest("hex").slice(0, 20);

/** Push to every device; if none took it and Rhys allows email for this one, email instead. */
export async function deliver(coach: Who, d: Delivery, emailAllowed: boolean): Promise<"push" | "email" | "inbox"> {
  if (d.channel === "inbox") return "inbox";
  let pushed = false;
  if (d.channel === "push" && pushConfigured()) {
    const targets = await asUser(coach, (c) => all<PushTarget>(c, "select * from push_targets($1)", [d.clientId]));
    for (const t of targets) {
      const r = await sendPush(t, { title: d.title, body: d.body, url: d.url, tag: d.tag ?? d.kind, ...(d.renotify ? { renotify: true } : {}) });
      if (r === "ok") pushed = true;
      if (r !== "failed") await asUser(coach, (c) => c.query("select push_result($1, $2)", [t.id, r === "ok"]));
    }
  }
  if (pushed) return "push";
  if ((d.channel === "email" || emailAllowed) && d.email && emailConfigured()) {
    const r = await sendEmail(reminderEmail(d.title, d.body, `${appUrl()}${d.url}`, d.key, d.email));
    if (r.ok) return "email";
  }
  return "inbox";
}

const URL_FOR: Partial<Record<AutomationId, string>> = {
  checkin_eve: "/app/check-in", checkin_day: "/app/check-in", checkin_late: "/app/check-in",
  session_morning: "/app/train", habits_evening: "/app", rhys_replied: "/app/check-in", from_rhys: "/app/updates", plan_changed: "/app",
  booking_cancelled: "/app/book", booking_moved: "/app/book", goal_agreed: "/app/goals", rhys_reacted: "/app/progress", rhys_asks: "/app/proof",
  coach_digest: "/rhys", coach_booking: "/rhys/bookings", coach_goal_proposed: "/rhys/goals", coach_proof: "/rhys/proof",
};

/**
 * One pass for one coach at one moment. Scheduled reminders whose time has come (and isn't more
 * than LATE_LIMIT_MIN old), worked out from fresh facts, written once, then sent.
 */
export async function tickCoach(coach: Who, now = new Date()): Promise<{ sent: number; skipped: number }> {
  const date = londonDate(now);
  const time = londonTime(now);
  const t = mins(time);
  const { out } = await asUser(coach, async (c) => {
    const autos = effectiveAutomations(await readAutos(c, coach.userId));
    const facts = await readFacts(c, coach, date);
    const out: { d: Delivery; emailIfNoPush: boolean }[] = [];
    for (const f of facts) {
      for (const r of remindersForDay(autos, f.facts, date)) {
        const at = mins(r.at);
        if (at > t || t - at > LATE_LIMIT_MIN || inQuietHours(time, f.facts.prefs.quiet)) continue;
        const id = await one<{ id: string | null }>(c, "select record_notification($1, $2, $3, $4, $5, $6) id", [f.facts.id, r.id, r.key, r.title, r.body, r.channel]);
        if (!id?.id) continue;
        out.push({ d: { clientId: f.facts.id, kind: r.id, title: r.title, body: r.body, channel: r.channel, key: r.key, email: f.email, url: URL_FOR[r.id] ?? "/app" }, emailIfNoPush: autos.find((a) => a.id === r.id)!.emailIfNoPush });
      }
    }
    // Rhys's morning list: one notification, only if someone needs Rhys
    const dg = autos.find((a) => a.id === "coach_digest");
    if (dg?.on && dg.time && mins(dg.time) <= t && t - mins(dg.time) <= LATE_LIMIT_MIN) {
      const digest = coachDigest(autos, coachAlerts(autos, facts.map((f) => f.coach), date));
      if (digest) {
        const key = `coach_digest:${coach.userId}:${date}`;
        const hasPush = Boolean(await one(c, "select 1 from push_subscription where user_id = $1 limit 1", [coach.userId]));
        const channel: Reminder["channel"] = hasPush ? "push" : dg.emailIfNoPush ? "email" : "inbox";
        const id = await one<{ id: string | null }>(c, "select record_notification(null, 'coach_digest', $1, $2, $3, $4) id", [key, digest.title, digest.body, channel]);
        const me = await one<{ email: string }>(c, "select email from app_user where id = $1", [coach.userId]);
        if (id?.id) out.push({ d: { clientId: null, kind: "coach_digest", title: digest.title, body: digest.body, channel, key, email: me?.email ?? null, url: "/rhys" }, emailIfNoPush: dg.emailIfNoPush });
      }
    }
    return { out };
  });
  let sent = 0;
  for (const { d, emailIfNoPush } of out) {
    const how = await deliver(coach, d, emailIfNoPush);
    if (how !== "inbox") sent++;
  }
  return { sent, skipped: out.length - sent };
}

/** Every coach, now. Called by /api/cron/tick. */
export async function runTick(now = new Date()): Promise<{ coaches: number; sent: number; written: number; movedUp: number }> {
  const ids = await asLogin((c) => all<{ id: string }>(c, "select coach_user_ids() id"));
  // Moving up: the once-a-day check (ladder.ts). Loaded here, not at the top, as it uses coachNoteInTx from this file.
  const { ladderTick } = await import("./ladder");
  let sent = 0, written = 0, movedUp = 0;
  for (const { id } of ids) {
    const coach: Who = { userId: id, role: "coach" };
    const r = await tickCoach(coach, now);
    sent += r.sent; written += r.sent + r.skipped;
    // a problem here never stops the reminders
    try { movedUp += (await ladderTick(coach, now)).moved; } catch (e) { console.error("ladder check failed", e instanceof Error ? e.message : e); }
    // Shred 8 nudges (group-nudges.ts, which imports this file); also never stops the reminders
    try { const { groupNudgeTick } = await import("./group-nudges"); sent += (await groupNudgeTick(coach, now)).sent; } catch (e) { console.error("group nudges failed", e instanceof Error ? e.message : e); }
  }
  return { coaches: ids.length, sent, written, movedUp };
}

/** One client's name, switches, quiet hours and whether a phone's set up, for a message about something that's just happened. */
export async function clientFactsForEvent(c: Tx, cid: string): Promise<{ facts: ClientFacts; email: string | null } | null> {
  const cl = await one<{ name: string; user_id: string | null; email: string | null; status: string }>(c, "select preferred_name name, user_id, email, status::text status from client where id = $1 and status <> 'archived'", [cid]);
  if (!cl) return null;
  const prefs = await readPrefs(c, cid);
  const push = Boolean((await one<{ p: boolean }>(c, "select client_has_push($1) p", [cid]))?.p);
  return { email: cl.email, facts: { id: cid, first: cl.name.split(/\s+/)[0] ?? cl.name, status: cl.status === "paused" ? "paused" : "active", joined: Boolean(cl.user_id), prefs: { off: prefs.off, quiet: prefs.quiet, push }, checkinDay: 0, checkinMinutes: 0, checkinsIn: [], plan: {}, sessionMinutes: 0, sessionsDone: [] } };
}

/**
 * Something Rhys did reached a client: a reply, an announcement, a file, a win or a plan change.
 * Not capped, but in their quiet hours it only goes in the list (no buzz, no email).
 */
export async function notifyEvent(coach: Who, clientIds: string[], id: ClientEventId, ref: string, vars: Partial<Record<Placeholder, string>> = {}, now = new Date(),
  /** fixed words in place of Rhys's (a session moved goes under the same switch as a cancelled one) */
  words?: { title: string; body: string }): Promise<number> {
  const ids = [...new Set(clientIds.filter(isUuid))];
  if (!ids.length) return 0;
  const time = londonTime(now);
  const date = londonDate(now);
  const todo = await asUser(coach, async (c) => {
    const autos = effectiveAutomations(await readAutos(c, coach.userId));
    const a = autos.find((x) => x.id === id)!;
    const out: { d: Delivery; emailIfNoPush: boolean }[] = [];
    for (const cid of ids) {
      const cl = await clientFactsForEvent(c, cid);
      if (!cl) continue;
      const { facts } = cl, { prefs } = facts;
      const e = eventNotification(autos, facts, id, `${ref}:${date}`, vars);
      if (!e) continue;
      const n = words ? { ...e, title: words.title, body: words.body } : e;
      const quiet = inQuietHours(time, prefs.quiet);
      const channel = quiet ? "inbox" : n.channel;
      const row = await one<{ id: string | null }>(c, "select record_notification($1, $2, $3, $4, $5, $6) id", [cid, id, n.key, n.title, n.body, channel]);
      if (row?.id) out.push({ d: { clientId: cid, kind: id, title: n.title, body: n.body, channel, key: n.key, email: cl.email, url: URL_FOR[id] ?? "/app" }, emailIfNoPush: !quiet && a.emailIfNoPush });
    }
    return out;
  });
  for (const { d, emailIfNoPush } of todo) await deliver(coach, d, emailIfNoPush);
  return todo.length;
}

/**
 * Something a client did that Rhys wants to hear about straight away: a booking, a cancellation or a
 * goal suggestion. It's sent as Rhys, since only the coach role writes notifications, and only after
 * checking the client really is one of Rhys's. In Rhys's quiet hours it only goes in the list.
 */
export async function notifyCoach(coachUserId: string, clientId: string, event: CoachEvent, ref: string, now = new Date()): Promise<boolean> {
  if (!isUuid(coachUserId) || !isUuid(clientId)) return false;
  const coach: Who = { userId: coachUserId, role: "coach" };
  const d = await asUser(coach, (c) => coachNoteInTx(c, coachUserId, clientId, event, ref, now));
  if (!d) return false;
  await sendCoachNote(coachUserId, d);
  return true;
}

export type CoachNote = Delivery;

/**
 * notifyCoach() inside a transaction already open as Rhys, so the note is written with whatever
 * else that transaction does (a move up and its note go together or not at all). Send it with
 * sendCoachNote() once the transaction's committed.
 */
export async function coachNoteInTx(c: Tx, coachUserId: string, clientId: string, event: CoachEvent, ref: string, now = new Date()): Promise<CoachNote | null> {
  if (!isUuid(coachUserId) || !isUuid(clientId)) return null;
  if (!(await one(c, "select 1 from client where id = $1", [clientId]))) return null;
  const autos = effectiveAutomations(await readAutos(c, coachUserId));
  const n = coachEventNotification(autos, event);
  if (!n) return null;
  const hasPush = Boolean(await one(c, "select 1 from push_subscription where user_id = $1 limit 1", [coachUserId]));
  const channel: Reminder["channel"] = hasPush && !inQuietHours(londonTime(now), DEFAULT_QUIET) ? "push" : "inbox";
  const key = `${n.id}:${clientId}:${ref}`;
  const row = await one<{ id: string | null }>(c, "select record_notification(null, $1, $2, $3, $4, $5) id", [n.id, key, n.title, n.body, channel]);
  const url = n.id === "coach_intake_answered" || n.id === "coach_moved_up" || n.id === "coach_notice" ? `/rhys/clients/${clientId}` : URL_FOR[n.id] ?? "/rhys";
  // the list keeps the full line; with private previews on, the lock screen has no name
  return row?.id ? { clientId: null, kind: n.id, ...onLockScreen(autos, n), channel, key, email: null, url, tag: slot(key) } : null;
}

const onLockScreen = (autos: Automation[], n: { title: string; body: string }) =>
  autos.find((a) => a.id === "coach_private")?.on ? PRIVATE_PREVIEW : { title: n.title, body: n.body };

export async function sendCoachNote(coachUserId: string, d: CoachNote): Promise<void> {
  await deliver({ userId: coachUserId, role: "coach" }, d, false);
}

/** Which of Rhys's clients an announcement reaches (everyone, their tier, or them by name). */
export async function announcementReach(coach: Who, announcementId: string): Promise<string[]> {
  if (!isUuid(announcementId)) return [];
  return asUser(coach, async (c) => (await all<{ id: string }>(c, `
    select cl.id from client cl join announcement a on a.id = $1 and a.coach_id = cl.coach_id
     where cl.status <> 'archived' and cl.user_id is not null
       and (a.audience = 'all' or exists (select 1 from announcement_audience x where x.announcement_id = a.id and (x.tier_id = cl.tier_id or x.client_id = cl.id)))`, [announcementId])).map((r) => r.id));
}

/* ------------------------------ the client's side ------------------------------ */

export interface MyReminders {
  autos: Automation[];
  prefs: LivePrefs;
  sent: { id: string; title: string; body: string; at: string; channel: Reminder["channel"]; read: boolean; auto: boolean }[];
  /** "Reply to Rhys" on an automatic message: WhatsApp, or null when Rhys hasn't switched it on */
  replyHref: string | null;
  devices: number;
  pushReady: boolean;
  vapidKey: string;
}

export async function myReminders(who: Me): Promise<MyReminders> {
  return asUser(who, async (c) => {
    const coach = await one<{ coach_id: string }>(c, "select coach_id from client where id = $1", [who.clientId]);
    const autos = effectiveAutomations(await readAutos(c, coach!.coach_id));
    const prefs = await readPrefs(c, who.clientId);
    const sent = await all<{ id: string; title: string; body: string; at: string; channel: Reminder["channel"]; read: boolean; auto: boolean }>(c, `
      select id, (kind = 'pr_congrats' or kind like 'auto\\_%') auto, title, body, to_char(sent_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') at, channel, read_at is not null read
        from notification where user_id = $1 and sent_at > now() - interval '14 days' order by sent_at desc limit 40`, [who.userId]);
    const devices = (await one<{ n: number }>(c, "select count(*)::int n from push_subscription where user_id = $1", [who.userId]))?.n ?? 0;
    const wa = await one<{ whatsapp: string; name: string }>(c, `
      select cc.whatsapp, me.preferred_name name from client me join coach_contact cc on cc.coach_id = me.coach_id
       where me.id = $1 and cc.whatsapp_on and cc.whatsapp is not null`, [who.clientId]);
    return { autos, prefs, sent, replyHref: wa ? whatsAppLink(wa.whatsapp, wa.name) : null, devices, pushReady: pushConfigured(), vapidKey: vapidPublicKey() };
  });
}

/** Unread reminders, for the dot on Today. */
export async function unreadCount(who: Who): Promise<number> {
  return asUser(who, async (c) => (await one<{ n: number }>(c, "select count(*)::int n from notification where user_id = $1 and read_at is null and sent_at > now() - interval '14 days'", [who.userId]))?.n ?? 0);
}

export async function markAllRead(who: Who): Promise<void> {
  await asUser(who, (c) => c.query("select mark_notification_read(id) from notification where user_id = $1 and read_at is null", [who.userId]));
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
export async function saveMyPrefs(who: Me, input: { off?: unknown; quiet?: unknown; trainingDays?: unknown }): Promise<Result> {
  const switchable = DEFAULT_AUTOMATIONS.filter((a) => META[a.id].audience === "client" && !META[a.id].required).map((a) => a.id);
  const off = Array.isArray(input.off) ? [...new Set(input.off.filter((x): x is ClientAutomationId => switchable.includes(x as ClientAutomationId)))] : null;
  const q = input.quiet as { from?: unknown; to?: unknown } | undefined;
  const quiet = q && typeof q.from === "string" && typeof q.to === "string" && HHMM.test(q.from) && HHMM.test(q.to) ? { from: q.from, to: q.to } : null;
  const td = Array.isArray(input.trainingDays) ? [...new Set(input.trainingDays.filter((d): d is number => Number.isInteger(d) && d >= 1 && d <= 7))].sort() : null;
  if (!off || !quiet || !td) return { ok: false, error: "Something's not filled in right." };
  await asUser(who, (c) => c.query(`
    insert into notification_pref (client_id, off, quiet_from, quiet_to, training_days) values ($1, $2, $3, $4, $5)
    on conflict (client_id) do update set off = excluded.off, quiet_from = excluded.quiet_from, quiet_to = excluded.quiet_to, training_days = excluded.training_days`,
    [who.clientId, off, quiet.from, quiet.to, td]));
  return { ok: true };
}

/** This phone said yes to notifications. Same endpoint again just refreshes the keys. */
export async function savePushSubscription(who: Who, sub: { endpoint: unknown; keys?: { p256dh?: unknown; auth?: unknown } }): Promise<Result> {
  const problem = pushSubProblem(sub);
  if (problem) return { ok: false, error: problem };
  await asUser(who, (c) => c.query("select claim_push_endpoint($1, $2, $3)", [sub.endpoint, sub.keys!.p256dh, sub.keys!.auth]));
  return { ok: true };
}

export async function removePushSubscription(who: Who, endpoint: string): Promise<void> {
  await asUser(who, (c) => c.query("delete from push_subscription where endpoint = $1 and user_id = $2", [endpoint, who.userId]));
}

/** The days the client said they train (1 Monday to 7 Sunday), for marking rest days on Today. Empty if they haven't said. */
export async function myTrainingDays(who: Me): Promise<number[]> {
  return asUser(who, async (c) => (await readPrefs(c, who.clientId)).trainingDays);
}

/* ------------------------------ who did what ------------------------------ */

/** Food logged in one sitting buzzes once. Every entry still goes in Activity. */
const FOOD_GROUP_MIN = 30;
/** Changes to a habit day inside this long of the last line about it are the same log. */
const HABIT_GROUP_MIN = 15;

/** Where a line in Activity, or the notification, opens: that client's record of it. Every page checks the client is Rhys's. */
export function activityPath(id: string, kind: string, ref = ""): string {
  const base = `/rhys/clients/${id}`;
  switch (kind) {
    case "checkin": return isUuid(ref) ? `/rhys/check-ins?id=${ref}` : `${base}#checkins`;
    case "food": case "food_done": return `${base}/trends#food-history`;
    case "swap": return `${base}/meals`;
    case "habits": case "habits_done": case "habits_edit": case "measure": return `${base}/trends#habits`;
    case "cardio": return `${base}/trends#cardio-log`;
    case "daily": return `${base}/trends`;
    case "pr": case "session_done": case "coach_session_done": return isUuid(ref) ? `${base}#session-${ref}` : `${base}#training`;
    case "flag_session": return isUuid(ref) ? `${base}#session-${ref}` : `${base}#training`;
    case "flag_checkin": return isUuid(ref) ? `/rhys/check-ins?id=${ref}` : `${base}#checkins`;
    default: return base;
  }
}

/**
 * Something a client saved, for Rhys: a line in Activity with their name and what they did, and a
 * buzz with the same words if that kind's switched on and it isn't quiet hours. `ref` is the id of
 * what was saved (or its day), so a retry or an offline replay never tells Rhys twice.
 *
 * Both ends come from the signed-in client's own row. The phone never supplies a recipient, a name,
 * the words or where it opens. Someone paused still shows in Activity, without a buzz.
 */
export async function noteActivity(who: Me, a: Activity, ref: string, now = new Date()): Promise<boolean> {
  if (who.role !== "client" || !ref || ref.length > 120) return false;
  const member = await asUser(who, (c) => one<{ coach: string }>(c, "select coach_id coach from client where id = $1 and user_id = $2 and status in ('active', 'paused')", [who.clientId, who.userId]));
  if (!member) return false;
  const coach: Who = { role: "coach", userId: member.coach };
  const d = await asUser(coach, async (c): Promise<Delivery | null> => {
    const cl = await one<{ name: string; paused: boolean }>(c, "select preferred_name name, status = 'paused' paused from client where id = $1 and coach_id = $2 and user_id = $3", [who.clientId, coach.userId, who.userId]);
    if (!cl) return null;
    // one at a time per client, so two saves at once can't both think they're first
    await c.query("select pg_advisory_xact_lock(hashtext('rdh.activity'), hashtext($1))", [who.clientId]);
    const autos = effectiveAutomations(await readAutos(c, coach.userId));
    const hasPush = Boolean(await one(c, "select 1 from push_subscription where user_id = $1 limit 1", [coach.userId]));
    const gate = ALERT_SWITCH[a.kind];
    let loud = hasPush && !cl.paused && Boolean(gate && autos.find((x) => x.id === gate)?.on) && !inQuietHours(londonTime(now), DEFAULT_QUIET);
    const today = londonDate(now);
    const mine = (kinds: ActivityKind[], extra: string, args: unknown[] = []) => one<{ n: number; recent: boolean }>(c, `
      select count(*)::int n, coalesce(bool_or(${extra}), false) recent from notification
       where user_id = $1 and client_id is null and kind = any($2::text[]) and split_part(dedupe_key, ':', 2) = $3`,
      [coach.userId, kinds.map((k) => `activity_${k}`), who.clientId, ...args]);
    const write = async (act: Activity, key: string, buzz: boolean): Promise<Delivery | null> => {
      const kind = act.kind === "session_done" ? "coach_session_done" : `activity_${act.kind}`;
      const w = activityWords(cl.name, act, today);
      const channel: Reminder["channel"] = buzz ? "push" : "inbox";
      const row = await one<{ id: string | null }>(c, "select record_notification(null, $1, $2, $3, $4, $5) id", [kind, key, w.title, w.body, channel]);
      if (!row?.id) return null;
      return { clientId: null, kind, ...onLockScreen(autos, w), channel, key, email: null, url: activityPath(who.clientId, act.kind, ref), tag: slot(key) };
    };

    if (a.kind === "habits" || a.kind === "habits_done" || a.kind === "habits_edit" || a.kind === "measure") {
      const day = a.habits.day;
      const log: ActivityKind[] = ["habits", "habits_done", "habits_edit"];
      const about = await one<{ n: number; edits: number; recent: boolean }>(c, `
        select count(*)::int n, count(*) filter (where kind = 'activity_habits_edit')::int edits, coalesce(max(sent_at) > now() - make_interval(mins => $5), false) recent
          from notification where user_id = $1 and client_id is null and kind = any($2::text[])
           and split_part(dedupe_key, ':', 2) = $3 and split_part(dedupe_key, ':', 3) = $4`,
        [coach.userId, log.map((k) => `activity_${k}`), who.clientId, day, HABIT_GROUP_MIN]);
      const started = (about?.n ?? 0) > 0;
      if (a.kind !== "habits_edit" && !(a.kind === "habits" && started)) {
        const first = await write(a, `${a.kind}:${who.clientId}:${day}`, loud);
        // a day finished after it was started takes the same slot as "logged their daily habits", and buzzes
        if (first) return a.kind === "measure" ? first : { ...first, tag: slot(`habits:${who.clientId}:${day}`), ...(a.kind === "habits_done" ? { renotify: true } : {}) };
      }
      // a change to a day Rhys has already heard about: one line, never a buzz
      if (!started || about!.recent) return null;
      return write({ kind: "habits_edit", habits: a.habits }, `habits_edit:${who.clientId}:${day}:${about!.edits + 1}`, false);
    }
    if (a.kind === "food" && loud) {
      const f = await mine(["food"], "channel = 'push' and sent_at > now() - make_interval(mins => $4)", [FOOD_GROUP_MIN]);
      if (f?.recent) loud = false;
    }
    return write(a, `${a.kind === "session_done" ? "coach_session_done" : a.kind}:${who.clientId}:${ref}`, loud);
  });
  if (!d) return false;
  if (d.channel === "push") await deliver(coach, d, false);
  return true;
}
