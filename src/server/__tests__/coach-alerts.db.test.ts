/**
 * Who did what, and Rhys's automatic messages, end to end against a real Postgres: the same server
 * actions and sync route the app calls, with a fake push service, so what's checked is the payload a
 * phone would get. Needs TEST_DATABASE_URL (see live.db.test.ts). Made-up people only.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { appendFileSync, readFileSync } from "node:fs";
import vm from "node:vm";
import pg from "pg";

const ADMIN = process.env.TEST_DATABASE_URL;
const DB = `${process.env.TEST_DB_NAME ?? "rdh_live_test"}_alerts`;

type Jar = Map<string, string>;
let jar: Jar = new Map();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (k: string) => (jar.has(k) ? { name: k, value: jar.get(k)! } : undefined),
    set: (k: string, v: string) => void jar.set(k, v),
    delete: (k: string) => void jar.delete(k),
  }),
  headers: async () => new Headers({ "cf-connecting-ip": "203.0.113.9", "user-agent": "vitest" }),
}));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`redirect ${to}`); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
const later: Promise<unknown>[] = [];
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: (job: () => Promise<unknown>) => void later.push(job()) }));

interface Payload { title: string; body: string; url: string; tag: string; renotify?: boolean }
const pushed: { to: string; payload: Payload }[] = [];
vi.mock("web-push", () => ({ default: { sendNotification: async (sub: { endpoint: string }, payload: string) => { pushed.push({ to: sub.endpoint.split("/").at(-1)!, payload: JSON.parse(payload) }); return { statusCode: 201 }; } } }));

const LOG = process.env.ALERT_LOG;
const show = (name: string) => { if (LOG) appendFileSync(LOG, `${name}\n${pushed.map((p) => `  ${p.to}: ${p.payload.title} | ${p.payload.body} | ${p.payload.url.replace(/[0-9a-f-]{36}/g, "<id>")}`).join("\n") || "  (no push)"}\n`); };

type Client = { userId: string; role: "client"; clientId: string };
const NAMES = ["Sam", "Alex", "Jamie", "Morgan", "Lee"] as const;
type Name = (typeof NAMES)[number];
const PRIVATE = /\bkg\b|\bkcal\b|\d+(\.\d+)?\s?(kg|g|lb)\b|bodyweight|knee|78\.4/i;

describe.skipIf(!ADMIN)("Who did what, against Postgres with a fake push service", () => {
  let coachLib: typeof import("../live/coach");
  let client: typeof import("../live/client");
  let auto: typeof import("../live/auto-messages");
  let rem: typeof import("../live/reminders");
  let feedLib: typeof import("../live/activity");
  let act: typeof import("../actions/client");
  let route: typeof import("@/app/api/sync/route");
  let crypto: typeof import("../crypto");
  let auth: typeof import("../auth");
  let db: typeof import("../db");
  let su: pg.Client;
  let rhys: { userId: string; role: "coach" }, other: { userId: string; role: "coach" };
  const jars = {} as Record<Name, Jar>, who = {} as Record<Name, Client>;
  const workouts = {} as Record<Name, { id: string; title: string }[]>;
  let ex: string, ex2: string;
  const plus = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
  const monday = plus(today, -((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7));
  const noon = (d = today) => new Date(`${d}T12:00:00Z`);

  const settle = async () => { while (later.length) await Promise.all(later.splice(0)); };
  const toRhys = () => pushed.filter((p) => p.to === "rhys").map((p) => p.payload);
  const to = (n: Name) => pushed.filter((p) => p.to === n.toLowerCase()).map((p) => p.payload);
  const inbox = async (n: Name, kind = "%") => (await su.query("select kind, title, body, channel from notification where client_id = $1 and kind like $2 order by sent_at", [who[n].clientId, kind])).rows as { kind: string; title: string; body: string; channel: string }[];
  const feed = async (n: Name) => (await feedLib.activityFeed(rhys)).filter((x) => x.client === who[n].clientId);
  const habits = async (n: Name, day: string, entries: Record<string, number | boolean>, complete = false) => {
    jar = jars[n];
    const r = await act.saveHabitDayAction(day, Object.entries(entries).map(([habitKey, v]) => ({ habitKey, done: v === true, value: typeof v === "number" ? v : null })), complete);
    await settle();
    return r;
  };
  const ALL = { h_weigh: 78.4, h_steps: 9000, h_water: 3, h_protein: true };
  const sync = async (n: Name, body: unknown) => {
    jar = jars[n];
    const res = await route.POST(new Request("http://localhost:3000/api/sync", { method: "POST", headers: { origin: "http://localhost:3000", host: "localhost:3000", "content-type": "application/json" }, body: JSON.stringify(body) }));
    await settle();
    return { status: res.status, ...(await res.json()) as object } as { status: number; result?: string };
  };
  const finished = (n: Name, o: { id?: string; kg: number; reps?: number; day?: string; notes?: string; w?: number; rev?: number; title?: string }) => {
    const id = o.id ?? crypto.uuid(), day = o.day ?? today, w = workouts[n][o.w ?? 0]!;
    return {
      op: { opId: crypto.uuid(), kind: "session.finish", sessionId: id, payload: {} },
      session: {
        id, workoutId: w.id, prescriptionVersion: 1, title: o.title ?? w.title, status: "finished", startedAt: `${day}T10:00:00.000Z`, finishedAt: `${day}T10:50:00.000Z`, notes: o.notes ?? "", rev: o.rev ?? 1,
        sets: [{ id: `${ex}#0`, exerciseId: ex, setIndex: 0, type: "straight", loadKg: o.kg, reps: o.reps ?? 8, rir: 2, completedAt: `${day}T10:20:00.000Z` }],
      },
    };
  };
  /** history that's already there, without going near the app */
  const past = async (n: Name, day: string, kg: number, exercise = ex) => {
    const id = crypto.uuid();
    await su.query("insert into workout_session (id, client_id, title_snapshot, status, started_at, finished_at) values ($1,$2,'Earlier','finished',$3,$4)", [id, who[n].clientId, `${day}T09:00:00Z`, `${day}T09:40:00Z`]);
    await su.query("insert into logged_set (id, client_id, session_id, exercise_id, type, position, load_kg, reps, completed_at) values (gen_random_uuid(),$1,$2,$3,'working',0,$4,8,$5)", [who[n].clientId, id, exercise, kg, `${day}T09:20:00Z`]);
    return id;
  };
  const setRule = async (trigger: string, p: object) => {
    const rules = await auto.autoMessageRules(rhys);
    expect(await auto.saveAutoMessages(rhys, rules.map((r) => (r.trigger === trigger ? { ...r, ...p } : r)))).toEqual({ ok: true });
  };
  const setAuto = async (id: string, on: boolean) => expect(await rem.saveAutomations(rhys, (await rem.coachAutomationsLive(rhys)).map((a) => (a.id === id ? { ...a, on } : a)))).toEqual({ ok: true });
  const wipe = async (n: Name) => {
    for (const t of ["logged_set", "workout_session", "habit_log", "habit_day_done", "auto_message_sent", "nutrition_entry", "client_exercise_note"]) await su.query(`delete from ${t} where client_id = $1`, [who[n].clientId]);
    await su.query("delete from notification where client_id = $1 or split_part(dedupe_key, ':', 2) = $1::text", [who[n].clientId]);
  };

  beforeAll(async () => {
    // midday, so quiet hours don't depend on when the tests are run. Only Date is faked
    vi.useFakeTimers({ toFake: ["Date"], now: noon() });
    const admin = new pg.Client({ connectionString: ADMIN });
    await admin.connect();
    await admin.query(`drop database if exists ${DB} with (force)`);
    await admin.query(`create database ${DB}`);
    await admin.end();
    const url = new URL(ADMIN!);
    url.pathname = `/${DB}`;
    Object.assign(process.env, { DATABASE_URL: url.toString(), SETUP_TOKEN: "test-setup-token-0123456789", RDH_MODE: "live", APP_URL: "http://localhost:3000", VAPID_PUBLIC_KEY: "x", VAPID_PRIVATE_KEY: "x", VAPID_SUBJECT: "mailto:test@example.test" });
    // @ts-expect-error plain .mjs script
    const { migrate } = await import("../../../scripts/migrate.mjs");
    await migrate(process.env.DATABASE_URL);
    [auth, coachLib, client, auto, rem, feedLib, act, route, crypto, db] = await Promise.all([import("../auth"), import("../live/coach"), import("../live/client"), import("../live/auto-messages"), import("../live/reminders"), import("../live/activity"), import("../actions/client"), import("@/app/api/sync/route"), import("../crypto"), import("../db")]);
    const seed = await import("../seed");
    su = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await su.connect();

    const r = await auth.setupStart({ token: process.env.SETUP_TOKEN!, name: "Rhys", email: "rhys@example.test", password: "a-long-test-password" });
    if (!r.ok) throw new Error(r.error);
    await auth.setupFinish(process.env.SETUP_TOKEN!, crypto.totpAt(r.secret, crypto.stepOf(Date.now())), seed.seedCoach);
    const rhysJar = jar;
    rhys = { userId: (await auth.getSession())!.userId, role: "coach" };
    const tier = (await coachLib.loadSetup(rhys)).setup.tiers[0]!.id;
    const lib = (await coachLib.listExercises(rhys)).filter((e) => e.loading === "bilateral_total");
    ex = lib[0]!.id; ex2 = lib[1]!.id;
    const { workingSet } = await import("@/domain/coaching/programme");
    const sub = (user: string, slug: string) => su.query("insert into push_subscription (id, user_id, endpoint, p256dh, auth) values (gen_random_uuid(), $1, $2, 'k', 'a')", [user, `https://fcm.googleapis.com/${slug}`]);
    await sub(rhys.userId, "rhys");
    for (const name of NAMES) {
      jar = rhysJar;
      const c = await coachLib.createClient(rhys, { name, email: `${name.toLowerCase()}@example.test`, tierId: tier });
      if (!c.ok) throw new Error(c.error);
      const inv = await auth.makeInvite(rhys, c.id);
      if (!inv.ok) throw new Error(inv.error);
      jar = jars[name] = new Map();
      await auth.acceptInvite(inv.token);
      const s = await auth.getSession();
      who[name] = { userId: s!.userId, role: "client", clientId: s!.clientId! };
      await sub(s!.userId, name.toLowerCase());
      const p = await coachLib.saveProgramme(rhys, c.id, { name: "Block 1", timeFit: { allowed: [], minMinutes: 30 }, workouts: ["Lower A", "Upper A", "Full body"].map((title) => ({ title, exercises: [{ exerciseId: ex, sets: [workingSet()] }] })) }, true);
      if (!p.ok) throw new Error(p.error);
      workouts[name] = (await client.getToday(who[name])).workouts;
    }
    const oid = crypto.uuid();
    await su.query("insert into app_user (id, email, name, role) values ($1, 'other.coach@example.test', 'Other', 'coach')", [oid]);
    await su.query("insert into coach (user_id) values ($1)", [oid]);
    other = { userId: oid, role: "coach" };
  }, 90_000);

  afterAll(async () => { vi.useRealTimers(); await su?.end(); await db?.pool().end(); });
  beforeEach(async () => { await settle(); pushed.length = 0; });

  /* ------------------------------ Rhys's alerts ------------------------------ */

  it("two clients finishing their habits together both show, by name", async () => {
    await habits("Sam", today, ALL);
    await habits("Alex", today, ALL);
    show("Two clients complete habits close together");
    expect(toRhys().map((p) => p.title)).toEqual(["Sam completed all their habits for today.", "Alex completed all their habits for today."]);
    const [a, b] = toRhys();
    expect(a!.tag).not.toBe(b!.tag);
    // nothing readable in the tag, and it isn't the client's id
    for (const p of toRhys()) { expect(p.tag).toMatch(/^[0-9a-f]{20}$/); expect(JSON.stringify(p)).not.toMatch(PRIVATE); }
    expect(a!.url).toBe(`/rhys/clients/${who.Sam.clientId}/trends#habits`);
    // the same words in Activity
    expect((await feed("Sam"))[0]).toMatchObject({ title: "Sam completed all their habits for today.", client: who.Sam.clientId });
  });

  it("some habits, then all of them, then a change, are told apart from what's saved", async () => {
    // "Complete for the day" with two of four ticked isn't completing them all
    await habits("Lee", today, { h_steps: 9000, h_protein: true }, true);
    expect(toRhys()).toMatchObject([{ title: "Lee logged their daily habits.", body: "2 of 4 ticked so far." }]);
    // tapped again with nothing different: nothing
    await habits("Lee", today, { h_steps: 9000, h_protein: true }, true);
    expect(toRhys()).toHaveLength(1);
    await habits("Lee", today, ALL);
    show("Some habits (Complete tapped at 2 of 4), then all four");
    expect(toRhys()[1]).toMatchObject({ title: "Lee completed all their habits for today.", body: "4 of 4 ticked.", renotify: true });
    expect(toRhys()[1]!.tag).toBe(toRhys()[0]!.tag); // one log, one slot on the lock screen
    // a quick correction is the same log; one much later is a line in Activity and no buzz
    await habits("Lee", today, { h_protein: false });
    expect(await feed("Lee")).toHaveLength(2);
    await su.query("update notification set sent_at = sent_at - interval '40 minutes' where split_part(dedupe_key, ':', 2) = $1", [who.Lee.clientId]);
    await habits("Lee", today, { h_protein: true });
    expect((await feed("Lee"))[0]).toMatchObject({ kind: "activity_habits_edit", title: "Lee updated their habits for today." });
    expect(toRhys()).toHaveLength(2);
  });

  it("a weigh-in on its own is a measurement, without the number, and yesterday says yesterday", async () => {
    await habits("Morgan", today, { h_weigh: 78.4 });
    await habits("Morgan", plus(today, -1), ALL);
    show("A weigh-in on its own, then yesterday's habits filled in");
    expect(toRhys().map((p) => p.title)).toEqual(["Morgan logged a measurement.", "Morgan completed all their habits for yesterday."]);
    expect(JSON.stringify(toRhys())).not.toMatch(PRIVATE);
  });

  it("a workout without a PB is one alert, however often it syncs", async () => {
    const s = finished("Jamie", { kg: 80, title: "<b>made up by the phone</b>" });
    expect((await sync("Jamie", s)).status).toBe(200);
    show("Workout finished, no PB (a first ever workout)");
    // the workout's name is the programme's, not what the phone sent
    expect(toRhys()).toMatchObject([{ title: "Jamie completed a workout.", body: "Lower A.", url: `/rhys/clients/${who.Jamie.clientId}#session-${s.session.id}` }]);
    expect((await sync("Jamie", s)).result).toBe("duplicate");
    await sync("Jamie", { ...s, op: { ...s.op, opId: crypto.uuid() }, session: { ...s.session, rev: 2, notes: "Edited" } });
    expect(toRhys()).toHaveLength(1);
    expect((await feed("Jamie")).filter((x) => x.kind === "coach_session_done")).toHaveLength(1);
  });

  it("a PB adds its own alert, never a second workout one, and the client gets one message", async () => {
    await wipe("Sam");
    await past("Sam", plus(monday, -10), 30);
    await past("Sam", plus(monday, -10), 30, ex2);
    const s = finished("Sam", { kg: 32.5 });
    s.session.sets.push({ ...s.session.sets[0]!, id: `${ex2}#1`, exerciseId: ex2, setIndex: 1, performedExerciseId: ex2 } as never);
    s.session.sets[1]!.id = `${ex}#1`; (s.session.sets[1] as { exerciseId: string }).exerciseId = ex; // a swap to the second lift
    await sync("Sam", s);
    show("Workout with two PBs");
    const titles = toRhys().map((p) => p.title);
    expect(titles.filter((t) => /completed a workout/.test(t))).toHaveLength(1);
    expect(titles.filter((t) => /PB/.test(t))).toEqual(["Sam hit 2 new PBs."]);
    expect(JSON.stringify(toRhys())).not.toMatch(PRIVATE);
    // the client: one message, with the lift, load, reps and what it beat; the lock screen has none of it
    const mine = await inbox("Sam", "pr_congrats");
    if (LOG) appendFileSync(LOG, `  in Sam's app: ${mine[0]?.title} | ${mine[0]?.body}\n`);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ title: "From Rhys (automatic)" });
    expect(mine[0]!.body).toMatch(/ PB, Sam\. 32\.5 kg for 8 reps\. That's up from 30 kg\. Two PBs in that workout\.$/);
    expect(to("Sam")).toMatchObject([{ title: "From Rhys (automatic)", body: "There's a message for you in the app.", url: "/app/reminders#sent" }]);
    // offline retry, a later edit and running the job again: still one
    await sync("Sam", { ...s, op: { ...s.op, opId: crypto.uuid() }, session: { ...s.session, rev: 3 } });
    await Promise.all([auto.afterSession(who.Sam, s.session.id), auto.afterSession(who.Sam, s.session.id)]);
    expect(await inbox("Sam", "pr_congrats")).toHaveLength(1);
    expect(to("Sam")).toHaveLength(1);
    expect(toRhys()).toHaveLength(2);
  });

  it("a workout synced late keeps the day it was done, and an old one sends the client nothing", async () => {
    await wipe("Alex");
    await past("Alex", plus(today, -30), 40);
    await sync("Alex", finished("Alex", { kg: 45, day: plus(today, -1) }));
    show("Offline replay: finished yesterday, synced today");
    expect(toRhys()[0]).toMatchObject({ title: "Alex completed a workout.", body: "Lower A. Finished yesterday." });
    pushed.length = 0;
    await sync("Alex", finished("Alex", { kg: 50, day: plus(today, -12) }));
    expect(toRhys()[0]!.body).toMatch(/^Lower A\. Finished \w+day \d+ \w+\.$/);
    expect(to("Alex")).toEqual([]);
  });

  it("a check-in opens that client's check-in, and nothing they wrote is in the alert", async () => {
    const ctx = await client.getCheckinContext(who.Morgan);
    const q = ctx!.plan.body.sections.flatMap((s) => s.questions);
    const answers = Object.fromEntries(q.map((x) => [x.id, x.kind === "number" ? 78 : x.kind === "scale" ? 5 : x.kind === "choice" ? x.options![0] : "Knee pain on Tuesday"]));
    const id = crypto.uuid();
    const due = ctx!.dueOn;
    await su.query("alter table checkin disable trigger checkin_guard");
    const res = await sync("Morgan", { op: { opId: crypto.uuid(), kind: "checkin.submit", sessionId: id, payload: { id, dueOn: due, answers, templateVersionId: ctx!.plan.versionId, formId: ctx!.plan.versionId, version: ctx!.plan.version, photos: [], submittedAt: new Date().toISOString() } } });
    await su.query("alter table checkin enable trigger checkin_guard");
    expect(res.status).toBe(200);
    show("Check-in sent (it mentions pain)");
    expect(toRhys()).toHaveLength(1);
    expect(toRhys()[0]).toMatchObject({ title: "Morgan submitted a check-in.", url: `/rhys/check-ins?id=${id}` });
    expect(JSON.stringify(toRhys())).not.toMatch(PRIVATE);
    // the pain note is for Rhys, in the app only
    const flag = (await su.query("select title, body, channel from notification where kind = 'activity_flag_checkin'")).rows;
    expect(flag).toEqual([{ title: "Morgan may have mentioned pain or a setback.", body: expect.not.stringMatching(/knee/i), channel: "inbox" }]);
    // and automatic messages wait until Rhys has answered it
    await past("Morgan", plus(today, -20), 20);
    await sync("Morgan", finished("Morgan", { kg: 25 }));
    expect(to("Morgan")).toEqual([]);
    expect(await inbox("Morgan", "pr_congrats")).toEqual([]);
  });

  it("food buzzes once in half an hour, and every entry is in Activity", async () => {
    await wipe("Lee");
    jar = jars.Lee;
    for (let i = 0; i < 3; i++) { expect((await act.addFoodAction({ id: crypto.uuid(), kind: "kcal", kcal: 400 + i })).ok).toBe(true); await settle(); }
    show("Three foods logged in one sitting");
    expect(toRhys()).toMatchObject([{ title: "Lee logged food.", body: "It's in their food history." }]);
    expect((await feed("Lee")).filter((x) => x.kind === "activity_food")).toHaveLength(3);
    await su.query("update notification set sent_at = sent_at - interval '31 minutes' where kind = 'activity_food'");
    await act.addFoodAction({ id: crypto.uuid(), kind: "kcal", kcal: 410 }); await settle();
    expect(toRhys()).toHaveLength(2);
    await act.completeFoodDayAction(true); await settle();
    expect(toRhys()[2]).toMatchObject({ title: "Lee completed their food diary for today." });
  });

  it("each kind has its own switch, quiet hours don't buzz, and Activity always has the line", async () => {
    await wipe("Lee");
    await setAuto("coach_habits", false);
    await habits("Lee", today, ALL);
    expect(toRhys()).toEqual([]);
    expect((await feed("Lee"))[0]!.title).toBe("Lee completed all their habits for today.");
    await setAuto("coach_habits", true);
    await wipe("Lee");
    vi.setSystemTime(new Date(`${today}T22:30:00Z`)); // after 21:30 in London, summer or winter
    try { await rem.noteActivity(who.Lee, { kind: "food" }, crypto.uuid(), new Date(`${today}T22:15:00Z`)); } finally { vi.setSystemTime(noon()); }
    show("Food logged in quiet hours");
    expect(toRhys()).toEqual([]);
    expect(await feed("Lee")).toMatchObject([{ title: "Lee logged food." }]);
    // no phone set up at all
    const { rows } = await su.query("delete from push_subscription where user_id = $1 returning *", [rhys.userId]);
    await habits("Lee", today, { h_protein: true });
    expect(toRhys()).toEqual([]);
    expect((await feed("Lee"))[0]!.title).toBe("Lee logged their daily habits.");
    await su.query("insert into push_subscription (id, user_id, endpoint, p256dh, auth) values ($1,$2,$3,$4,$5)", [rows[0].id, rows[0].user_id, rows[0].endpoint, rows[0].p256dh, rows[0].auth]);
  });

  it("private previews take the name off the lock screen and leave it in Activity", async () => {
    await wipe("Alex");
    await setAuto("coach_private", true);
    await habits("Alex", today, ALL);
    show("Private previews on, habits completed");
    expect(toRhys()).toMatchObject([{ title: "RDH Coaching", body: "Something new from a client. Open the app to see it." }]);
    expect(JSON.stringify([toRhys()[0]!.title, toRhys()[0]!.body, toRhys()[0]!.tag])).not.toMatch(/Alex|habit/i);
    expect((await feed("Alex"))[0]!.title).toBe("Alex completed all their habits for today.");
    await setAuto("coach_private", false);
  });

  it("someone paused is in Activity, never buzzes, and gets no automatic message", async () => {
    await wipe("Alex");
    await past("Alex", plus(today, -20), 40);
    await su.query("update client set status = 'paused' where id = $1", [who.Alex.clientId]);
    await sync("Alex", finished("Alex", { kg: 60 }));
    show("Paused client finishes a workout");
    expect(pushed).toEqual([]);
    expect((await feed("Alex")).map((x) => x.title)).toContain("Alex completed a workout.");
    expect(await inbox("Alex")).toEqual([]);
    await su.query("update client set status = 'active' where id = $1", [who.Alex.clientId]);
  });

  /* ------------------------------ automatic messages ------------------------------ */

  it("only PBs are on to start with, and lines are checked before they're saved", async () => {
    const rules = await auto.autoMessageRules(rhys);
    expect(rules.map((r) => [r.trigger, r.enabled])).toEqual([["pb", true], ["first_workout", false], ["week_goal", false], ["habit_milestone", false]]);
    const save = (trigger: string, line: string) => auto.saveAutoMessages(rhys, rules.map((r) => (r.trigger === trigger ? { ...r, enabled: true, lines: [line] } : r)));
    expect(await save("pb", "I saw that {lift} PB. {set}.")).toMatchObject({ ok: false, error: expect.stringMatching(/seen or checked/) });
    expect(await save("pb", "Well done {first}.")).toMatchObject({ ok: false });
    expect(await save("week_goal", "One more session, {first}?")).toMatchObject({ ok: false });
    expect(await save("week_goal", "{lift} was good")).toMatchObject({ ok: false });
    expect((await auto.autoMessageRules(rhys)).find((r) => r.trigger === "week_goal")!.enabled).toBe(false);
    // a client can't read or write any of it, and neither can another coach
    await db.asUser(who.Sam, async (c) => { expect((await c.query("select 1 from auto_message_rule")).rowCount).toBe(0); expect((await c.query("select 1 from auto_message_sent")).rowCount).toBe(0); });
    await expect(db.asUser(who.Sam, (c) => c.query("insert into auto_message_rule (coach_id, trigger, lines) values ($1, 'pb', '{x}')", [rhys.userId]))).rejects.toThrow();
    expect((await auto.autoMessageRules(other)).find((r) => r.trigger === "pb")!.enabled).toBe(true);
    expect(await auto.autoSentTo(other, who.Sam.clientId)).toEqual([]);
    expect((await auto.autoSentTo(rhys, who.Sam.clientId)).length).toBeGreaterThan(0);
  });

  it("the week's sessions: once, only up to what's planned, and never for a week reached before it was switched on", async () => {
    await wipe("Jamie");
    const sunday = noon(plus(monday, 6));
    const days = [0, 2, 4].map((n) => plus(monday, n));
    // three done before it's on
    let last = "";
    for (const d of days) last = await past("Jamie", d, 40);
    await su.query("insert into auto_message_rule (coach_id, trigger, enabled, lines, active_from) values ($1, 'week_goal', true, $2, $3)", [rhys.userId, ["That's all {sessions} sessions in this week, {first}. Which one felt best?"], `${plus(monday, 5)}T00:00:00Z`]);
    await auto.afterSession(who.Jamie, last, sunday);
    expect(await inbox("Jamie")).toEqual([]);
    // the same three with it on since last week
    await su.query("update auto_message_rule set active_from = $2 where coach_id = $1", [rhys.userId, `${plus(monday, -3)}T00:00:00Z`]);
    await auto.afterSession(who.Jamie, last, sunday);
    show("Week's sessions done, no PB");
    expect(await inbox("Jamie")).toMatchObject([{ kind: "auto_week_goal", title: "From Rhys (automatic)", body: "That's all three sessions in this week, Jamie. Which one felt best?" }]);
    if (LOG) appendFileSync(LOG, `  in Jamie's app: ${(await inbox("Jamie"))[0]!.body}\n`);
    // a fourth is extra: nothing for it
    const extra = await past("Jamie", plus(monday, 5), 40);
    await auto.afterSession(who.Jamie, extra, sunday);
    await auto.afterSession(who.Jamie, last, sunday);
    expect(await inbox("Jamie")).toHaveLength(1);
  });

  it("a PB that finishes the week is one message, with the PB first", async () => {
    await wipe("Jamie");
    await past("Jamie", plus(monday, -9), 40);
    await past("Jamie", days3()[0]!, 40); await past("Jamie", days3()[1]!, 40);
    const id = await past("Jamie", days3()[2]!, 45);
    await auto.afterSession(who.Jamie, id, noon(plus(monday, 6)));
    show("PB and the week's sessions together");
    const m = await inbox("Jamie");
    expect(m).toHaveLength(1);
    expect(m[0]!.body).toMatch(/^.+ PB, Jamie\. 45 kg for 8 reps\. That's up from 40 kg\. That's all three sessions in for the week too\.$/);
    if (LOG) appendFileSync(LOG, `  in Jamie's app: ${m[0]!.body}\n`);
    // both are used up, so the week isn't sent again on its own
    await auto.afterSession(who.Jamie, await past("Jamie", days3()[2]!, 35), noon(plus(monday, 6)));
    expect(await inbox("Jamie")).toHaveLength(1);
  });
  const days3 = () => [0, 2, 4].map((n) => plus(monday, n));

  it("a first workout, a habit milestone, and a client who's switched them off", async () => {
    await setRule("first_workout", { enabled: true });
    await wipe("Lee");
    // finished before it was switched on: nothing
    await sync("Lee", finished("Lee", { kg: 20, day: plus(today, -1) }));
    expect(await inbox("Lee", "auto%")).toEqual([]);
    await wipe("Lee"); pushed.length = 0;
    await su.query("update auto_message_rule set active_from = $1 where trigger = 'first_workout'", [`${today}T00:00:00Z`]);
    await sync("Lee", finished("Lee", { kg: 20 }));
    show("First workout, with that message on");
    expect((await inbox("Lee", "auto%"))[0]!.body).toBe("That's your first workout logged, Lee. How did Lower A feel?");
    if (LOG) appendFileSync(LOG, `  in Lee's app: ${(await inbox("Lee", "auto%"))[0]!.body}\n`);

    await setRule("habit_milestone", { enabled: true, days: 3 });
    // days before it was switched on don't count towards it
    await habits("Lee", today, ALL);
    expect(await inbox("Lee", "auto_habit%")).toEqual([]);
    await su.query("update auto_message_rule set active_from = $1 where trigger = 'habit_milestone'", [`${plus(monday, -1)}T00:00:00Z`]);
    const plan = (await su.query("select habit_key, plan_version_id, value, done from habit_log where client_id = $1 and day = $2", [who.Lee.clientId, today])).rows;
    await su.query("alter table habit_log disable trigger all");
    for (let i = 0; i < 7; i++) for (const h of plan) await su.query("insert into habit_log (client_id, day, habit_key, plan_version_id, done, value) values ($1,$2,$3,$4,$5,$6) on conflict do nothing", [who.Lee.clientId, plus(monday, i), h.habit_key, h.plan_version_id, h.done, h.value]);
    await su.query("alter table habit_log enable trigger all");
    await auto.afterHabits(who.Lee, plus(monday, 3), noon(plus(monday, 4)));
    await auto.afterHabits(who.Lee, plus(monday, 4), noon(plus(monday, 5)));
    expect(await inbox("Lee", "auto_habit%")).toMatchObject([{ body: "Three days this week with every habit ticked, Lee. What's made it easier?" }]);
    if (LOG) appendFileSync(LOG, `Habit milestone\n  in Lee's app: ${(await inbox("Lee", "auto_habit%"))[0]!.body}\n`);

    await wipe("Sam");
    await past("Sam", plus(today, -20), 30);
    expect(await rem.saveMyPrefs(who.Sam, { off: ["auto_rhys"], quiet: { from: "21:30", to: "07:30" }, trainingDays: [] })).toEqual({ ok: true });
    pushed.length = 0;
    await sync("Sam", finished("Sam", { kg: 40 }));
    expect(to("Sam")).toEqual([]);
    expect(await inbox("Sam")).toEqual([]);
    expect(toRhys().map((p) => p.title)).toContain("Sam hit a new PB.");
    await rem.saveMyPrefs(who.Sam, { off: [], quiet: { from: "21:30", to: "07:30" }, trainingDays: [] });
  });

  it("a workout note about pain holds the message and tells Rhys in the app only", async () => {
    await wipe("Sam");
    await past("Sam", plus(today, -20), 30);
    await sync("Sam", finished("Sam", { kg: 45, notes: "Sharp pain in my knee on the last set" }));
    show("PB with a pain note");
    expect(to("Sam")).toEqual([]);
    expect(JSON.stringify(toRhys())).not.toMatch(/pain|knee|setback/i);
    const flag = (await feed("Sam")).find((x) => x.kind === "activity_flag_session")!;
    expect(flag).toMatchObject({ title: "Sam may have mentioned pain or a setback." });
    // "no pain" isn't a complaint
    await wipe("Sam"); await past("Sam", plus(today, -20), 30); pushed.length = 0;
    await sync("Sam", finished("Sam", { kg: 45, notes: "Felt good, no pain" }));
    expect(to("Sam")).toHaveLength(1);
  });

  it("quiet hours keep the client's message in the app", async () => {
    await wipe("Sam"); await past("Sam", plus(today, -20), 30);
    const id = await past("Sam", today, 50);
    await auto.afterSession(who.Sam, id, new Date(`${today}T22:15:00Z`));
    expect(pushed).toEqual([]);
    expect(await inbox("Sam", "pr_congrats")).toMatchObject([{ channel: "inbox" }]);
  });

  /* ------------------------------ whose is whose, and tapping it ------------------------------ */

  it("nobody can raise, read or open someone else's", async () => {
    // signed in as Sam, claiming to be Alex
    expect(await rem.noteActivity({ ...who.Sam, clientId: who.Alex.clientId }, { kind: "food" }, crypto.uuid())).toBe(false);
    const id = await past("Alex", today, 90);
    await auto.afterSession(who.Sam, id);
    expect(pushed).toEqual([]);
    expect(await feedLib.activityFeed(other)).toEqual([]);
    // the page a notification opens checks again who's asking
    expect(await coachLib.getClient(other, who.Sam.clientId)).toBeNull();
    expect(await coachLib.getClient(rhys, who.Sam.clientId)).not.toBeNull();
    await db.asUser(who.Sam, async (c) => expect((await c.query("select 1 from notification where client_id is null")).rowCount).toBe(0));
  });

  it("the phone shows both, and tapping one opens that client", async () => {
    await wipe("Sam"); await wipe("Alex");
    await habits("Sam", today, ALL); await habits("Alex", today, ALL);
    const on: Record<string, (e: unknown) => void> = {};
    const shown = new Map<string, { title: string; o: { body: string; data: { url: string }; renotify: boolean } }>();
    const opened: string[] = [];
    const self = {
      location: { origin: "https://app.example.test" }, addEventListener: (k: string, f: (e: unknown) => void) => { on[k] = f; }, skipWaiting() {},
      registration: { showNotification: async (title: string, o: never) => void shown.set((o as { tag: string }).tag, { title, o }) },
      clients: { claim() {}, matchAll: async () => [], openWindow: async (u: string) => void opened.push(u) },
    };
    vm.runInNewContext(readFileSync("public/sw.js", "utf8"), { self, URL });
    for (const p of toRhys()) on.push!({ data: { json: () => p }, waitUntil: () => {} });
    expect([...shown.values()].map((s) => s.title)).toEqual(["Sam completed all their habits for today.", "Alex completed all their habits for today."]);
    const waits: Promise<unknown>[] = [];
    on.notificationclick!({ notification: { close() {}, data: [...shown.values()][1]!.o.data }, waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);
    expect(opened).toEqual([`https://app.example.test/rhys/clients/${who.Alex.clientId}/trends#habits`]);
  });
});
