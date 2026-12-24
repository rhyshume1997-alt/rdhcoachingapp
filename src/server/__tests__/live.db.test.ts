/**
 * The live server layer against a real Postgres: sign-in, invites, codes, programmes, sync,
 * check-ins, photos, and above all that one client can never reach another's data.
 *
 * Needs TEST_DATABASE_URL pointing at a Postgres server where the user can create databases,
 * e.g. TEST_DATABASE_URL=postgresql://postgres@localhost:5433/postgres npm test
 * Skipped without it.
 */
import { existsSync, mkdtempSync, readdirSync } from "node:fs";
import { copyFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import pg from "pg";

const ADMIN = process.env.TEST_DATABASE_URL;
// TEST_DB_NAME lets two checkouts run this at once against the same server
const DB = process.env.TEST_DB_NAME ?? "rdh_live_test";

/* a fake browser: one cookie jar per "phone" */
type Jar = Map<string, string>;
let jar: Jar = new Map();
let ip = "203.0.113.1";
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (k: string) => (jar.has(k) ? { name: k, value: jar.get(k)! } : undefined),
    set: (k: string, v: string) => void jar.set(k, v),
    delete: (k: string) => void jar.delete(k),
  }),
  headers: async () => new Headers({ "cf-connecting-ip": ip, "user-agent": "vitest" }),
}));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`redirect ${to}`); }, unstable_rethrow: () => {} }));
/* push services: record what would have gone, and let a test say a phone has gone */
const pushed: { endpoint: string; payload: { title: string; body: string; url: string } }[] = [];
const goneEndpoints = new Set<string>();
vi.mock("web-push", () => ({
  default: {
    sendNotification: async (sub: { endpoint: string }, payload: string) => {
      if (goneEndpoints.has(sub.endpoint)) throw Object.assign(new Error("gone"), { statusCode: 410 });
      pushed.push({ endpoint: sub.endpoint, payload: JSON.parse(payload) });
      return { statusCode: 201 };
    },
  },
}));

const phone = (j: Jar = new Map()) => { jar = j; return j; };

describe.skipIf(!ADMIN)("live server against Postgres", () => {
  let auth: typeof import("../auth");
  let coach: typeof import("../live/coach");
  let client: typeof import("../live/client");
  let media: typeof import("../live/media");
  let crypto: typeof import("../crypto");
  let seed: typeof import("../seed");
  let db: typeof import("../db");

  beforeAll(async () => {
    const admin = new pg.Client({ connectionString: ADMIN });
    await admin.connect();
    await admin.query(`drop database if exists ${DB} with (force)`);
    await admin.query(`create database ${DB}`);
    await admin.end();
    const url = new URL(ADMIN!);
    url.pathname = `/${DB}`;
    process.env.DATABASE_URL = url.toString();
    process.env.SETUP_TOKEN = "test-setup-token-0123456789";
    process.env.RDH_MODE = "live";
    process.env.APP_URL = "http://localhost:3000";
    process.env.MEDIA_DIR = mkdtempSync(path.join(tmpdir(), "rdh-media-"));
    // @ts-expect-error plain .mjs script
    const { migrate } = await import("../../../scripts/migrate.mjs");
    await migrate(process.env.DATABASE_URL);
    auth = await import("../auth");
    coach = await import("../live/coach");
    client = await import("../live/client");
    media = await import("../live/media");
    crypto = await import("../crypto");
    seed = await import("../seed");
    db = await import("../db");
  }, 60_000);

  afterAll(async () => {
    await db?.pool().end();
  });

  /* shared state built up through the tests, in order */
  const rhysJar: Jar = new Map();
  let rhys: { userId: string; role: "coach" };
  let secret: Buffer;
  const ids: { a?: string; b?: string; templateA?: string; templateB?: string } = {};
  const jars: { a: Jar; b: Jar } = { a: new Map(), b: new Map() };
  const who = async (j: Jar) => { phone(j); const s = await auth.getSession(); if (!s) throw new Error("not signed in"); return { userId: s.userId, role: s.role, clientId: s.clientId! }; };

  it("refuses setup without the token, then sets Rhys up with an authenticator code", async () => {
    phone(rhysJar);
    expect(await auth.needsSetup()).toBe(true);
    const bad = await auth.setupStart({ token: "wrong-token-wrong-token", name: "Rhys", email: "rhys@example.test", password: "a-long-test-password" });
    expect(bad.ok).toBe(false);
    const short = await auth.setupStart({ token: process.env.SETUP_TOKEN!, name: "Rhys", email: "rhys@example.test", password: "short" });
    expect(short.ok).toBe(false);
    const r = await auth.setupStart({ token: process.env.SETUP_TOKEN!, name: "Rhys", email: "rhys@example.test", password: "a-long-test-password" });
    if (!r.ok) throw new Error(r.error);
    secret = r.secret;
    expect((await auth.setupFinish(process.env.SETUP_TOKEN!, "000000", seed.seedCoach)).ok).toBe(false);
    const code = crypto.totpAt(secret, crypto.stepOf(Date.now()));
    const done = await auth.setupFinish(process.env.SETUP_TOKEN!, code, seed.seedCoach);
    expect(done).toEqual({ ok: true });
    expect(await auth.needsSetup()).toBe(false);
    const s = await auth.getSession();
    expect(s?.role).toBe("coach");
    rhys = { userId: s!.userId, role: "coach" };
    // a second setup is refused
    expect((await auth.setupStart({ token: process.env.SETUP_TOKEN!, name: "X", email: "x@example.test", password: "a-long-test-password" })).ok).toBe(false);
    const lib = await coach.listExercises(rhys);
    expect(lib.length).toBeGreaterThan(20);
  });

  it("signs Rhys in only with password and a fresh code, and won't take the same code twice", async () => {
    phone(new Map());
    // the step used at setup can't be replayed
    const used = crypto.totpAt(secret, crypto.stepOf(Date.now()));
    expect((await auth.coachSignIn("rhys@example.test", "a-long-test-password", used)).ok).toBe(false);
    expect((await auth.coachSignIn("rhys@example.test", "wrong-password-here", crypto.totpAt(secret, crypto.stepOf(Date.now()) + 1))).ok).toBe(false);
    const next = crypto.totpAt(secret, crypto.stepOf(Date.now()) + 1);
    expect((await auth.coachSignIn("rhys@example.test", "a-long-test-password", next)).ok).toBe(true);
    expect((await auth.coachSignIn("rhys@example.test", "a-long-test-password", next)).ok).toBe(false);
  });

  it("rate-limits Rhys's sign-in", async () => {
    ip = "198.51.100.7";
    phone(new Map());
    for (let i = 0; i < 8; i++) await auth.coachSignIn("nobody@example.test", "x".repeat(12), "123456");
    const r = await auth.coachSignIn("nobody@example.test", "x".repeat(12), "123456");
    expect(r.ok === false && r.error).toMatch(/Too many/);
    ip = "203.0.113.1";
  }, 30_000);

  it("adds two clients and lets each join once from their invite link", async () => {
    const { setup } = await coach.loadSetup(rhys);
    expect(await coach.tierOptions(rhys)).toEqual(setup.tiers.map(({ id, name }) => ({ id, name })));
    const tier = setup.tiers[0]!.id;
    const a = await coach.createClient(rhys, { name: "Alex", email: "alex@example.test", tierId: tier });
    const b = await coach.createClient(rhys, { name: "Bo", email: "bo@example.test", tierId: tier });
    if (!a.ok || !b.ok) throw new Error("create failed");
    ids.a = a.id; ids.b = b.id;
    expect((await coach.createClient(rhys, { name: "Dup", email: "ALEX@example.test", tierId: tier })).ok).toBe(false);

    const invA = await auth.makeInvite(rhys, a.id);
    const invB = await auth.makeInvite(rhys, b.id);
    if (!invA.ok || !invB.ok) throw new Error("invite failed");
    // a newer link replaces the older one
    const invA2 = await auth.makeInvite(rhys, a.id);
    if (!invA2.ok) throw new Error("invite failed");
    expect(await auth.peekInvite(invA.token)).toBeNull();
    expect(await auth.peekInvite(invA2.token)).toEqual({ name: "Alex" });
    expect(await auth.peekInvite("not-a-token")).toBeNull();

    phone(jars.a);
    expect((await auth.acceptInvite(invA2.token)).ok).toBe(true);
    phone(new Map());
    expect((await auth.acceptInvite(invA2.token)).ok).toBe(false);
    phone(jars.b);
    expect((await auth.acceptInvite(invB.token)).ok).toBe(true);
    const wa = await who(jars.a);
    expect(wa.role).toBe("client");
    expect(wa.clientId).toBe(a.id);
    // the token is stored only as a hash
    const raw = await db.asLogin((c) => db.one<{ n: number }>(c, "select count(*)::int n from client_invite where token_hash = $1", [Buffer.from(invB.token, "base64url")]));
    expect(raw?.n).toBe(0);
  });

  it("gives out sign-in codes that work once", async () => {
    const r = await auth.makeCodeForClient(rhys, ids.a!);
    if (!r.ok) throw new Error(r.error);
    expect(r.code).toMatch(/^[0-9A-Z]{4}-[0-9A-Z]{4}$/);
    const newPhone = phone(new Map());
    expect((await auth.redeemCode(r.code.toLowerCase().replace("-", " "))).ok).toBe(true);
    expect(newPhone.size).toBe(1);
    phone(new Map());
    expect((await auth.redeemCode(r.code)).ok).toBe(false);
    // a client can make a short-lived code for their installed app
    phone(jars.a);
    const d = await auth.makeDeviceCode();
    if (!d.ok) throw new Error(d.error);
    phone(new Map());
    expect((await auth.redeemCode(d.code)).ok).toBe(true);
  });

  it("emails invites and one-time sign-in links, without saying who's on the list", async () => {
    const sent: { headers: Record<string, string>; body: { to: string[]; subject: string; text: string; html: string } }[] = [];
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      sent.push({ headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) });
      return new Response(JSON.stringify({ id: `em_${sent.length}` }), { status: 200 });
    });
    try {
      // not configured: nothing goes, and the link is sent by hand instead
      delete process.env.RESEND_API_KEY;
      expect((await auth.requestEmailLink("alex@example.test")).ok).toBe(false);
      process.env.RESEND_API_KEY = "re_test_dummy";
      process.env.EMAIL_FROM = "RDH <app@example.test>";

      // the invite goes by email, and the link is still handed back for WhatsApp
      const c = await coach.createClient(rhys, { name: "Casey Smith", email: "casey@example.test", tierId: null });
      if (!c.ok) throw new Error(c.error);
      const inv = await auth.emailInvite(rhys, c.id);
      if (!inv.ok) throw new Error(inv.error);
      expect(inv.emailed).toBe(true);
      expect(sent).toHaveLength(1);
      expect(sent[0]!.body.to).toEqual(["casey@example.test"]);
      expect(sent[0]!.body.text).toContain(`/invite/${inv.token}`);
      expect(sent[0]!.body.text).toContain("Hi Casey,");
      expect(sent[0]!.headers["Idempotency-Key"]).toMatch(/^invite:[0-9a-f]{40}$/);
      expect(sent[0]!.headers.Authorization).toBe("Bearer re_test_dummy");
      const e = await db.asUser(rhys, (t) => db.one<{ emailed_at: string | null }>(t, "select emailed_at from client_invite where client_id = $1 and used_at is null and revoked_at is null", [c.id]));
      expect(e?.emailed_at).toBeTruthy();

      // an address that isn't a client gets the same answer and no email
      ip = "203.0.113.50";
      expect((await auth.requestEmailLink("nobody@example.test")).ok).toBe(true);
      // Casey hasn't joined yet, so no link either
      expect((await auth.requestEmailLink("casey@example.test")).ok).toBe(true);
      expect(sent).toHaveLength(1);

      // a joined client gets a link that works once
      expect((await auth.requestEmailLink("  ALEX@example.test ")).ok).toBe(true);
      expect(sent).toHaveLength(2);
      const token = /\/signin\/link\/([A-Za-z0-9_-]{43})/.exec(sent[1]!.body.text)?.[1];
      if (!token) throw new Error("no link in the email");
      expect(sent[1]!.body.text.replaceAll(token, "")).not.toMatch(/\bkg\b|weight|check-in|photo/i);
      expect(await auth.peekEmailLink(token)).toBe(true);
      expect(await auth.peekEmailLink(token)).toBe(true); // looking doesn't use it up
      expect((await auth.redeemCode(token)).ok).toBe(false); // not a code
      const p = phone(new Map());
      expect((await auth.redeemEmailLink(token)).ok).toBe(true);
      expect(p.size).toBe(1);
      expect((await who(p)).clientId).toBe(ids.a);
      phone(new Map());
      expect((await auth.redeemEmailLink(token)).ok).toBe(false);
      expect(await auth.peekEmailLink(token)).toBe(false);
      // stored only as a hash, and it can't outlive 15 minutes
      const n = await db.asLogin((t) => db.one<{ n: number }>(t, "select count(*)::int n from sign_in_code where code_hash = $1", [Buffer.from(token, "base64url")]));
      expect(n?.n).toBe(0);
      await expect(db.asLogin((t) => t.query("insert into sign_in_code (code_hash, user_id, made_by, expires_at) select $1, user_id, 'email', now() + interval '1 hour' from client where id = $2", [Buffer.alloc(32, 7), ids.a]))).rejects.toThrow();

      // a newer link replaces the older one; then the address is rate limited
      await auth.requestEmailLink("alex@example.test");
      await auth.requestEmailLink("alex@example.test");
      const t1 = /\/signin\/link\/([A-Za-z0-9_-]{43})/.exec(sent[2]!.body.text)![1]!;
      expect(await auth.peekEmailLink(t1)).toBe(false);
      const slow = await auth.requestEmailLink("alex@example.test");
      expect(slow.ok).toBe(false);
      expect(sent).toHaveLength(4);
    } finally {
      vi.unstubAllGlobals();
      delete process.env.RESEND_API_KEY;
      delete process.env.EMAIL_FROM;
      ip = "203.0.113.1";
    }
  });

  it("publishes a programme that only its client can see", async () => {
    const lib = await coach.listExercises(rhys);
    const [e1, e2] = lib.filter((e) => e.loading === "bilateral_total");
    const { workingSet } = await import("@/domain/coaching/programme");
    const body = (title: string) => ({
      name: "Block 1", timeFit: { allowed: ["superset", "fewer_sets"] as const, minMinutes: 30 },
      workouts: [{ title, exercises: [
        { exerciseId: e1!.id, sets: [{ type: "warmup" as const, repsMin: 8, repsMax: 8 }, { type: "top" as const, repsMin: 5, repsMax: 6, rir: 1 }, { type: "backoff" as const, repsMin: 8, repsMax: 10, loadDropFromTop: -0.1 }] },
        { exerciseId: e2!.id, sets: [workingSet(), workingSet()] },
      ] }],
    });
    // drafts don't reach the client
    const draft = await coach.saveProgramme(rhys, ids.a!, { ...body("Upper"), timeFit: { allowed: ["superset"], minMinutes: 30 } }, false);
    expect(draft.ok).toBe(true);
    const wa = await who(jars.a);
    expect((await client.getToday(wa)).workouts).toHaveLength(0);
    const pa = await coach.saveProgramme(rhys, ids.a!, { ...body("Upper"), timeFit: { allowed: ["superset"], minMinutes: 30 } }, true, "first block");
    const pb = await coach.saveProgramme(rhys, ids.b!, { ...body("Lower"), timeFit: { allowed: ["fewer_sets"], minMinutes: 30 } }, true);
    expect(pa).toEqual({ ok: true, version: 1 });
    expect(pb.ok).toBe(true);
    const back = await coach.loadProgramme(rhys, ids.a!);
    expect(await coach.programmeSummary(rhys, ids.a!)).toEqual({
      name: back.published!.body.name, version: 1, publishedAt: back.published!.publishedAt,
      titles: ["Upper"], draft: false,
    });
    expect(back.published?.body.workouts[0]!.exercises[0]!.sets[2]!.loadDropFromTop).toBe(-0.1);
    expect(back.draft).toBeNull();

    const ta = await client.getToday(wa);
    expect(ta.workouts.map((w) => w.title)).toEqual(["Upper"]);
    ids.templateA = ta.next!.id;
    const wb = await who(jars.b);
    ids.templateB = (await client.getToday(wb)).next!.id;
    // Bo can't open Alex's workout, and can't see Alex's programme
    expect(await client.getWorkoutData(wb, ids.templateA)).toBeNull();
    expect((await coach.loadProgramme(wb, ids.a!)).published).toBeNull();
    expect(await coach.programmeSummary(wb, ids.a!)).toBeNull();
    const wd = await client.getWorkoutData(wa, ids.templateA);
    expect(wd?.workout.exercises).toHaveLength(2);
    expect(wd?.workout.exercises[0]!.sets.map((s) => s.type)).toEqual(["warmup", "top", "backoff"]);
  });

  it("refuses a programme with an exercise that isn't in the library", async () => {
    const r = await coach.saveProgramme(rhys, ids.a!, { name: "X", timeFit: { allowed: [], minMinutes: 30 }, workouts: [{ title: "A", exercises: [{ exerciseId: crypto.uuid(), sets: [{ type: "straight", repsMin: 8, repsMax: 10 }] }] }] }, true);
    expect(r.ok).toBe(false);
  });

  const op = (kind: string, sessionId: string, payload: unknown = {}) => ({ opId: crypto.uuid(), kind, sessionId, payload });

  it("syncs a workout from the phone, once, and keeps the newest copy", async () => {
    const wa = await who(jars.a);
    const wd = (await client.getWorkoutData(wa, ids.templateA!))!;
    const ex = wd.workout.exercises[0]!.ref.id;
    const alt = wd.workout.exercises[1]!.ref.id;
    const sid = crypto.uuid();
    const now = new Date().toISOString();
    const session = (rev: number, sets: number, status: "active" | "finished" = "active") => ({
      id: sid, workoutId: ids.templateA!, prescriptionVersion: 2, title: "Upper", status, startedAt: now, finishedAt: status === "finished" ? now : null, notes: "", rev,
      sets: Array.from({ length: sets }, (_, i) => ({ id: `${ex}#${i}`, exerciseId: ex, setIndex: i, type: i === 0 ? "warmup" as const : "straight" as const, loadKg: 60 + i * 10, reps: 8, rir: 2, completedAt: now })),
    });
    const o1 = op("session.start", sid);
    expect(await client.applyOp(wa, o1, session(1, 0))).toBe("applied");
    expect(await client.applyOp(wa, o1, session(1, 0))).toBe("duplicate");
    expect(await client.applyOp(wa, op("set.upsert", sid), session(3, 3))).toBe("applied");
    // an older snapshot arriving late changes nothing
    expect(await client.applyOp(wa, op("set.upsert", sid), session(2, 1))).toBe("applied");
    let rows = await coach.listSessions(rhys, ids.a!);
    expect(rows[0]!.sets).toHaveLength(3);
    // a session still in progress isn't "trained" on Rhys's client list yet
    const listed = (await coach.listClients(rhys)).find((x) => x.id === ids.a)!;
    expect(listed.lastSession).toBeNull();
    expect(listed.sessions14).toBe(0);
    // a swap: the set records the exercise actually done, and where it came from
    const swapped = session(4, 3, "finished");
    swapped.sets[2] = { ...swapped.sets[2]!, performedExerciseId: alt } as never;
    const finished:string[]=[];
    expect(await client.applyOp(wa, op("session.finish", sid), swapped,id=>finished.push(id))).toBe("applied");
    rows = await coach.listSessions(rhys, ids.a!);
    expect(rows[0]!.status).toBe("finished");
    // Rhys hears it's done, once: the name and the workout, nothing lifted
    const done = async () => (await db.asUser(rhys, (c) => db.all<{ title: string; body: string }>(c, "select title, body from notification where kind = 'coach_session_done' and dedupe_key like $1", [`%${sid}`])));
    expect((await done()).map((x) => x.body)).toEqual(["Upper."]);
    expect((await done())[0]!.title).toBe("Alex completed a workout.");
    expect(await client.applyOp(wa, op("session.finish", sid), { ...swapped, rev: 5 },id=>finished.push(id))).toBe("applied");
    expect(finished).toEqual([sid]);
    const {afterSession}=await import("../live/auto-messages");
    const su = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await su.connect();
    try {
    const old=crypto.uuid();
    await su.query("insert into workout_session(id,client_id,title_snapshot,status,started_at,finished_at) values($1,$2,'Test','finished',now()-interval '8 days',now()-interval '8 days')",[old,ids.a]);
    await su.query("insert into logged_set(id,client_id,session_id,exercise_id,type,position,load_kg,reps,completed_at) values(gen_random_uuid(),$1,$2,$3,'working',0,60,8,now()-interval '8 days')",[ids.a,old,ex]);
    await afterSession(wa,sid);
    await afterSession(wa,sid);
    const notes=await su.query("select body from notification where client_id=$1 and dedupe_key=$2",[ids.a,"pr_congrats:"+sid]);
    expect(notes.rows).toHaveLength(1);
    expect(notes.rows[0].body).toContain("70 kg");
    await su.query("delete from logged_set where session_id=$1",[old]);
    await su.query("delete from workout_session where id=$1",[old]);
    } finally { await su.end(); }
    expect(await done()).toHaveLength(1);
    const after = (await coach.listClients(rhys)).find((x) => x.id === ids.a)!;
    expect(after.lastSession).not.toBeNull();
    expect(after.sessions14).toBe(1);
    expect(after.plannedWeek).toBeGreaterThan(0);
    const set3 = await db.asUser(rhys, (c) => db.one<{ exercise_id: string; substituted_from: string; type: string }>(c, "select exercise_id, substituted_from, type::text type from logged_set where session_id = $1 and device_key = $2", [sid, `${ex}#2`]));
    expect(set3).toEqual({ exercise_id: alt, substituted_from: ex, type: "working" });
    // Bo can't write into Alex's session, or log sets against Alex
    const wb = await who(jars.b);
    await expect(client.applyOp(wb, op("set.upsert", sid), { ...session(9, 1), workoutId: ids.templateB! })).rejects.toThrow();
    await expect(client.applyOp(wb, op("set.upsert", sid), session(9, 1))).rejects.toThrow();
    expect((await coach.listSessions(rhys, ids.a!))[0]!.sets).toHaveLength(3);
    // and can't see it
    expect(await client.recentSessions(wb)).toHaveLength(0);
    expect(await client.recentSessions(wa)).toHaveLength(1);
    // next time, "last time" comes from what was logged
    const again = (await client.getWorkoutData(wa, ids.templateA!))!;
    expect(again.workout.exercises[0]!.last.length).toBeGreaterThan(0);
    expect(again.history.length).toBe(3);
  });

  it("refuses bad sync data", async () => {
    const wa = await who(jars.a);
    const sid = crypto.uuid();
    const base = { id: sid, workoutId: ids.templateA!, prescriptionVersion: 2, title: "Upper", status: "active" as const, startedAt: new Date().toISOString(), finishedAt: null, notes: "", rev: 1, sets: [] };
    await expect(client.applyOp(wa, { opId: "nope", kind: "session.start", sessionId: sid, payload: {} }, base)).rejects.toThrow(/op id/);
    await expect(client.applyOp(wa, op("session.start", sid), { ...base, startedAt: "2001-01-01T00:00:00Z" })).rejects.toThrow(/date/);
    await expect(client.applyOp(wa, op("set.upsert", sid), { ...base, sets: [{ id: "x", exerciseId: crypto.uuid(), setIndex: 0, type: "straight", loadKg: 10, reps: 5, completedAt: null }] })).rejects.toThrow(/exercise/);
    const ex = (await client.getWorkoutData(wa, ids.templateA!))!.workout.exercises[0]!.ref.id;
    await expect(client.applyOp(wa, op("set.upsert", sid), { ...base, sets: [{ id: "x", exerciseId: ex, setIndex: 0, type: "straight", loadKg: 99999, reps: 5, completedAt: null }] })).rejects.toThrow(/range/);
    await expect(client.applyOp(wa, op("bogus.kind", sid), base)).rejects.toThrow(/unknown op/);
  });

  it("takes habits and food only for the client themselves", async () => {
    const wa = await who(jars.a);
    const t = await client.getToday(wa);
    const h = t.plan.habits?.body.find((x) => (x.kind ?? "tick") === "tick");
    if (h) {
      expect((await client.setHabit(wa, h.id, true, null)).ok).toBe(true);
      expect((await client.getToday(wa)).habits.find((x) => x.def.id === h.id)?.done ?? true).toBe(true);
    }
    expect((await client.setHabit(wa, "not-a-habit", true, null)).ok).toBe(false);
    expect((await client.logFood(wa, { proteinG: 150, carbsG: 200, fatG: 60 })).ok).toBe(true);
    expect((await client.logFood(wa, { proteinG: -1, carbsG: 200, fatG: 60 })).ok).toBe(false);
    const wb = await who(jars.b);
    expect(await client.foodWeek(wb)).toHaveLength(0);
    expect(await client.foodWeek(wa)).toHaveLength(1);
  });

  it("saves a habit day, completes it, and only lets a client write today and the two days before", async () => {
    const { londonDate } = await import("../env");
    const { habitEditableDays } = await import("@/domain/coaching/habit-days");
    const wa = await who(jars.a), wb = await who(jars.b);
    const today = londonDate();
    const t = await client.getToday(wa);
    expect(t.habitDays.map((d) => d.day)).toEqual(habitEditableDays(today));
    const tick = t.plan.habits?.body.find((x) => (x.kind ?? "tick") === "tick");
    if (!tick) return;
    // find a day in the window the habit is due on (habits can be set for some weekdays only)
    const due = t.habitDays.find((d) => d.habits.some((h) => h.def.id === tick.id));
    if (!due) return;

    // Save keeps the tick and leaves the day open; the day before works the same way
    const saved = await client.saveHabitDay(wa, due.day, [{ habitKey: tick.id, done: true, value: null }], false);
    expect(saved.ok && saved.day.completed).toBe(false);
    expect(saved.ok && saved.day.habits.find((h) => h.def.id === tick.id)?.done).toBe(true);
    // Complete saves and marks the day; a number can't be forced to count (the server decides)
    const completed = await client.saveHabitDay(wa, due.day, [{ habitKey: tick.id, done: true, value: 123 }], true);
    expect(completed.ok && completed.day.completed).toBe(true);
    expect(completed.ok && completed.day.habits.find((h) => h.def.id === tick.id)?.value).toBeNull();
    // it can be changed again inside the window, and stays completed
    const undone = await client.saveHabitDay(wa, due.day, [{ habitKey: tick.id, done: false, value: null }], false);
    expect(undone.ok && undone.day.habits.find((h) => h.def.id === tick.id)?.done).toBe(false);
    expect(undone.ok && undone.day.completed).toBe(true);

    // outside the window: refused by the server, and by Postgres if the server were bypassed
    const threeBack = new Date(Date.parse(`${today}T12:00:00Z`) - 3 * 86_400_000).toISOString().slice(0, 10);
    for (const d of [threeBack, new Date(Date.parse(`${today}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10)]) {
      expect((await client.saveHabitDay(wa, d, [{ habitKey: tick.id, done: true, value: null }], false)).ok).toBe(false);
      expect((await client.saveHabitDay(wa, d, [], true)).ok).toBe(false);
    }
    const planVersion = (await db.asUser(wa, (c) => db.one<{ id: string }>(c, "select v.id from habit_plan_version v where v.status = 'published' and on_tier(v.tier_id) limit 1")))!.id;
    await expect(db.asUser(wa, (c) => c.query("insert into habit_log (client_id, day, habit_key, plan_version_id, done) values ($1, '2020-01-01', $2, $3, true)", [ids.a, tick.id, planVersion]))).rejects.toThrow();
    await expect(db.asUser(wa, (c) => c.query("insert into habit_day_done (client_id, day) values ($1, '2020-01-01')", [ids.a]))).rejects.toThrow();
    await expect(db.asUser(wa, (c) => c.query("insert into habit_log (client_id, day, habit_key, plan_version_id, done) values ($1, $2::date + 1, $3, $4, true)", [ids.a, today, tick.id, planVersion]))).rejects.toThrow();
    // a tick in the window can't be moved to an older day
    await expect(db.asUser(wa, (c) => c.query("update habit_log set day = '2020-01-01' where client_id = $1 and day = $2", [ids.a, due.day]))).rejects.toThrow();
    // nobody else's days: Bo can't write or complete Alex's, and reads none of it
    expect((await db.asUser(wb, (c) => db.all(c, "select 1 from habit_day_done"))).length).toBe(0);
    await expect(db.asUser(wb, (c) => c.query("insert into habit_day_done (client_id, day) values ($1, $2)", [ids.a, today]))).rejects.toThrow();
    // nothing is counted from the completion note: the ticks are what's read
    expect((await db.asUser(wa, (c) => db.all<{ done: boolean }>(c, "select done from habit_log where client_id = $1 and day = $2 and habit_key = $3", [ids.a, due.day, tick.id])))[0]?.done).toBe(false);
  });

  it("gives daily questions only to the tier's clients once published, and keeps answers to their owner, today or yesterday", async () => {
    const dq = await import("../live/daily");
    const { publishDaily, setDailyDraft } = await import("@/domain/coaching/daily-questions");
    const { londonDate } = await import("../env");
    const wa = await who(jars.a), wb = await who(jars.b);
    const aTier = (await db.asUser(rhys, (c) => db.one<{ tier_id: string }>(c, "select tier_id from client where id = $1", [ids.a])))!.tier_id;
    const count = (w: typeof wa | typeof rhys, sql: string, args: unknown[] = []) => db.asUser(w, (c) => db.one<{ n: number }>(c, `select count(*)::int n from ${sql}`, args)).then((r) => r!.n);
    const today = londonDate();
    const day = (n: number) => new Date(Date.parse(`${today}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
    const NOW = new Date().toISOString();
    expect(await dq.myDaily(wa)).toBeNull();

    // a draft reaches nobody
    const body = { questions: [
      { id: "dq_sleep", kind: "scale" as const, label: "How did you sleep?", required: true, low: "Awful", high: "Great" },
      { id: "dq_mood", kind: "choice" as const, label: "Mood", required: false, options: ["Happy", "Decent", "Low"] },
      { id: "dq_well", kind: "text" as const, label: "One thing you did well", required: false },
    ] };
    let { setup } = await coach.loadSetup(rhys);
    const drafted = setDailyDraft(setup, aTier, body);
    expect((await coach.saveSetup(rhys, drafted)).ok).toBe(true);
    expect(await dq.myDaily(wa)).toBeNull();
    expect(await count(wa, "daily_question_version")).toBe(0);
    expect((await coach.loadSetup(rhys)).setup.plans[aTier]!.daily!.draft!.questions).toHaveLength(3);

    // published: Alex gets it, tidied (nothing is "must answer")
    expect((await coach.saveSetup(rhys, publishDaily(drafted, aTier, NOW))).ok).toBe(true);
    const mine = (await dq.myDaily(wa))!;
    expect(mine.questions.map((q) => q.id)).toEqual(["dq_sleep", "dq_mood", "dq_well"]);
    expect(mine.questions.every((q) => q.required === false)).toBe(true);
    expect(mine.answers).toEqual({ today: {}, yesterday: {} });

    // another tier's list, and a new draft on Alex's own tier, stay out of Alex's reach
    ({ setup } = await coach.loadSetup(rhys));
    const otherTier = setup.tiers.find((t) => t.id !== aTier)!.id;
    let next = publishDaily(setDailyDraft(setup, otherTier, { questions: [{ id: "dq_other", kind: "text", label: "Other tier only", required: false }] }), otherTier, NOW);
    next = setDailyDraft(next, aTier, { questions: [...body.questions, { id: "dq_secret", kind: "text", label: "Not ready", required: false }] });
    expect((await coach.saveSetup(rhys, next)).ok).toBe(true);
    expect(await count(wa, "daily_question_version")).toBe(1);
    expect(await count(wa, "daily_question_version where status <> 'published' or body::text like '%Other tier only%'")).toBe(0);
    expect((await dq.myDaily(wa))!.questions.map((q) => q.id)).not.toContain("dq_secret");
    const draftId = (await db.asUser(rhys, (c) => db.one<{ id: string }>(c, "select id from daily_question_version where tier_id = $1 and status = 'draft'", [aTier])))!.id;
    const otherId = (await db.asUser(rhys, (c) => db.one<{ id: string }>(c, "select id from daily_question_version where tier_id = $1 and status = 'published'", [otherTier])))!.id;

    // saving keeps only answers to questions on the live list
    expect(await dq.saveDaily(wa, today, { dq_sleep: 7, dq_mood: "Happy", dq_well: "  Walked to work  ", dq_secret: "x", dq_other: "y", junk: 1 })).toEqual({ ok: true, saved: 3 });
    expect(await db.asUser(wa, (c) => db.one(c, "select answers from daily_answer where day = $1", [today]))).toEqual({ answers: { dq_sleep: 7, dq_mood: "Happy", dq_well: "Walked to work" } });
    expect((await dq.saveDaily(wa, day(-1), { dq_sleep: 4 })).ok).toBe(true);
    expect((await dq.myDaily(wa))!.answers).toEqual({ today: { dq_sleep: 7, dq_mood: "Happy", dq_well: "Walked to work" }, yesterday: { dq_sleep: 4 } });
    // a scale out of range, or a pick that isn't on the list, is dropped
    expect(await dq.saveDaily(wa, day(-1), { dq_sleep: 12, dq_mood: "Ecstatic" })).toEqual({ ok: true, saved: 0 });
    expect(await count(wa, "daily_answer where day = $1", [day(-1)])).toBe(0);
    expect((await dq.saveDaily(wa, day(-1), { dq_sleep: 4 })).ok).toBe(true);

    // only today or yesterday: the server refuses, and so does Postgres
    expect((await dq.saveDaily(wa, day(-2), { dq_sleep: 5 })).ok).toBe(false);
    expect((await dq.saveDaily(wa, day(1), { dq_sleep: 5 })).ok).toBe(false);
    const liveId = mine.versionId;
    await expect(db.asUser(wa, (c) => c.query("insert into daily_answer (client_id, day, version_id, answers) values ($1, $2, $3, '{}')", [wa.clientId, day(-2), liveId]))).rejects.toThrow(/row-level security/);
    await expect(db.asUser(wa, (c) => c.query("insert into daily_answer (client_id, day, version_id, answers) values ($1, $2, $3, '{}')", [wa.clientId, day(1), liveId]))).rejects.toThrow(/row-level security/);
    await expect(db.asUser(wa, (c) => c.query("update daily_answer set day = $2 where day = $1", [today, day(-5)]))).rejects.toThrow();
    // an old day (put there by hand) can't be changed or removed by the client
    const owner = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await owner.connect();
    await owner.query("insert into daily_answer (client_id, day, version_id, answers) values ($1, $2, $3, '{\"dq_sleep\":6}')", [ids.a, day(-3), liveId]);
    await owner.end();
    expect((await db.asUser(wa, (c) => c.query("update daily_answer set answers = '{}' where day = $1", [day(-3)]))).rowCount).toBe(0);
    expect((await db.asUser(wa, (c) => c.query("delete from daily_answer where day = $1", [day(-3)]))).rowCount).toBe(0);
    expect(await count(wa, "daily_answer")).toBe(3);
    // never against a draft or another tier's list; junk written straight in SQL is stripped by Postgres
    await expect(db.asUser(wa, (c) => c.query("update daily_answer set version_id = $2 where day = $1", [today, draftId]))).rejects.toThrow(/row-level security/);
    await expect(db.asUser(wa, (c) => c.query("update daily_answer set version_id = $2 where day = $1", [today, otherId]))).rejects.toThrow(/row-level security/);
    await db.asUser(wa, (c) => c.query(`update daily_answer set answers = '{"dq_sleep":8,"junk":"x","dq_mood":{"nested":1}}' where day = $1`, [day(-1)]));
    expect(await db.asUser(wa, (c) => db.one(c, "select answers from daily_answer where day = $1", [day(-1)]))).toEqual({ answers: { dq_sleep: 8 } });

    // Bo can't read, write or change Alex's; Bo's own are Bo's
    expect(await count(wb, "daily_answer where client_id = $1", [ids.a])).toBe(0);
    await expect(db.asUser(wb, (c) => c.query("insert into daily_answer (client_id, day, version_id, answers) values ($1, $2, $3, '{}')", [ids.a, today, liveId]))).rejects.toThrow(/row-level security/);
    expect((await db.asUser(wb, (c) => c.query("update daily_answer set answers = '{}' where client_id = $1", [ids.a]))).rowCount).toBe(0);
    expect((await db.asUser(wb, (c) => c.query("delete from daily_answer where client_id = $1", [ids.a]))).rowCount).toBe(0);
    expect((await dq.saveDaily(wb, today, { dq_mood: "Low" })).ok).toBe(true);
    expect(await count(wb, "daily_answer")).toBe(1);

    // Rhys reads his clients' answers and never writes them
    const seen = await dq.clientDaily(rhys, ids.a!);
    const sleep = seen.series.find((s) => s.id === "dq_sleep")!;
    expect(sleep.days.at(-1)).toEqual({ d: today, v: 7 });
    expect(sleep.days.filter((d) => d.v != null).map((d) => d.v)).toEqual([6, 8, 7]);
    expect(seen.series.find((s) => s.id === "dq_well")!.days.at(-1)!.v).toBe("Walked to work");
    await expect(db.asUser(rhys, (c) => c.query("insert into daily_answer (client_id, day, version_id, answers) values ($1, $2, $3, '{}')", [ids.b, day(-1), liveId]))).rejects.toThrow(/row-level security/);
    expect((await db.asUser(rhys, (c) => c.query("update daily_answer set answers = '{}' where client_id = $1", [ids.a]))).rowCount).toBe(0);
    expect((await db.asUser(rhys, (c) => c.query("delete from daily_answer where client_id = $1", [ids.a]))).rowCount).toBe(0);

    // another coach sees none of it (signed in as a coach who isn't Alex's; no coach row, so the reminder tick's count stays Rhys alone)
    const them = { userId: crypto.uuid(), role: "coach" as const };
    expect(await count(them, "daily_answer")).toBe(0);
    expect(await count(them, "daily_question_version")).toBe(0);
    expect((await dq.clientDaily(them, ids.a!)).series).toEqual([]);
    await expect(db.asUser(them, (c) => c.query("insert into daily_question_version (id, tier_id, version, status, body) values ($1, $2, 99, 'draft', '{\"questions\":[]}')", [crypto.uuid(), aTier]))).rejects.toThrow(/row-level security/);

    // more than 8 questions is refused by Postgres too
    await expect(db.asUser(rhys, (c) => c.query("update daily_question_version set body = $2 where id = $1", [draftId, JSON.stringify({ questions: Array.from({ length: 9 }, (_, i) => ({ id: `q${i}`, kind: "text", label: "x" })) })]))).rejects.toThrow(/check constraint/);

    // nothing here counts toward points or consistency: Today's habits and the week are unchanged by it
    const t = await client.getToday(wa);
    expect(JSON.stringify(t)).not.toContain("dq_sleep");

    // publishing an empty list takes them off Today; answers already given stay for Rhys
    ({ setup } = await coach.loadSetup(rhys));
    expect((await coach.saveSetup(rhys, publishDaily(setDailyDraft(setup, aTier, { questions: [] }), aTier, NOW))).ok).toBe(true);
    expect(await dq.myDaily(wa)).toBeNull();
    expect((await dq.saveDaily(wa, today, { dq_sleep: 3 })).ok).toBe(false);
    expect((await dq.clientDaily(rhys, ids.a!)).series.length).toBeGreaterThan(0);
  });

  it("asks once when a habit with a number and a daily question are the same thing", async () => {
    const dq = await import("../live/daily");
    const { publishDaily, setDailyDraft } = await import("@/domain/coaching/daily-questions");
    const { londonDate } = await import("../env");
    const wa = await who(jars.a);
    const today = londonDate();
    const back = (n: number) => new Date(Date.parse(`${today}T12:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
    const aTier = (await db.asUser(rhys, (c) => db.one<{ tier_id: string }>(c, "select tier_id from client where id = $1", [ids.a])))!.tier_id;
    const steps = (await client.getToday(wa)).plan.habits?.body.find((h) => h.kind === "target" && h.unit);
    if (!steps) return;
    const questions = [
      { id: "dq_walked", kind: "number" as const, label: `${steps.label} yesterday`, required: false, unit: steps.unit },
      { id: "dq_calm", kind: "scale" as const, label: "How calm was it?", required: false, low: "Not", high: "Very" },
    ];
    const { setup } = await coach.loadSetup(rhys);
    expect((await coach.saveSetup(rhys, publishDaily(setDailyDraft(setup, aTier, { questions }), aTier, new Date().toISOString()))).ok).toBe(true);
    // one box: the daily list leaves the shared question out
    expect((await dq.myDaily(wa))!.questions.map((q) => q.id)).toEqual(["dq_calm"]);
    const answers = (day: string) => db.asUser(wa, (c) => db.one<{ answers: Record<string, unknown> }>(c, "select answers from daily_answer where client_id = $1 and day = $2", [ids.a, day])).then((r) => r?.answers ?? null);
    const due = (await client.getToday(wa)).habitDays.filter((d) => d.habits.some((h) => h.def.id === steps.id));
    const day = due.find((d) => d.day === today)?.day ?? due.at(-1)?.day;
    if (!day) return;
    // the habit's number saves the daily answer too, and the habit ticks itself at the target
    const target = steps.target ?? 1;
    const r = await client.saveHabitDay(wa, day, [{ habitKey: steps.id, done: false, value: target }], false);
    expect(r.ok && r.day.habits.find((h) => h.def.id === steps.id)).toMatchObject({ done: true, value: target });
    expect(await answers(day)).toEqual({ dq_walked: target });
    // answering the other question keeps the shared answer, even from a phone that holds an old copy
    expect(await dq.saveDaily(wa, day, { dq_calm: 6, dq_walked: 1 })).toMatchObject({ ok: true });
    expect(await answers(day)).toEqual({ dq_walked: target, dq_calm: 6 });
    // clearing the number clears the shared answer, not the other one
    await client.saveHabitDay(wa, day, [{ habitKey: steps.id, done: false, value: null }], false);
    expect(await answers(day)).toEqual({ dq_calm: 6 });
    // an answer already given shows in the habit's box (old data is used, not rewritten)
    await db.asUser(wa, (c) => c.query("update daily_answer set answers = answers || '{\"dq_walked\": 4321}' where client_id = $1 and day = $2", [ids.a, day]));
    expect((await client.getToday(wa)).habitDays.find((d) => d.day === day)!.habits.find((h) => h.def.id === steps.id)!.value).toBe(4321);
    // the day before has no daily answer; the habit's number still saves
    const old = back(2);
    if (due.some((d) => d.day === old)) {
      expect((await client.saveHabitDay(wa, old, [{ habitKey: steps.id, done: false, value: target }], true)).ok).toBe(true);
      expect(await answers(old)).toBeNull();
    }
  });

  it("stacks food entries for the client and Rhys only, and keeps the day total in step", async () => {
    const wa = await who(jars.a);
    const wb = await who(jars.b);
    const total = () => db.asUser(wa, (c) => db.one<{ p: number; c: number; f: number; kcal: number; source: string }>(c, "select protein_g p, carbs_g c, fat_g f, kcal, source from nutrition_log where day = (now() at time zone 'Europe/London')::date"));
    // the copied total from the last test becomes the first entry, so it isn't lost
    const a1 = await client.addFoodEntry(wa, { kind: "macros", proteinG: 40, carbsG: 60, fatG: 20 });
    expect(a1.ok).toBe(true);
    const a2 = await client.addFoodEntry(wa, { kind: "kcal", kcal: 300 });
    expect(a2.ok).toBe(true);
    expect((await client.addFoodEntry(wa, { kind: "macros", proteinG: 2.5 })).ok).toBe(false);
    expect((await client.addFoodEntry(wa, { kind: "kcal", kcal: 0 })).ok).toBe(false);
    const day = await client.foodDay(wa);
    expect(day.entries.map((e) => e.kind)).toEqual(["total", "macros", "kcal"]);
    expect(day.entries[1]!.kcal).toBe(40 * 4 + 60 * 4 + 20 * 9);
    expect(await total()).toMatchObject({ p: 190, c: 260, f: 80, kcal: (150 * 4 + 200 * 4 + 60 * 9) + 880, source: "entries" });

    // Rhys sees them; the other client doesn't, can't add to them and can't undo them
    expect((await client.foodSoFar(rhys, ids.a!))?.entries).toBe(3);
    expect((await client.foodDay(wb)).entries).toHaveLength(0);
    expect(await db.asUser(wb, (c) => db.one<{ n: number }>(c, "select count(*)::int n from nutrition_entry"))).toMatchObject({ n: 0 });
    await expect(db.asUser(wb, (c) => c.query("insert into nutrition_entry (id, client_id, day, kind, kcal) values (gen_random_uuid(), $1, current_date, 'kcal', 100)", [ids.a]))).rejects.toThrow();
    expect((await client.removeFoodEntry(wb, a2.ok ? a2.entry.id : "")).ok).toBe(false);
    // Rhys can read but not write them
    await expect(db.asUser(rhys, (c) => c.query("insert into nutrition_entry (id, client_id, day, kind, kcal) values (gen_random_uuid(), $1, current_date, 'kcal', 100)", [ids.a]))).rejects.toThrow();
    expect(await db.asUser(rhys, (c) => c.query("delete from nutrition_entry where client_id = $1", [ids.a]).then((r) => r.rowCount))).toBe(0);
    // calories from macros can't be typed in wrong
    await expect(db.asUser(wa, (c) => c.query("insert into nutrition_entry (id, client_id, day, kind, protein_g, kcal) values (gen_random_uuid(), $1, current_date, 'macros', 10, 999)", [ids.a]))).rejects.toThrow();

    // undo takes it straight back off the day total
    expect((await client.removeFoodEntry(wa, a2.ok ? a2.entry.id : "")).ok).toBe(true);
    expect((await total())?.kcal).toBe((150 * 4 + 200 * 4 + 60 * 9) + 580);
    // copying the day's totals replaces the entries with one
    expect((await client.logFood(wa, { proteinG: 100, carbsG: 100, fatG: 50 })).ok).toBe(true);
    expect((await client.foodDay(wa)).entries).toHaveLength(1);
    expect(await total()).toMatchObject({ p: 100, c: 100, f: 50, kcal: 1250 });
    // undoing everything leaves no day total behind
    for (const e of (await client.foodDay(wa)).entries) await client.removeFoodEntry(wa, e.id);
    expect(await total()).toBeNull();
    expect(await client.foodSoFar(rhys, ids.a!)).toBeNull();
  });

  it("adds a scanned packet from Open Food Facts' numbers, never the phone's, and keeps its source", async () => {
    const scan = await import("../live/food-scan");
    scan._clearScanCache();
    const wa = await who(jars.a);
    const calls: string[] = [];
    const fake = async (url: string, init: RequestInit) => {
      calls.push(url);
      expect(new Headers(init.headers).get("User-Agent")).toBe("RDH-Coaching-App/1.0");
      if (url.includes("5000157024671")) return new Response(JSON.stringify({ status: 1, product: { product_name: "Beanz", brands: "Heinz", nutrition_data_per: "100g", serving_quantity: 200, nutriments: { proteins_100g: 4.8, carbohydrates_100g: 15.5, fat_100g: 0.4 } } }));
      if (url.includes("96385074")) return new Response(JSON.stringify({ status: 1, product: { product_name: "Mystery", nutriments: { proteins_100g: 1 } } }));
      return new Response(JSON.stringify({ status: 0 }));
    };
    const r = await scan.addScannedFood(wa, { code: "5000157024671", amount: 200 }, fake);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.entry).toMatchObject({ kind: "macros", proteinG: 10, carbsG: 31, fatG: 1, kcal: 10 * 4 + 31 * 4 + 9, name: "Beanz (Heinz)", amount: 200, unit: "g", code: "5000157024671" });
    // the same packet again comes from the cache
    expect((await scan.addScannedFood(wa, { code: "5000157024671", amount: 100 }, fake)).ok).toBe(true);
    expect(calls.filter((u) => u.includes("5000157024671"))).toHaveLength(1);
    // a gap is never filled, an unknown barcode and a wrong check digit can't be added, nor a silly amount
    expect((await scan.addScannedFood(wa, { code: "96385074", amount: 100 }, fake)).ok).toBe(false);
    expect((await scan.addScannedFood(wa, { code: "4006381333931", amount: 100 }, fake)).ok).toBe(false);
    expect((await scan.addScannedFood(wa, { code: "5000157024672", amount: 100 }, fake)).ok).toBe(false);
    expect((await scan.addScannedFood(wa, { code: "5000157024671", amount: 0 }, fake)).ok).toBe(false);
    // a row can't claim a source without its barcode, name and amount
    await expect(db.asUser(wa, (c) => c.query("insert into nutrition_entry (id, client_id, day, kind, protein_g, kcal, source) values (gen_random_uuid(), $1, current_date, 'macros', 10, 40, 'off')", [ids.a]))).rejects.toThrow();
    const day = await client.foodDay(wa);
    expect(day.entries.filter((e) => e.code === "5000157024671")).toHaveLength(2);
    for (const e of day.entries) await client.removeFoodEntry(wa, e.id);
  });

  it("stores check-in photos privately and links them to the check-in", async () => {
    const wa = await who(jars.a);
    const wb = await who(jars.b);
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
    const mid = crypto.uuid();
    await expect(media.saveMedia(wa, { id: mid, slot: "front", bytes: new Uint8Array([0x3c, 0x73, 0x76, 0x67]) })).rejects.toThrow();
    expect(await media.saveMedia(wa, { id: mid, slot: "front", bytes: jpeg })).toEqual({ id: mid, duplicate: false });
    expect(await media.saveMedia(wa, { id: mid, slot: "front", bytes: jpeg })).toEqual({ id: mid, duplicate: true });
    // Bo can't claim the same id, or read it
    await expect(media.saveMedia(wb, { id: mid, slot: "front", bytes: jpeg })).rejects.toThrow();
    expect(await media.readMedia(wb, mid)).toBeNull();
    expect((await media.readMedia(wa, mid))?.contentType).toBe("image/jpeg");

    const ctx = await client.getCheckinContext(wa);
    if (!ctx) throw new Error("no check-in on this tier");
    const cid = crypto.uuid();
    const submit = op(`checkin.submit`, `checkin:${cid}`, { id: cid, formId: ctx.plan.versionId, formVersion: ctx.plan.version, dueOn: ctx.dueOn, answers: { mood: 4, notes: "Good week" }, media: [{ id: mid, slot: "front" }] });
    expect(await client.applyOp(wa, submit, undefined)).toBe("applied");
    expect(await client.applyOp(wa, submit, undefined)).toBe("duplicate");
    // a second check-in for the same week (another phone) is refused
    const cid2 = crypto.uuid();
    await expect(client.applyOp(wa, op("checkin.submit", `checkin:${cid2}`, { id: cid2, formId: ctx.plan.versionId, dueOn: ctx.dueOn, answers: {}, media: [] }), undefined)).rejects.toThrow(/already/);
    // Bo can't use Alex's photo in their own check-in (the link silently does nothing)
    const ctxB = (await client.getCheckinContext(wb))!;
    const cb = crypto.uuid();
    await client.applyOp(wb, op("checkin.submit", `checkin:${cb}`, { id: cb, formId: ctxB.plan.versionId, dueOn: ctxB.dueOn, answers: {}, media: [{ id: mid, slot: "front" }] }), undefined);
    const owner = await db.asUser(rhys, (c) => db.one<{ checkin_id: string }>(c, "select checkin_id from media where id = $1", [mid]));
    expect(owner?.checkin_id).toBe(cid);

    // Rhys sees it with the photo, and viewing the photo is audited
    const list = await coach.listCheckins(rhys, { clientId: ids.a! });
    expect(list).toHaveLength(1);
    // the first one has nothing before it to compare against
    expect(list[0]!.prevAnswers).toBeNull();
    expect(list[0]!.prevDueOn).toBeNull();
    expect(JSON.stringify(list[0])).toContain(mid);
    expect((await media.readMedia(rhys, mid))?.contentType).toBe("image/jpeg");
    const audited = await db.asLogin((c) => db.one<{ n: number }>(c, "select count(*)::int n from audit_log where action = 'photo.view' and target = $1", [mid]));
    expect(audited?.n).toBe(1);

    // Rhys replies; Alex sees it; Alex can't edit the reply or the answers afterwards
    // Rhys sees their last 4 weeks, worked out from logs; Bo can't build it for Alex's check-in
    const rv = await import("../live/review");
    const review = await rv.checkinReview(rhys, cid);
    expect(review?.review.lifts).toBeDefined();
    expect(review?.photoSets).toEqual([{ checkinId: cid, dueOn: ctx.dueOn, photos: [{ slot: "front", mediaId: mid }] }]);
    expect(await rv.checkinReview(wb, cid)).toBeNull();

    // Rhys replies with Alex's numbers and photo attached; a photo id from someone else is dropped
    expect((await coach.replyToCheckin(rhys, cid, "Good work. Keep steps up.", { numbers: true, photos: { slot: "front", checkinIds: [cid, cb] } })).ok).toBe(true);
    const today = await client.getToday(wa);
    expect(today.reply?.text).toBe("Good work. Keep steps up.");
    expect(today.reply?.extras?.numbers?.sessions).toBeDefined();
    expect(today.reply?.extras?.photos).toEqual({ slot: "front", items: [{ mediaId: mid, dueOn: ctx.dueOn }] });
    expect((await client.myCheckins(wa))[0]?.extras?.photos?.items[0]?.mediaId).toBe(mid);
    expect((await coach.listCheckins(rhys, { clientId: ids.a! }))[0]?.extras?.photos?.items).toHaveLength(1);
    // Bo sees none of it, can't load the photo, and Alex can't change what Rhys attached
    expect(await db.asUser(wb, (c) => db.one(c, "select reply_extras from checkin where id = $1", [cid]))).toBeNull();
    expect((await client.getToday(wb)).reply?.extras ?? null).toBeNull();
    expect(await media.readMedia(wb, mid)).toBeNull();
    expect((await media.readMedia(wa, mid))?.contentType).toBe("image/jpeg");
    await expect(db.asUser(wa, (c) => c.query("update checkin set reply_extras = '{}' where id = $1", [cid]))).rejects.toThrow();
    await expect(db.asUser(wa, (c) => c.query("update checkin set coach_reply = 'mine' where id = $1", [cid]))).rejects.toThrow();
    await expect(db.asUser(wa, (c) => c.query("update checkin set answers = '{}' where id = $1", [cid]))).rejects.toThrow();
    // Bo can't reply to anything
    await expect(db.asUser(wb, (c) => c.query("update checkin set coach_reply = 'x' where id = $1", [cid]))).resolves.toMatchObject({ rowCount: 0 });
  });

  it("sends announcements, PDFs and wins only to the people they're for", async () => {
    const fr = await import("../live/from-rhys");
    const wa = await who(jars.a);
    const wb = await who(jars.b);
    const pdf = new TextEncoder().encode("%PDF-1.4\n% synthetic test file\n%%EOF\n");

    // everyone
    const all = await fr.sendAnnouncement(rhys, { title: "Gym closed Monday", body: "Bank holiday.", audience: { kind: "all" }, pinned: false });
    if (!all.ok) throw new Error(all.error);
    // only Alex, with a PDF that goes wherever the announcement goes
    expect((await fr.saveFile(rhys, { title: "Fake", note: "", fileName: "x.pdf", audience: "announcement", bytes: new TextEncoder().encode("<html>nope</html>") })).ok).toBe(false);
    const att = await fr.saveFile(rhys, { title: "Deload notes", note: "", fileName: "deload.pdf", audience: "announcement", bytes: pdf });
    if (!att.ok) throw new Error(att.error);
    const mine = await fr.sendAnnouncement(rhys, { title: "Your deload", body: "Read this first.", audience: { kind: "clients", clientIds: [ids.a!] }, pinned: true, fileId: att.id });
    if (!mine.ok) throw new Error(mine.error);
    expect((await fr.sendAnnouncement(rhys, { title: "x", body: "y", audience: { kind: "clients", clientIds: [] }, pinned: false })).ok).toBe(false);
    // a file for Bo alone
    const boFile = await fr.saveFile(rhys, { title: "Bo's plan", note: "", fileName: "bo.pdf", audience: { kind: "clients", clientIds: [ids.b!] }, bytes: pdf });
    if (!boFile.ok) throw new Error(boFile.error);

    const a = await fr.fromRhys(wa);
    const b = await fr.fromRhys(wb);
    expect(a.announcements.map((x) => x.id).sort()).toEqual([all.id, mine.id].sort());
    expect(b.announcements.map((x) => x.id)).toEqual([all.id]);
    expect(a.files.map((f) => f.id)).toEqual([att.id]);
    expect(b.files.map((f) => f.id)).toEqual([boFile.id]);
    expect((await fr.todayAnnouncement(wa))?.id).toBe(mine.id);

    // clients never see who else got something
    for (const t of ["announcement_audience", "coach_file_audience"]) {
      const n = await db.asUser(wa, (c) => db.one<{ n: number }>(c, `select count(*)::int n from ${t}`));
      expect({ t, n: n?.n }).toEqual({ t, n: 0 });
    }
    // and can't write any of it
    await expect(db.asUser(wb, (c) => c.query("insert into announcement_audience (announcement_id, client_id) values ($1, $2)", [mine.id, ids.b]))).rejects.toThrow();
    const sneaky = await db.asUser(wb, (c) => c.query("update announcement set title = 'hacked' where id = $1", [all.id]).then((r) => r.rowCount).catch(() => 0));
    expect(sneaky).toBe(0);

    // PDFs open only for the right person, and the bytes come back intact
    expect((await fr.readPdf(wa, att.id))?.bytes.equals(Buffer.from(pdf))).toBe(true);
    expect(await fr.readPdf(wb, att.id)).toBeNull();
    expect(await fr.readPdf(wa, boFile.id)).toBeNull();
    expect((await fr.readPdf(wb, boFile.id))?.fileName).toBe("bo.pdf");
    expect((await fr.readPdf(rhys, boFile.id))).not.toBeNull();

    // read receipts count for Rhys, and a client can't mark someone else's
    await fr.markRead(wa, "announcement", [mine.id, all.id]);
    await fr.markRead(wa, "announcement", [mine.id]);
    expect(await fr.todayAnnouncement(wa)).toBeNull();
    const sent = await fr.loadUpdates(rhys);
    expect(sent.announcements.find((x) => x.id === mine.id)).toMatchObject({ reached: 1, read: 1 });
    expect(sent.announcements.find((x) => x.id === all.id)?.read).toBe(1);
    expect(sent.files.find((f) => f.id === att.id)?.inAnnouncementOnly).toBe(true);
    await expect(db.asUser(wb, (c) => c.query("insert into from_rhys_read (client_id, item_kind, item_id) values ($1, 'announcement', $2)", [ids.a, all.id]))).rejects.toThrow();

    // taking it down hides it, and removing the file stops it opening
    expect((await fr.takeDownAnnouncement(rhys, all.id)).ok).toBe(true);
    expect((await fr.fromRhys(wb)).announcements).toEqual([]);
    expect((await fr.takeDownAnnouncement(wa, mine.id)).ok).toBe(false);
    expect((await fr.removeFile(rhys, boFile.id)).ok).toBe(true);
    expect(await fr.readPdf(wb, boFile.id)).toBeNull();

    // wins: only to that client, only allowed kinds
    expect((await fr.sendWin(rhys, ids.a!, "volume", "Most sets ever")).ok).toBe(false);
    expect((await fr.sendWin(rhys, ids.a!, "pr", "")).ok).toBe(false);
    expect((await fr.sendWin(rhys, ids.a!, "pr", "Squat 100kg for 5. Lovely.")).ok).toBe(true);
    expect((await fr.fromRhys(wa)).wins.map((w) => w.text)).toEqual(["Squat 100kg for 5. Lovely."]);
    expect((await fr.fromRhys(wb)).wins).toEqual([]);
    expect(await fr.winsFor(rhys, ids.a!)).toHaveLength(1);
    await expect(db.asUser(wa, (c) => c.query("insert into coach_win (id, coach_id, client_id, kind, body) values (gen_random_uuid(), $1, $2, 'pr', 'self-praise')", [rhys.userId, ids.a]))).rejects.toThrow();
  });

  it("saves a roadmap, judges it from logs, and hides the weight aim when Rhys says so", async () => {
    const rm = await import("../live/roadmap");
    const { londonDate } = await import("../env");
    const wa = await who(jars.a);
    const wb = await who(jars.b);
    const day = (n: number) => new Date(Date.parse(`${londonDate()}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
    const lift = (await coach.listExercises(rhys)).find((e) => !e.archived)!;
    const phase = (over: object = {}) => ({
      title: "Cut", kind: "fat_loss", startsOn: day(-21), weeks: 12, goal: "Down a bit",
      aims: [{ kind: "sessions" }, { kind: "nutrition", daysPerWeek: 5 }, { kind: "weight", minPctPerWeek: -1, maxPctPerWeek: -0.5 }, { kind: "checkins" }, { kind: "lift", exerciseId: lift.id, targetKg: 100, reps: 5 }],
      ...over,
    });

    // refused: overlapping phases, a backwards weight range, a lift that isn't in the library, a client of nobody's
    expect((await rm.saveRoadmap(rhys, ids.a!, { showWeight: true, phases: [phase(), phase({ title: "Overlap", startsOn: day(0) })] })).ok).toBe(false);
    expect((await rm.saveRoadmap(rhys, ids.a!, { showWeight: true, phases: [phase({ aims: [{ kind: "weight", minPctPerWeek: 0.5, maxPctPerWeek: -0.5 }] })] })).ok).toBe(false);
    expect((await rm.saveRoadmap(rhys, ids.a!, { showWeight: true, phases: [phase({ aims: [{ kind: "lift", exerciseId: "00000000-0000-4000-8000-000000000000", targetKg: 100, reps: 5 }] })] })).ok).toBe(false);
    expect((await rm.saveRoadmap(rhys, "00000000-0000-4000-8000-000000000000", { showWeight: true, phases: [phase()] })).ok).toBe(false);

    const saved = await rm.saveRoadmap(rhys, ids.a!, { showWeight: false, phases: [phase(), phase({ title: "Maintenance", kind: "maintenance", startsOn: day(-21 + 84), weeks: 4, aims: [] })] });
    expect(saved).toEqual({ ok: true });

    // a food log in the first finished week that's on target counts
    const t = await coach.loadTargets(rhys, ids.a!);
    if (t) {
      const trained = (await db.asLogin((c) => db.one(c, "select 1 from workout_session where client_id = $1 and status = 'finished' and (started_at at time zone 'Europe/London')::date = $2", [ids.a, day(-20)])));
      const tg = trained ? t.targets.training : t.targets.rest;
      await db.asUser(wa, (c) => c.query("insert into nutrition_log (client_id, day, protein_g, carbs_g, fat_g) values ($1,$2,$3,$4,$5) on conflict (client_id, day) do nothing", [ids.a, day(-20), tg.proteinG, tg.carbsG, tg.fatG]));
    }

    // nothing from before Alex joined is judged: joined today, so it's all too early
    expect((await rm.clientRoadmap(rhys, ids.a!))?.results.every((r) => r.status === "early")).toBe(true);
    // ...so for the rest, Alex joined two months ago (put back at the end)
    const su = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await su.connect();
    const was = (await su.query("select i.used_at, u.created_at from client cl left join app_user u on u.id = cl.user_id left join client_invite i on i.client_id = cl.id and i.used_at is not null where cl.id = $1", [ids.a])).rows[0];
    await su.query("update client_invite set used_at = now() - interval '60 days' where client_id = $1 and used_at is not null", [ids.a]);
    await su.query("update app_user set created_at = now() - interval '60 days' where id = (select user_id from client where id = $1)", [ids.a]);

    // Rhys sees every aim, weight included, and a judged status after three finished weeks
    const forRhys = await rm.clientRoadmap(rhys, ids.a!);
    expect(forRhys?.current?.title).toBe("Cut");
    expect(forRhys?.week).toBe(4);
    expect(forRhys?.results.map((r) => r.aim.kind)).toEqual(["sessions", "nutrition", "weight", "checkins", "lift"]);
    expect(forRhys?.results.find((r) => r.aim.kind === "sessions")?.status).not.toBe("early");
    if (t) expect(forRhys?.results.find((r) => r.aim.kind === "nutrition")?.headline).toMatch(/days a week on your numbers/);
    expect(forRhys?.roadmap?.showWeight).toBe(false);

    // Alex doesn't get the weight aim at all: RLS drops the row
    const mine = await rm.myRoadmap(wa);
    expect(mine.roadmap?.phases).toHaveLength(2);
    expect(mine.results.map((r) => r.aim.kind)).not.toContain("weight");
    expect(mine.roadmap?.phases[0]!.aims.map((a) => a.kind)).not.toContain("weight");
    const raw = await db.asUser(wa, (c) => db.one<{ n: number }>(c, "select count(*)::int n from roadmap_aim where kind = 'weight'"));
    expect(raw?.n).toBe(0);
    expect(mine.results.find((r) => r.aim.kind === "lift")?.label).toBe(lift.name);

    // Bo has none, and neither client can write one
    expect((await rm.myRoadmap(wb)).roadmap).toBeNull();
    await expect(db.asUser(wb, (c) => c.query("insert into roadmap_phase (id, client_id, title, kind, starts_on, weeks) values (gen_random_uuid(), $1, 'Mine', 'growth', current_date, 4)", [ids.b]))).rejects.toThrow();
    const del = await db.asUser(wa, (c) => c.query("delete from roadmap_phase where client_id = $1", [ids.a]).then((r) => r.rowCount).catch(() => 0));
    expect(del).toBe(0);

    // showing it again brings the weight aim back for Alex
    expect((await rm.saveRoadmap(rhys, ids.a!, { ...forRhys!.roadmap!, showWeight: true })).ok).toBe(true);
    expect((await rm.myRoadmap(wa)).results.map((r) => r.aim.kind)).toContain("weight");

    // week by week: goals and a target for a week, and a month block
    const plan = { weeks: [{ weekStart: day(-21), targetKg: 80.5, points: ["Log every meal", "Hit your steps"] }], spans: [{ kind: "month", startsOn: day(-21), weeks: 4, title: "This one", points: ["Build the habit"] }] };
    expect((await rm.saveRoadmapPlan(rhys, ids.a!, { ...plan, weeks: [{ ...plan.weeks[0], targetKg: 900 }] })).ok).toBe(false);
    expect((await rm.saveRoadmapPlan(rhys, ids.a!, { ...plan, spans: [{ ...plan.spans[0], kind: "decade" }] })).ok).toBe(false);
    expect(await rm.saveRoadmapPlan(rhys, ids.a!, plan)).toEqual({ ok: true });
    let p = (await rm.myRoadmap(wa)).plan;
    expect(p.weeks).toEqual([{ weekStart: day(-21), targetKg: 80.5, points: ["Log every meal", "Hit your steps"] }]);
    expect(p.spans.map((x) => x.points)).toEqual([["Build the habit"]]);
    // hiding the weight hides the targets too, in Postgres, but not the goals
    expect((await rm.saveRoadmap(rhys, ids.a!, { ...forRhys!.roadmap!, showWeight: false })).ok).toBe(true);
    p = (await rm.myRoadmap(wa)).plan;
    expect(p.weeks).toEqual([{ weekStart: day(-21), targetKg: null, points: ["Log every meal", "Hit your steps"] }]);
    expect((await db.asUser(wa, (c) => db.one<{ n: number }>(c, "select count(*)::int n from roadmap_week_target")))?.n).toBe(0);
    expect((await rm.clientRoadmap(rhys, ids.a!))?.plan.weeks[0]?.targetKg).toBe(80.5);
    // Bo sees none of it, and Alex can't write any
    expect((await db.asUser(wb, (c) => db.one<{ n: number }>(c, "select ((select count(*) from roadmap_week) + (select count(*) from roadmap_span))::int n")))?.n).toBe(0);
    await expect(db.asUser(wa, (c) => c.query("insert into roadmap_week (client_id, week_start, points) values ($1, current_date, '{mine}')", [ids.a]))).rejects.toThrow();

    // a roadmap sheet brings in phases and weeks together, and keeps Rhys's weight setting
    const row = (d: string, ph: string, g: string, rate: string, kg: string, wk: string, mo = "") => [d, ph, g, rate, kg, wk, mo].map((c) => `"${c}"`).join(",");
    const dmy = (iso: string) => iso.split("-").reverse().map((x) => String(Number(x))).join("/");
    const csv = ["Week Beginning,Phase,Phase Goal,ROG / ROL,Target Bodyweight,Weekly Goals,Monthly Goals",
      row(dmy(day(-14)), "FAT LOSS", "DEFICIT", "0.5", "82", "• Weigh in daily", "• Month one"), row(dmy(day(-7)), "FAT LOSS", "DEFICIT", "0.5", "81.5", "• Same again"),
      row(dmy(day(0)), "MAINTENANCE", "MAINTENANCE", "0", "81.5", "• Hold")].join("\n");
    expect((await rm.importRoadmapSheet(rhys, ids.a!, "nothing,useful")).ok).toBe(false);
    expect(await rm.importRoadmapSheet(rhys, ids.a!, csv)).toEqual({ ok: true, phases: 2, weeks: 3 });
    const after = await rm.clientRoadmap(rhys, ids.a!);
    expect(after?.roadmap?.phases.map((x) => [x.title, x.kind, x.weeks])).toEqual([["Fat loss", "fat_loss", 2], ["Maintenance", "maintenance", 1]]);
    expect(after?.roadmap?.showWeight).toBe(false);
    expect(after?.plan.weeks.map((w) => w.targetKg)).toEqual([82, 81.5, 81.5]);
    expect((await rm.myRoadmap(wa)).plan.weeks.map((w) => w.targetKg)).toEqual([null, null, null]);

    // put things back for the tests after this one
    expect((await rm.saveRoadmap(rhys, ids.a!, { ...forRhys!.roadmap!, showWeight: true })).ok).toBe(true);
    expect((await rm.saveRoadmapPlan(rhys, ids.a!, { weeks: [], spans: [] })).ok).toBe(true);
    await su.query("update client_invite set used_at = $2 where client_id = $1 and used_at is not null", [ids.a, was?.used_at]);
    await su.query("update app_user set created_at = $2 where id = (select user_id from client where id = $1)", [ids.a, was?.created_at]);
    await su.end();
  });

  it("books sessions through Postgres's rules and never shows a client who else is booked", async () => {
    const bk = await import("../live/booking");
    const wa = await who(jars.a);
    const wb = await who(jars.b);
    const { setup } = await coach.loadSetup(rhys);
    const otherTier = setup.tiers.find((t) => t.id !== setup.clientTier[ids.a!])!;
    const day = bk.londonNow().date;
    const d3 = new Date(Date.parse(`${day}T12:00:00Z`) + 3 * 86_400_000).toISOString().slice(0, 10);

    // nothing open yet
    expect((await bk.myBooking(wa)).setup.types).toEqual([]);
    expect((await bk.bookingSummary(wa)).bookable).toBe(false);

    const base = { where: "The gym", noticeHours: 0, cancelHours: 24, perWeek: 1, on: true };
    expect((await bk.saveTypes(rhys, [{ ...base, id: "new1", name: "PT session", minutes: 60, tierIds: [] }, { ...base, id: "new2", name: "Call", minutes: 20, tierIds: [otherTier.id] }])).ok).toBe(true);
    expect((await bk.saveTypes(rhys, [{ ...base, id: "x", name: "Bad", minutes: 5, tierIds: [] }])).ok).toBe(false);
    for (let wd = 1; wd <= 7; wd++) expect((await bk.saveHours(rhys, wd, [{ from: "06:00", to: "22:00" }])).ok).toBe(true);
    expect((await bk.saveHours(rhys, 1, [{ from: "10:00", to: "09:00" }])).ok).toBe(false);

    const mine = await bk.myBooking(wa);
    expect(mine.setup.types.map((t) => t.name)).toEqual(["PT session"]); // the call is for another tier
    const pt = mine.setup.types[0]!.id;
    const call = (await bk.loadDiary(rhys, day)).setup.types.find((t) => t.name === "Call")!.id;
    expect(await bk.bookSession(wa, call, d3, "10:00")).toMatchObject({ ok: false, error: expect.stringMatching(/isn't part of your plan/) });

    // Alex books; Bo can't have the same time, and only sees it as "not available"
    const a1 = await bk.bookSession(wa, pt, d3, "10:00");
    if (!a1.ok) throw new Error(a1.error);
    expect(await bk.bookSession(wb, pt, d3, "10:00")).toMatchObject({ ok: false, error: expect.stringMatching(/taken/) });
    expect(await bk.bookSession(wa, pt, d3, "10:30")).toMatchObject({ ok: false, error: expect.stringMatching(/isn't one of Rhys's slots/) });
    expect(await bk.bookSession(wa, pt, d3, "12:00")).toMatchObject({ ok: false, error: expect.stringMatching(/your lot for that week/) });
    // chained slots: Rhys moves Alex to 10:30, so 11:30 (straight after it) is offered
    const cal0 = await import("../live/calendar");
    expect(await cal0.coachMoveBooking(rhys, a1.id, d3, "10:30")).toMatchObject({ ok: true });
    expect(await bk.bookSession(wb, pt, d3, "11:30")).toMatchObject({ ok: true });
    const wbNow = await bk.myBooking(wb);
    const wbId = wbNow.setup.bookings[0]!.id;
    expect((await bk.cancelMyBooking(wb, wbId)).ok).toBe(true);
    // ...then it snaps back to the hour: 12:30 isn't a slot, 12:00 is
    expect(await bk.bookSession(wb, pt, d3, "12:30")).toMatchObject({ ok: false, error: expect.stringMatching(/isn't one of Rhys's slots/) });
    expect(await bk.bookSession(wb, pt, d3, "12:00")).toMatchObject({ ok: true });
    expect((await bk.cancelMyBooking(wb, (await bk.myBooking(wb)).setup.bookings[0]!.id)).ok).toBe(true);
    expect(await cal0.coachMoveBooking(rhys, a1.id, d3, "10:00")).toMatchObject({ ok: true });
    await db.pool().query("delete from booking where status = 'cancelled'"); // keep the later counts as they were
    const bo = await bk.myBooking(wb);
    expect(bo.setup.bookings).toEqual([]);
    expect(bo.setup.blocks).toContainEqual(expect.objectContaining({ date: d3, from: "10:00", to: "11:00" }));
    expect(JSON.stringify(bo)).not.toContain(ids.a!);
    expect((await db.asUser(wb, (c) => db.one<{ n: number }>(c, "select count(*)::int n from booking")))?.n).toBe(0);
    await expect(db.asUser(wb, (c) => c.query("insert into booking (id, coach_id, client_id, session_type_id, starts_at, ends_at) values (gen_random_uuid(), $1, $2, $3, now() + interval '5 days', now() + interval '5 days 1 hour')", [rhys.userId, ids.b, pt]))).rejects.toThrow();
    expect((await bk.myBooking(wa)).setup.bookings.map((b) => b.id)).toEqual([a1.id]);
    expect((await bk.bookingSummary(wa)).next).toMatchObject({ date: d3, start: "10:00", name: "PT session" });

    // greying out: Bo can't book it, Alex's booking stays put, and opening it again works
    expect((await bk.toggleBlock(rhys, d3, "14:00", "15:00")).ok).toBe(true);
    expect((await bk.toggleBlock(rhys, d3, "10:00", "11:00")).ok).toBe(true);
    expect(await bk.bookSession(wb, pt, d3, "14:00")).toMatchObject({ ok: false, error: expect.stringMatching(/taken/) });
    expect((await bk.myBooking(wa)).setup.bookings).toHaveLength(1);
    expect((await bk.toggleBlock(rhys, d3, "14:00", "15:00")).ok).toBe(true);
    expect((await bk.toggleBlock(rhys, d3, "10:00", "11:00")).ok).toBe(true);
    const b1 = await bk.bookSession(wb, pt, d3, "14:00");
    expect(b1.ok).toBe(true);

    // Rhys sees names; Bo can't cancel Alex's; Alex can cancel their own, Rhys can cancel anyone's
    const diary = await bk.loadDiary(rhys, d3);
    expect(diary.setup.bookings.map((b) => diary.names[b.clientId]).sort()).toEqual(["Alex", "Bo"]);
    expect((await bk.cancelMyBooking(wb, a1.id)).ok).toBe(false);
    expect((await bk.cancelMyBooking(wa, a1.id)).ok).toBe(true);
    expect((await bk.myBooking(wa)).setup.bookings).toEqual([]);
    if (b1.ok) expect((await bk.coachCancelBooking(rhys, b1.id)).ok).toBe(true);
    expect((await bk.myBooking(wb)).setup.bookings).toEqual([]);
    expect((await bk.loadDiary(rhys, d3)).setup.bookings).toEqual([]);

    // a WhatsApp link for moving a booking, only once Rhys has switched it on, and only Rhys's own
    expect((await bk.myBooking(wa)).whatsapp).toBeNull();
    const ct = await import("../live/contact");
    expect(await ct.whatsappContact(rhys)).toEqual({ number: null, on: false });
    expect(await ct.saveWhatsappContact(rhys, "020 7946 0000", true)).toMatchObject({ ok: false });
    expect(await ct.saveWhatsappContact(rhys, " ", true)).toMatchObject({ ok: false });
    expect(await ct.whatsappContact(rhys)).toEqual({ number: null, on: false });
    expect(await ct.saveWhatsappContact(rhys, "+44 7700 900123", false)).toEqual({ ok: true, saved: { number: "447700900123", on: false } });
    expect((await bk.myBooking(wa)).whatsapp).toBeNull();
    expect(await ct.saveWhatsappContact(rhys, "07700 900123", true)).toEqual({ ok: true, saved: { number: "447700900123", on: true } });
    expect((await bk.myBooking(wa)).whatsapp).toBe(`https://wa.me/447700900123?text=${encodeURIComponent("Hi Rhys, it's Alex.")}`);
    await expect(db.asUser(wa, (c) => c.query("update coach_contact set whatsapp = '447700900999'"))).resolves.toMatchObject({ rowCount: 0 });
    await expect(ct.saveWhatsappContact(wa, "07700 900999", true)).rejects.toThrow(); // a client can't set one
    // taking the number off takes the link with it
    expect(await ct.saveWhatsappContact(rhys, "", false)).toEqual({ ok: true, saved: { number: null, on: false } });
    expect((await bk.myBooking(wa)).whatsapp).toBeNull();
    await db.asUser(rhys, (c) => c.query("delete from coach_contact where coach_id = $1", [rhys.userId]));
  });

  it("keeps cardio to Rhys's number and goals to what Rhys agrees", async () => {
    const gl = await import("../live/goals");
    const { londonDate } = await import("../env");
    const wa = await who(jars.a);
    const wb = await who(jars.b);
    const today = londonDate();
    const day = (n: number) => new Date(Date.parse(`${today}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

    // cardio: in the last week only, sane numbers only, and Bo never sees Alex's
    expect((await gl.logCardio(wa, { date: today, kind: "walk", minutes: 40, effort: "easy", note: "Round the park" })).ok).toBe(true);
    expect((await gl.logCardio(wa, { date: day(1), kind: "walk", minutes: 40, effort: "easy" })).ok).toBe(false);
    expect((await gl.logCardio(wa, { date: day(-9), kind: "walk", minutes: 40, effort: "easy" })).ok).toBe(false);
    expect((await gl.logCardio(wa, { date: today, kind: "walk", minutes: 2, effort: "easy" })).ok).toBe(false);
    expect((await gl.logCardio(wa, { date: today, kind: "skydive", minutes: 30, effort: "easy" })).ok).toBe(false);
    await expect(db.asUser(wa, (c) => c.query("insert into cardio_entry (id, client_id, day, kind, minutes, effort) values (gen_random_uuid(), $1, current_date - 30, 'run', 30, 'easy')", [ids.a]))).rejects.toThrow();
    await expect(db.asUser(wb, (c) => c.query("insert into cardio_entry (id, client_id, day, kind, minutes, effort) values (gen_random_uuid(), $1, current_date, 'run', 30, 'easy')", [ids.a]))).rejects.toThrow();
    const a = await gl.myCardio(wa);
    expect(a.entries.map((e) => e.minutes)).toEqual([40]);
    expect((await gl.myCardio(wb)).entries).toEqual([]);
    expect((await gl.removeCardio(wb, a.entries[0]!.id)).ok).toBe(false);

    // only Rhys sets the number; clients can't
    expect(a.target).toBe(0);
    expect((await gl.setCardioTarget(rhys, ids.a!, 60)).ok).toBe(true);
    expect((await gl.setCardioTarget(rhys, ids.a!, 5000)).ok).toBe(false);
    expect((await gl.myCardio(wa)).target).toBe(60);
    await expect(db.asUser(wa, (c) => c.query("update cardio_target set minutes_per_week = 0 where client_id = $1", [ids.a]))).resolves.toMatchObject({ rowCount: 0 });
    const board = await gl.goalBoard(rhys);
    expect(await gl.goalsForOverview(rhys, ids.a!)).toEqual(board.goals.filter(g => g.clientId === ids.a));
    expect(board.cardio.find((r) => r.clientId === ids.a)).toMatchObject({ target: 60, entries: [expect.objectContaining({ minutes: 40 })] });

    // goals: no weight goals, here or in Postgres; turning-up goals stop at what's planned
    expect(await gl.proposeGoal(wa, { kind: "other", title: "Lose 5kg by summer" })).toMatchObject({ ok: false, error: expect.stringMatching(/roadmap/) });
    await expect(db.asUser(wa, (c) => c.query("insert into client_goal (id, client_id, kind, set_by, status, label) values (gen_random_uuid(), $1, 'other', 'client', 'proposed', 'Drop a stone')", [ids.a]))).rejects.toThrow();
    expect((await gl.proposeGoal(wa, { kind: "consistency", title: "Every planned session", perWeek: 7 })).ok).toBe(true);
    const planned = (await gl.myGoals(wa)).plannedPerWeek;
    expect((await gl.myGoals(wa)).mine).toEqual([expect.objectContaining({ kind: "consistency", status: "proposed", perWeek: Math.min(7, Math.max(1, planned)) })]);

    // a client can't agree their own goal, write a note as Rhys, or set one as Rhys
    const mine = (await gl.myGoals(wa)).mine[0]!;
    await expect(db.asUser(wa, (c) => c.query("update client_goal set status = 'agreed' where id = $1", [mine.id]))).resolves.toMatchObject({ rowCount: 0 });
    await expect(db.asUser(wa, (c) => c.query("insert into client_goal (id, client_id, kind, set_by, status, label) values (gen_random_uuid(), $1, 'other', 'coach', 'agreed', 'Sneaky')", [ids.a]))).rejects.toThrow();
    await expect(db.asUser(wa, (c) => c.query("insert into client_goal (id, client_id, kind, set_by, status, label, rhys_note) values (gen_random_uuid(), $1, 'other', 'client', 'proposed', 'Sneaky', 'Yes')", [ids.a]))).rejects.toThrow();
    // Bo sees none of it, and can't take Alex's back
    expect((await gl.myGoals(wb)).mine).toEqual([]);
    expect((await gl.withdrawGoal(wb, mine.id)).ok).toBe(false);

    // Rhys agrees it with a note; then Alex can't take it back
    expect((await gl.goalBoard(rhys)).goals.filter((g) => g.status === "proposed").map((g) => g.id)).toEqual([mine.id]);
    expect((await gl.agreeGoal(rhys, mine.id, "Good one")).ok).toBe(true);
    expect((await gl.agreeGoal(rhys, mine.id, "Again")).ok).toBe(false);
    expect((await gl.myGoals(wa)).mine[0]).toMatchObject({ status: "agreed", rhysNote: "Good one" });
    expect((await gl.withdrawGoal(wa, mine.id)).ok).toBe(false);

    // Rhys sets a lift target; it shows under "From Rhys" with the lift's name
    const lift = (await coach.listExercises(rhys)).find((e) => !e.archived)!;
    expect((await gl.setGoal(rhys, ids.a!, { kind: "lift", title: "", exerciseId: lift.id, targetKg: 0, reps: 5 })).ok).toBe(false);
    expect((await gl.setGoal(rhys, ids.a!, { kind: "lift", title: "", exerciseId: lift.id, targetKg: 100, reps: 5, note: "By the end of the block" })).ok).toBe(true);
    const g = await gl.myGoals(wa);
    expect(g.rhys).toEqual([expect.objectContaining({ status: "rhys", targetKg: 100, reps: 5, title: `${lift.name} 100kg for 5`, rhysNote: "By the end of the block" })]);
    expect(g.lifts[lift.id]?.name).toBe(lift.name);

    // a client lift goal needs a real lift, a weight and reps
    expect((await gl.proposeGoal(wa, { kind: "lift", title: "Big lift", exerciseId: lift.id, reps: 5 })).ok).toBe(false);
    expect((await gl.proposeGoal(wa, { kind: "lift", title: "Big lift", exerciseId: "00000000-0000-4000-8000-000000000000", targetKg: 100, reps: 5 })).ok).toBe(false);
    const p = await gl.proposeGoal(wa, { kind: "lift", title: "Big lift", exerciseId: lift.id, targetKg: 110, reps: 5 });
    expect(p.ok).toBe(true);
    const big = (await gl.myGoals(wa)).mine.find((x) => x.title === "Big lift")!;
    expect((await gl.withdrawGoal(wa, big.id)).ok).toBe(true);

    // Rhys takes the target off again; it's kept, but gone from Alex's list
    expect((await gl.archiveGoal(rhys, g.rhys[0]!.id)).ok).toBe(true);
    expect((await gl.myGoals(wa)).rhys).toEqual([]);
    expect(JSON.stringify(await gl.myGoals(wb))).not.toContain(ids.a!);
  });

  it("shows each client only the library items aimed at their tier, never drafts or who else gets what", async () => {
    const lib = await import("../live/library");
    const wa = await who(jars.a);
    const wb = await who(jars.b);
    const { setup } = await coach.loadSetup(rhys);
    const aTier = setup.clientTier[ids.a!]!;
    const other = setup.tiers.find((t) => t.id !== aTier)!;
    const read = { kind: "read" as const, category: "Food" as const, body: "Pick a protein first, then build the rest of the plate round it. A rough guess beats nothing." };

    // refused: http links, a video that isn't one, a thin read, a made-up tier
    expect((await lib.saveContent(rhys, { title: "Bad link", kind: "link", category: "Training", url: "http://example.com" }, true)).ok).toBe(false);
    expect((await lib.saveContent(rhys, { title: "Not a video", kind: "video", category: "Training", url: "https://example.com/page" }, true)).ok).toBe(false);
    expect((await lib.saveContent(rhys, { title: "Thin", kind: "read", category: "Food", body: "Eat." }, true)).ok).toBe(false);
    expect((await lib.saveContent(rhys, { title: "Odd tier", ...read, tierIds: ["00000000-0000-4000-8000-000000000000"] }, true)).ok).toBe(false);

    const everyone = await lib.saveContent(rhys, { id: "new_1", title: "Eating out", ...read, tierIds: [] }, true);
    const theirs = await lib.saveContent(rhys, { id: "new_2", title: "For the other tier", ...read, tierIds: [other.id] }, true);
    const draft = await lib.saveContent(rhys, { id: "new_3", title: "Not ready", ...read, tierIds: [] }, false);
    const link = await lib.saveContent(rhys, { title: "Form fix checklist", kind: "link", category: "Training", url: "https://example.com/form", tierIds: [aTier] }, true);
    for (const r of [everyone, theirs, draft, link]) expect(r.ok).toBe(true);

    const titles = async (w: typeof wa) => (await lib.myLibrary(w)).map((i) => i.title).sort();
    expect(await titles(wa)).toEqual(["Eating out", "Form fix checklist"]);
    // Bo's tier decides Bo's list; neither of them sees the draft
    const boTier = setup.clientTier[ids.b!];
    expect(await titles(wb)).toEqual(["Eating out", ...(boTier === other.id ? ["For the other tier"] : []), ...(boTier === aTier ? ["Form fix checklist"] : [])].sort());
    expect((await lib.myLibrary(wa)).every((i) => i.tierIds.length === 0)).toBe(true);
    expect((await db.asUser(wa, (c) => db.one<{ n: number }>(c, "select count(*)::int n from content_audience")))?.n).toBe(0);
    await expect(db.asUser(wa, (c) => c.query("update content_item set published = true"))).resolves.toMatchObject({ rowCount: 0 });
    await expect(db.asUser(wa, (c) => c.query("insert into content_item (id, coach_id, title, kind, category, url) values (gen_random_uuid(), $1, 'Mine', 'link', 'Training', 'https://example.com')", [rhys.userId]))).rejects.toThrow();

    // taking it down hides it; editing keeps the id and swaps the audience
    if (!everyone.ok || !link.ok) throw new Error("save failed");
    expect((await lib.setContentLive(rhys, everyone.id!, false)).ok).toBe(true);
    expect(await titles(wa)).toEqual(["Form fix checklist"]);
    expect((await lib.saveContent(rhys, { id: link.id, title: "Form fix checklist", kind: "link", category: "Training", url: "https://example.com/form", tierIds: [other.id] }, true))).toEqual({ ok: true, id: link.id });
    expect(await titles(wa)).toEqual([]);
    expect((await lib.coachLibrary(rhys)).items.find((i) => i.id === link.id)?.tierIds).toEqual([other.id]);
  });

  it("builds a meal plan from sourced foods only, publishes it, and keeps swaps in the same group", async () => {
    const mp = await import("../live/meals");
    const wa = await who(jars.a);
    const wb = await who(jars.b);
    expect((await coach.saveTargets(rhys, ids.a!, { training: { proteinG: 180, carbsG: 250, fatG: 70, daysPerWeek: 4 }, rest: { proteinG: 180, carbsG: 180, fatG: 70, daysPerWeek: 3 } })).ok).toBe(true);

    // CoFID is loaded by the migration, read-only to everyone
    const start = await mp.coachMealPlan(rhys, ids.a!);
    expect(start!.foods.filter((f) => f.source === "CoFID 2021").length).toBe(60);
    expect(start!.published).toBeNull();
    await expect(db.asUser(rhys, (c) => c.query("update food set protein_g = 99 where source = 'CoFID 2021'"))).resolves.toMatchObject({ rowCount: 0 });
    await expect(db.asUser(wa, (c) => c.query("insert into food (id, coach_id, name, food_group, per_100g_kcal, protein_g, carbs_g, fat_g, source, source_ref) values (gen_random_uuid(), $1, 'Mine', 'protein', 100, 25, 0, 0, 'label', 'x')", [rhys.userId]))).rejects.toThrow();

    // label foods must add up, in the app and in Postgres
    expect(await mp.addLabelFood(rhys, { name: "Whey", group: "protein", sourceRef: "Brand, 1kg", per100g: { protein: 80, carbs: 8, fat: 6, kcal: 900 } })).toMatchObject({ ok: false });
    await expect(db.asUser(rhys, (c) => c.query("insert into food (id, coach_id, name, food_group, per_100g_kcal, protein_g, carbs_g, fat_g, source, source_ref) values (gen_random_uuid(), $1, 'Typo', 'protein', 900, 80, 8, 6, 'label', 'x')", [rhys.userId]))).rejects.toThrow();
    const whey = await mp.addLabelFood(rhys, { name: "Whey, vanilla", group: "protein", sourceRef: "Brand, 1kg", per100g: { protein: 80, carbs: 8, fat: 6, kcal: 410 } });
    expect(whey.ok).toBe(true);

    const by = (name: string) => start!.foods.find((f) => f.name.startsWith(name))!;
    const chicken = by("Chicken, light meat, raw");
    const rice = start!.foods.find((f) => f.group === "carb")!;
    const plan = (extra: object = {}) => ({ note: "Weigh things raw", days: [
      { dayType: "training", meals: [{ id: "m1", title: "Lunch", items: [{ foodId: chicken.id, grams: 200 }, { foodId: rice.id, grams: 80 }] }] },
      { dayType: "rest", meals: [{ id: "m2", title: "Lunch", items: [{ foodId: chicken.id, grams: 200 }] }] },
    ], ...extra });

    // made-up foods and silly amounts are refused; a draft never reaches the client
    expect((await mp.saveMealDraft(rhys, ids.a!, { days: [{ dayType: "training", meals: [{ id: "x", title: "Lunch", items: [{ foodId: "00000000-0000-4000-8000-000000000000", grams: 100 }] }] }] })).ok).toBe(false);
    expect((await mp.saveMealDraft(rhys, ids.a!, { days: [{ dayType: "training", meals: [{ id: "x", title: "Lunch", items: [{ foodId: chicken.id, grams: 5000 }] }] }] })).ok).toBe(false);
    expect((await mp.publishMealPlan(rhys, ids.a!)).ok).toBe(false);
    expect((await mp.saveMealDraft(rhys, ids.a!, plan())).ok).toBe(true);
    expect((await mp.myMealPlan(wa)).plan).toBeNull();
    expect((await db.asUser(wa, (c) => db.one<{ n: number }>(c, "select count(*)::int n from meal")))?.n).toBe(0);
    expect(await mp.publishMealPlan(rhys, ids.a!)).toMatchObject({ ok: true, version: 1 });

    const mine = await mp.myMealPlan(wa);
    expect(mine.plan?.body.note).toBe("Weigh things raw");
    expect(mine.plan?.body.days.find((d) => d.dayType === "training")?.meals[0]?.items).toEqual([{ foodId: chicken.id, grams: 200 }, { foodId: rice.id, grams: 80 }]);
    expect(mine.foods.some((f) => f.name === "Whey, vanilla")).toBe(true);
    expect((await mp.myMealPlan(wb)).plan).toBeNull();

    // swaps: same group only, grams worked out on the server, refused in Postgres too
    const lunch = mine.plan!.body.days.find((d) => d.dayType === "training")!.meals[0]!;
    const otherProtein = mine.foods.find((f) => f.group === "protein" && f.id !== chicken.id && f.per100g.protein > 10)!;
    expect((await mp.setMealSwap(wa, lunch.id, 0, rice.id)).ok).toBe(false);
    expect((await mp.setMealSwap(wb, lunch.id, 0, otherProtein.id)).ok).toBe(false);
    expect((await mp.setMealSwap(wa, lunch.id, 0, otherProtein.id)).ok).toBe(true);
    const swapped = (await mp.myMealPlan(wa)).swaps;
    const grams = Object.values(swapped)[0]!.grams;
    expect(Math.abs((grams * otherProtein.per100g.protein) / 100 - (200 * chicken.per100g.protein) / 100)).toBeLessThan(otherProtein.per100g.protein / 20 + 0.5);
    await expect(db.asUser(wa, (c) => c.query("update meal_swap set food_id = $1", [rice.id]))).rejects.toThrow();

    // a new version keeps the swap where the meal hasn't changed
    expect((await mp.saveMealDraft(rhys, ids.a!, plan({ note: "v2" }))).ok).toBe(true);
    expect(await mp.publishMealPlan(rhys, ids.a!)).toMatchObject({ ok: true, version: 2 });
    const v2 = await mp.myMealPlan(wa);
    expect(v2.plan?.version).toBe(2);
    expect(Object.values(v2.swaps)).toEqual([{ foodId: otherProtein.id, grams }]);
    expect((await mp.setMealSwap(wa, v2.plan!.body.days[0]!.meals[0]!.id, 0, null)).ok).toBe(true);
    expect((await mp.myMealPlan(wa)).swaps).toEqual({});

    // throwing away a draft leaves the live plan alone
    expect((await mp.saveMealDraft(rhys, ids.a!, { days: [] })).ok).toBe(true);
    expect((await mp.discardMealDraft(rhys, ids.a!)).ok).toBe(true);
    expect((await mp.coachMealPlan(rhys, ids.a!))!.draft).toBeNull();
    expect((await mp.myMealPlan(wa)).plan?.version).toBe(2);
  });

  it("sends Rhys's reminders by the rules: once, on time, never in quiet hours or to paused clients", async () => {
    const rem = await import("../live/reminders");
    const A = await who(jars.a);
    const B = await who(jars.b);

    // Rhys's words are checked: no weights or pressure on a lock screen
    const autos = await rem.coachAutomationsLive(rhys);
    const bad = autos.map((x) => (x.id === "checkin_day" ? { ...x, body: "Log your weight: 80kg!!" } : x));
    expect((await rem.saveAutomations(rhys, bad)).ok).toBe(false);
    expect((await rem.saveAutomations(rhys, "nonsense")).ok).toBe(false);
    const good = autos.map((x) => (x.id === "session_morning" ? { ...x, time: "07:45" } : x));
    expect(await rem.saveAutomations(rhys, good)).toEqual({ ok: true });
    expect((await rem.coachAutomationsLive(rhys)).find((x) => x.id === "session_morning")?.time).toBe("07:45");
    // clients can read what they get, but not change it
    expect((await rem.myReminders(A)).autos.find((x) => x.id === "session_morning")?.time).toBe("07:45");
    await expect(db.asUser(A, (c) => c.query("update automation set title = 'x'"))).resolves.toMatchObject({ rowCount: 0 });

    // a client can't switch off check-in day, whatever they send
    expect(await rem.saveMyPrefs(A, { off: ["checkin_day", "habits_evening", "made_up"], quiet: { from: "22:00", to: "07:00" }, trainingDays: [1, 3, 5, 9] })).toEqual({ ok: true });
    const pa = (await rem.myReminders(A)).prefs;
    expect(pa.off).toEqual(["habits_evening"]);
    expect(pa.trainingDays).toEqual([1, 3, 5]);
    expect((await rem.saveMyPrefs(A, { off: [], quiet: { from: "25:00", to: "07:00" }, trainingDays: [] })).ok).toBe(false);

    // only real push services, and a browser's endpoint belongs to whoever signed in last
    expect((await rem.savePushSubscription(A, { endpoint: "https://evil.example/push/1", keys: { p256dh: "BAAA", auth: "AAAA" } })).ok).toBe(false);
    const ep = "https://fcm.googleapis.com/fcm/send/shared-phone";
    expect((await rem.savePushSubscription(B, { endpoint: ep, keys: { p256dh: "BBBB", auth: "bbbb" } })).ok).toBe(true);
    expect((await rem.savePushSubscription(A, { endpoint: ep, keys: { p256dh: "AAAA", auth: "aaaa" } })).ok).toBe(true);
    expect((await rem.myReminders(B)).devices).toBe(0);
    expect((await rem.myReminders(A)).devices).toBe(1);
    // Rhys can tell it's on, but can't read the keys
    expect(await db.asUser(rhys, (c) => db.all(c, "select * from push_subscription"))).toEqual([]);

    // find a check-in day a few weeks out, at 09:05 London (winter, so London is UTC)
    const tier = (await db.asUser(rhys, (c) => db.one<{ tier_id: string }>(c, "select tier_id from client where id = $1", [ids.a])))!.tier_id;
    const due = (await db.asUser(rhys, (c) => db.one<{ d: number }>(c, "select (body->>'dueDay')::int d from checkin_template_version where tier_id = $1 and status = 'published'", [tier])))!.d;
    let day = "2027-01-04"; // a Monday
    while (((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7) + 1 !== due) day = new Date(Date.parse(`${day}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    const at = (hhmm: string) => new Date(`${day}T${hhmm}:00Z`);

    process.env.VAPID_PUBLIC_KEY = "BTestPublicKey"; process.env.VAPID_PRIVATE_KEY = "test-private"; process.env.VAPID_SUBJECT = "mailto:rhys@example.test";
    try {
      // before its time: nothing. Bo's quiet hours cover the morning, so Bo gets nothing either.
      expect(await rem.saveMyPrefs(B, { off: [], quiet: { from: "06:00", to: "12:00" }, trainingDays: [] })).toEqual({ ok: true });
      expect((await rem.tickCoach(rhys, at("08:59"))).sent).toBe(0);
      pushed.length = 0;
      const r1 = await rem.tickCoach(rhys, at("09:05"));
      expect(r1.sent).toBe(1);
      expect(pushed).toHaveLength(1);
      expect(pushed[0]!.endpoint).toBe(ep);
      expect(pushed[0]!.payload.title).toBe("Check-in day");
      expect(pushed[0]!.payload.url).toBe("/app/check-in");
      expect(JSON.stringify(pushed[0]!.payload)).not.toMatch(/\bkg\b|weigh \d/);
      // a tick that runs twice sends once
      expect((await rem.tickCoach(rhys, at("09:10"))).sent).toBe(0);
      expect(pushed).toHaveLength(1);
      // too late to be useful: a tick after hours of downtime doesn't send the 09:00 one
      expect((await rem.tickCoach(rhys, at("13:00"))).sent).toBe(0);
      const listA = (await rem.myReminders(A)).sent;
      expect(listA.map((x) => x.title)).toContain("Check-in day");
      expect(listA[0]!.channel).toBe("push");
      expect((await rem.myReminders(B)).sent.map((x) => x.title)).not.toContain("Check-in day");
      expect(await rem.unreadCount(A)).toBeGreaterThan(0);
      await rem.markAllRead(A);
      expect(await rem.unreadCount(A)).toBe(0);

      // paused clients get nothing on a schedule
      await coach.updateClient(rhys, ids.a!, { status: "paused" });
      const next = new Date(at("09:05").getTime() + 7 * 86_400_000);
      expect((await rem.tickCoach(rhys, next)).sent).toBe(0);
      await coach.updateClient(rhys, ids.a!, { status: "active" });

      // something Rhys does reaches the client straight away; a phone that's gone is forgotten
      goneEndpoints.add(ep);
      expect(await rem.notifyEvent(rhys, [ids.a!], "rhys_replied", "checkin:test", {}, at("12:00"))).toBe(1);
      expect(await rem.notifyEvent(rhys, [ids.a!], "rhys_replied", "checkin:test", {}, at("12:00"))).toBe(0);
      // in their quiet hours it only goes in the list
      expect(await rem.notifyEvent(rhys, [ids.a!], "from_rhys", "win:late", {}, at("23:00"))).toBe(1);
      expect((await rem.myReminders(A)).sent.find((x) => x.title === "New from Rhys")?.channel).toBe("inbox");
      expect((await rem.myReminders(A)).devices).toBe(0);
      expect((await rem.myReminders(A)).sent.map((x) => x.title)).toContain("Rhys has replied");
      goneEndpoints.clear();
      // a client can't make Rhys notify someone else, and can't read anyone else's list
      expect(await db.asUser(A, (c) => db.one<{ id: string | null }>(c, "select record_notification($1, 'from_rhys', 'x:1', 't', 'b', 'inbox') id", [ids.b]))).toEqual({ id: null });
      expect(await db.asUser(A, (c) => db.all(c, "select * from notification where client_id = $1", [ids.b]))).toEqual([]);
      await expect(db.asUser(A, (c) => c.query("insert into notification (id, user_id, kind, dedupe_key, title, body, channel) values (gen_random_uuid(), $1, 'x', 'y', 't', 'b', 'inbox')", [A.userId]))).rejects.toThrow();

      // training reminders only on the days they train, never more than planned that week
      const board = await rem.automationBoard(rhys);
      const fa = board.clients.find((c) => c.facts.id === ids.a)!;
      expect(Object.keys(fa.facts.plan).every((d) => [1, 3, 5].includes(((new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7) + 1))).toBe(true);
      // the whole run, as the cron calls it
      const all = await rem.runTick(at("09:30"));
      expect(all.coaches).toBe(1);
    } finally {
      delete process.env.VAPID_PUBLIC_KEY; delete process.env.VAPID_PRIVATE_KEY; delete process.env.VAPID_SUBJECT;
    }
  });

  it("only lets a signed-in client start a passkey, and turns away anything that isn't real", async () => {
    phone(new Map());
    expect((await auth.passkeyRegisterOptions()).ok).toBe(false);
    phone(rhysJar);
    expect((await auth.passkeyRegisterOptions()).ok).toBe(false); // Rhys keeps the authenticator code
    phone(jars.a);
    const o = await auth.passkeyRegisterOptions();
    if (!o.ok) throw new Error(o.error);
    expect(o.options.rp.id).toBe("localhost");
    expect(o.options.authenticatorSelection?.userVerification).toBe("required");
    // the challenge is kept only as a hash
    const raw = await db.asLogin((c) => db.one<{ n: number }>(c, "select count(*)::int n from webauthn_challenge where challenge_hash = $1", [Buffer.from(o.options.challenge, "base64url")]));
    expect(raw?.n).toBe(0);
    const fake = { id: "AAAAAAAAAAAAAAAAAAAAAA", rawId: "AAAAAAAAAAAAAAAAAAAAAA", type: "public-key", clientExtensionResults: {}, response: { clientDataJSON: Buffer.from(JSON.stringify({ type: "webauthn.create", challenge: o.options.challenge, origin: "http://localhost:3000" })).toString("base64url"), attestationObject: "AAAA" } };
    expect((await auth.passkeyRegisterVerify(fake as never, "x")).ok).toBe(false);
    expect(await auth.myPasskeys()).toEqual([]);
    // signing in with a passkey nobody has fails, and counts towards the limit
    ip = "203.0.113.77";
    phone(new Map());
    const so = await auth.passkeySignInOptions();
    if (!so.ok) throw new Error(so.error);
    expect(so.options.allowCredentials ?? []).toEqual([]); // the phone offers its own; nobody's list is shown
    const r = await auth.passkeySignIn({ id: "nope-nope-nope-nope", rawId: "nope", type: "public-key", clientExtensionResults: {}, response: { clientDataJSON: "", authenticatorData: "", signature: "" } } as never);
    expect(r.ok).toBe(false);
    const fails = await db.asLogin((c) => db.one<{ n: number }>(c, "select count(*)::int n from auth_attempt where bucket like 'ip:%' and at > now() - interval '1 minute'"));
    expect(fails!.n).toBeGreaterThan(0);
    // the app's database role can't see passkeys at all
    await expect(db.asUser(await who(jars.a), (c) => c.query("select * from passkey"))).rejects.toThrow();
    ip = "203.0.113.1";
  });

  it("keeps Rhys's clips to Rhys and his clients, and cleans up after replacing or removing one", async () => {
    const clips = await import("../live/clips");
    const ex = (await coach.listExercises(rhys)).find((e) => !e.archived)!;
    const wb = await who(jars.b);
    // a stand-in for ffmpeg: copies the bytes through
    const copy = async (i: string, o: string) => { await copyFile(i, o); };
    const mp4 = new Uint8Array([0, 0, 0, 0x18, ...Buffer.from("ftypisom"), ...new Array(64).fill(7)]);
    const body = (b: Uint8Array) => new Blob([new Uint8Array(b)]).stream();

    expect(await clips.saveClip(rhys, ex.id, body(Buffer.from("definitely not a video file")), copy)).toMatchObject({ ok: false, status: 415 });
    expect((await clips.saveClip(wb, ex.id, body(mp4), copy)).ok).toBe(false);
    expect((await clips.saveClip(rhys, crypto.uuid(), body(mp4), copy)).ok).toBe(false);
    expect((await clips.saveClip(rhys, ex.id, body(mp4), async () => { throw new Error("ffmpeg fell over"); })).ok).toBe(false);

    const first = await clips.saveClip(rhys, ex.id, body(mp4), copy);
    if (!first.ok) throw new Error(first.error);
    expect((await coach.listExercises(wb)).find((e) => e.id === ex.id)?.clip).toBe(`/api/clips/${first.id}`);
    const seen = await clips.findClip(wb, first.id);
    expect(seen?.size).toBe(mp4.length);

    // replacing it retires the old file and row
    const second = await clips.saveClip(rhys, ex.id, body(mp4), copy);
    if (!second.ok) throw new Error(second.error);
    expect(await clips.findClip(wb, first.id)).toBeNull();
    expect(existsSync(seen!.file)).toBe(false);

    // clients can't add or change clips, even straight in SQL
    await expect(db.asUser(wb, (c) => c.query("insert into media (id, coach_id, kind, object_key, content_type, bytes) values ($1, $2, 'exercise_demo', $3, 'video/mp4', 1)", [crypto.uuid(), rhys.userId, "k".repeat(30)]))).rejects.toThrow();
    const changed = await db.asUser(wb, (c) => c.query("update media set deleted_at = now() where id = $1", [second.id]));
    expect(changed.rowCount).toBe(0);
    // and a clip can't be attached to a client's photo row
    await expect(db.asUser(rhys, (c) => c.query("insert into media (id, owner_client_id, coach_id, kind, object_key, content_type, bytes) values ($1, $2, $3, 'exercise_demo', $4, 'video/mp4', 1)", [crypto.uuid(), ids.a, rhys.userId, "j".repeat(30)]))).rejects.toThrow();

    expect((await clips.removeClip(rhys, ex.id)).ok).toBe(true);
    expect(await clips.findClip(rhys, second.id)).toBeNull();
    expect((await coach.listExercises(rhys)).find((e) => e.id === ex.id)?.clip).toBeUndefined();
    expect(readdirSync(path.join(process.env.MEDIA_DIR!, "tmp"))).toEqual([]);

    expect(clips.parseRange("bytes=0-", 100)).toEqual({ start: 0, end: 99 });
    expect(clips.parseRange("bytes=10-19", 100)).toEqual({ start: 10, end: 19 });
    expect(clips.parseRange("bytes=-10", 100)).toEqual({ start: 90, end: 99 });
    expect(clips.parseRange("bytes=200-", 100)).toBe("bad");
    expect(clips.parseRange(null, 100)).toBeNull();
  });

  it("imports a spreadsheet of exercises all or nothing", async () => {
    const { blankExercise } = await import("@/domain/training/exercise-input");
    const lib = await coach.listExercises(rhys);
    const known = lib[0]!;
    const row = (name: string) => ({ ...blankExercise(), name, pattern: "legs" as const });
    // the second row clashes with an existing name, so nothing at all is saved
    const clash = await coach.importExercises(rhys, [row("Sheet squat"), row(known.name)]);
    expect(clash.ok).toBe(false);
    expect((await coach.listExercises(rhys)).some((e) => e.name === "Sheet squat")).toBe(false);
    expect((await coach.importExercises(rhys, [row("Sheet squat"), { ...row("bad"), demoUrl: "http://x.test" }])).ok).toBe(false);
    expect((await coach.importExercises(rhys, [row("Twice"), row("twice")])).ok).toBe(false);

    const ok = await coach.importExercises(rhys, [row("Sheet squat"), row("Sheet lunge"), { ...row(known.name), id: known.id, cues: ["New cue"] }]);
    expect(ok).toEqual({ ok: true, added: 2, updated: 1 });
    const after = await coach.listExercises(rhys);
    expect(after.filter((e) => e.name.startsWith("Sheet "))).toHaveLength(2);
    expect(after.find((e) => e.id === known.id)?.cues).toEqual(["New cue"]);
    // a client can't import
    await expect(coach.importExercises(await who(jars.b), [row("Sneaky")])).resolves.toMatchObject({ ok: false });
  });

  it("tells Rhys about bookings and goal suggestions, tells clients when Rhys cancels or agrees, and lists it all on Today", async () => {
    const rem = await import("../live/reminders");
    const bk = await import("../live/booking");
    const gl = await import("../live/goals");
    const td = await import("../live/today");
    const A = await who(jars.a);
    const B = await who(jars.b);
    const noon = new Date("2027-02-03T12:00:00Z");
    const late = new Date("2027-02-03T23:30:00Z");
    const dayAhead = (n: number) => new Date(Date.parse(`${bk.londonNow().date}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
    const rhysEp = "https://fcm.googleapis.com/fcm/send/rhys-laptop";
    const alexEp = "https://fcm.googleapis.com/fcm/send/alex-again";
    expect((await rem.savePushSubscription(rhys, { endpoint: rhysEp, keys: { p256dh: "RRRR", auth: "rrrr" } })).ok).toBe(true);
    expect((await rem.savePushSubscription(A, { endpoint: alexEp, keys: { p256dh: "AAAA", auth: "aaaa" } })).ok).toBe(true);

    process.env.VAPID_PUBLIC_KEY = "BTestPublicKey"; process.env.VAPID_PRIVATE_KEY = "test-private"; process.env.VAPID_SUBJECT = "mailto:rhys@example.test";
    try {
      // Alex books: Rhys hears once, with a name, the session and the time, nothing else
      const pt = (await bk.myBooking(A)).setup.types[0]!.id;
      const d = dayAhead(10);
      const b = await bk.bookSession(A, pt, d, "11:00");
      if (!b.ok) throw new Error(b.error);
      const note = (await bk.myBookingNote(A, b.id))!;
      expect(note).toEqual({ coachId: rhys.userId, clientId: ids.a, name: "Alex", session: "PT session", when: bk.bookingWhen(d, "11:00") });
      expect(note.when).toMatch(/^\w{3} \d{1,2} \w{3}, 11:00$/);
      expect(await bk.myBookingNote(B, b.id)).toBeNull();
      pushed.length = 0;
      expect(await rem.notifyCoach(note.coachId, note.clientId, { kind: "booked", ...note }, `${b.id}:booked`, noon)).toBe(true);
      expect(await rem.notifyCoach(note.coachId, note.clientId, { kind: "booked", ...note }, `${b.id}:booked`, noon)).toBe(false);
      expect(pushed).toEqual([{ endpoint: rhysEp, payload: expect.objectContaining({ title: "Alex booked PT session", body: `${note.when}.`, url: "/rhys/bookings" }) }]);
      // nobody else's client, and nothing in Rhys's quiet hours but the list
      expect(await rem.notifyCoach(rhys.userId, "00000000-0000-4000-8000-000000000000", { kind: "goal_proposed", name: "X" }, "x", noon)).toBe(false);
      pushed.length = 0;
      expect(await rem.notifyCoach(rhys.userId, ids.a!, { kind: "cancelled", ...note }, `${b.id}:cancelled:test`, late)).toBe(true);
      expect(pushed).toEqual([]);

      // Rhys cancels it: Alex hears which session and when
      const c = await bk.coachCancelBooking(rhys, b.id);
      expect(c).toEqual({ ok: true, note: { ...note, coachId: rhys.userId } });
      expect(await bk.coachCancelBooking(rhys, b.id)).toEqual({ ok: false });
      pushed.length = 0;
      expect(await rem.notifyEvent(rhys, [ids.a!], "booking_cancelled", b.id, { session: note.session, when: note.when }, noon)).toBe(1);
      expect(pushed).toEqual([{ endpoint: alexEp, payload: expect.objectContaining({ title: "Session cancelled", url: "/app/book" }) }]);
      expect(pushed[0]!.payload.body).toContain(`PT session on ${note.when}`);

      // Alex suggests a goal: Rhys hears, it waits on Today, and goes once it's agreed
      const p = await gl.proposeGoal(A, { kind: "event", title: "Holiday", by: dayAhead(60) });
      if (!p.ok) throw new Error(p.error);
      expect(await gl.myCoachAndName(A)).toEqual({ coachId: rhys.userId, name: "Alex" });
      pushed.length = 0;
      expect(await rem.notifyCoach(rhys.userId, ids.a!, { kind: "goal_proposed", name: "Alex" }, p.id, noon)).toBe(true);
      expect(pushed[0]!.payload).toMatchObject({ title: "Alex has suggested a goal", url: "/rhys/goals" });
      expect((await td.todayBoard(rhys)).goals).toEqual([{ id: p.id, clientId: ids.a, name: "Alex", title: "Holiday" }]);
      expect(await gl.agreeGoal(rhys, p.id, "")).toEqual({ ok: true, clientId: ids.a });
      expect((await td.todayBoard(rhys)).goals).toEqual([]);
      pushed.length = 0;
      expect(await rem.notifyEvent(rhys, [ids.a!], "goal_agreed", p.id, {}, noon)).toBe(1);
      expect(pushed[0]!.payload).toMatchObject({ title: "Goal's in", url: "/app/goals" });

      // Rhys can set a date or a turning-up goal as well as a lift; never a weight one
      expect(await gl.setGoal(rhys, ids.a!, { kind: "event", title: "Wedding", by: dayAhead(90) })).toMatchObject({ ok: true });
      expect(await gl.setGoal(rhys, ids.a!, { kind: "event", title: "No date yet" })).toMatchObject({ ok: false });
      expect(await gl.setGoal(rhys, ids.a!, { kind: "other", title: "Lose a stone" })).toMatchObject({ ok: false, error: expect.stringMatching(/roadmap/) });
      const planned = (await gl.myGoals(A)).plannedPerWeek;
      const cons = await gl.setGoal(rhys, ids.a!, { kind: "consistency", title: "Every planned session", perWeek: 7 });
      expect(cons.ok).toBe(planned > 0);
      const mine = await gl.myGoals(A);
      expect(mine.rhys.find((g) => g.title === "Wedding")).toMatchObject({ kind: "event", status: "rhys", by: dayAhead(90) });
      if (planned > 0) expect(mine.rhys.find((g) => g.kind === "consistency")?.perWeek).toBe(Math.min(7, planned));
      expect(JSON.stringify(await gl.myGoals(B))).not.toContain("Wedding");

      // Today lists sessions for today and tomorrow, with names, for Rhys only
      const t = await bk.bookSession(A, pt, dayAhead(1), "21:00");
      if (!t.ok) throw new Error(t.error);
      const board = await td.todayBoard(rhys);
      expect(board.bookings).toEqual([expect.objectContaining({ id: t.id, name: "Alex", session: "PT session", date: dayAhead(1), start: "21:00", minutes: 60 })]);
      expect((await bk.coachCancelBooking(rhys, t.id)).ok).toBe(true);
    } finally {
      delete process.env.VAPID_PUBLIC_KEY; delete process.env.VAPID_PRIVATE_KEY; delete process.env.VAPID_SUBJECT;
    }
  });

  it("works out motivation moments from the client's own logs only", async () => {
    const mo = await import("../live/motivation");
    const wa = await who(jars.a);
    const wb = await who(jars.b);
    const ex = (await client.getWorkoutData(wa, ids.templateA!))!.workout.exercises[0]!.ref.id;
    // a lighter session eight days ago, so today's 70kg × 8 is a record against it
    const sid = crypto.uuid();
    const then = new Date(Date.now() - 8 * 86_400_000).toISOString();
    expect(await client.applyOp(wa, op("session.finish", sid), {
      id: sid, workoutId: ids.templateA!, prescriptionVersion: 2, title: "Upper", status: "finished", startedAt: then, finishedAt: then, notes: "", rev: 1,
      sets: [0, 1].map((i) => ({ id: `${ex}#${i}`, exerciseId: ex, setIndex: i, type: "straight" as const, loadKg: 50, reps: 8, rir: 2, completedAt: then })),
    })).toBe("applied");

    const recs = await mo.myRecords(wa);
    expect(recs.records.latest.find((e) => e.exerciseId === ex)?.record).toMatchObject({ kind: "heaviest", loadKg: 70, previous: 50 });
    const m = await mo.myMotivation(wa);
    expect(m.week.done).toBeLessThanOrEqual(m.week.planned);
    expect(m.weeksOnPlan).toBeGreaterThanOrEqual(0);

    // the finish screen compares against everything before, leaving the session itself out
    const all = await mo.finishContext(wa, null);
    const without = await mo.finishContext(wa, sid);
    expect(all.history.length - without.history.length).toBe(2);
    expect(all.sessionsBefore - without.sessionsBefore).toBe(1);
    expect(without.history.every((x) => x.date !== then.slice(0, 10) || x.loadKg !== 50)).toBe(true);
    expect(await mo.finishContext(wa, "not-a-uuid")).toMatchObject({ sessionsBefore: all.sessionsBefore });

    // check-ins count up from their own rows
    const n = await db.asUser(rhys, (c) => db.one<{ n: number }>(c, "select count(*)::int n from checkin where client_id = $1 and status = 'submitted'", [ids.a]));
    expect(await mo.checkinsSent(wa)).toBe(n!.n);

    // Bo sees none of it
    const aSets = new Set(all.history.map((x) => x.id));
    expect((await mo.finishContext(wb, sid)).history.some((x) => aSets.has(x.id))).toBe(false);
    expect((await mo.myRecords(wb)).records.latest.some((e) => e.exerciseId === ex && e.record.loadKg === 70)).toBe(false);
  });

  it("works out points, levels and badges from logs, and lets Rhys react to a real PR once", async () => {
    const gm = await import("../live/game");
    const rem = await import("../live/reminders");
    const td = await import("../live/today");
    const wa = await who(jars.a);
    const wb = await who(jars.b);
    const noon = new Date("2027-02-03T12:00:00Z");

    // the game, from Alex's own logs: planned sessions, check-ins and habits only
    const g = await gm.myGame(wa);
    expect(g.level.points).toBeGreaterThan(0);
    expect(g.badges.find((b) => b.id === "session-1")?.earnedOn).toBeTruthy();
    expect(g.badges.find((b) => b.id === "pr-1")?.earnedOn).toBeTruthy();
    expect(g.badges.every((b) => b.how.length > 0)).toBe(true);

    // Alex's 70kg PR waits on Rhys's Today, with nothing sent
    const pr = (await gm.recordsForRhys(rhys)).find((r) => r.clientId === ids.a && /^70kg/.test(r.text));
    expect(pr).toMatchObject({ name: "Alex", reaction: null });
    expect((await td.todayBoard(rhys)).records.some((r) => r.clientId === ids.a)).toBe(true);
    const key = { clientId: ids.a, exerciseId: pr!.exerciseId, day: pr!.day };

    // only a real PR, and only Love this or Strong AF
    expect(await gm.reactToRecord(rhys, { ...key, day: "2020-01-06", kind: "fire" })).toMatchObject({ ok: false });
    expect(await gm.reactToRecord(rhys, { ...key, kind: "thumbs" })).toMatchObject({ ok: false });
    // Bo can't react to anything (and RLS wouldn't let the row in)
    await expect(db.asUser(wb, (c) => c.query("insert into record_reaction (id, client_id, exercise_id, day, kind) values ($1, $2, $3, $4, 'fire')", [crypto.uuid(), ids.b, pr!.exerciseId, pr!.day]))).rejects.toThrow();
    await expect(db.asUser(wa, (c) => c.query("insert into record_reaction (id, client_id, exercise_id, day, kind) values ($1, $2, $3, $4, 'fire')", [crypto.uuid(), ids.a, pr!.exerciseId, pr!.day]))).rejects.toThrow();

    const r = await gm.reactToRecord(rhys, { ...key, kind: "fire" });
    expect(r).toMatchObject({ ok: true, fresh: true, reaction: "Love this" });
    // a second tap changes nothing and sends nothing
    expect(await gm.reactToRecord(rhys, { ...key, kind: "strong_af" })).toMatchObject({ ok: true, fresh: false });
    if (!r.ok) throw new Error(r.error);

    // the client hears it from Rhys once: record_notification dedupes on the key
    pushed.length = 0;
    expect(await rem.notifyEvent(rhys, [ids.a!], "rhys_reacted", r.ref, { reaction: r.reaction }, noon)).toBe(1);
    expect(await rem.notifyEvent(rhys, [ids.a!], "rhys_reacted", r.ref, { reaction: r.reaction }, noon)).toBe(0);
    const sent = await db.asUser(wa, (c) => db.all<{ title: string; body: string }>(c, "select title, body from notification where kind = 'rhys_reacted'"));
    expect(sent).toEqual([{ title: "Love this from Rhys", body: "Rhys has seen your new PR." }]);

    // Alex sees the reaction; Bo sees no reactions and none of Alex's notifications
    expect(await gm.myReactions(wa)).toEqual({ [`${key.exerciseId}:${key.day}`]: "fire" });
    expect(await gm.myReactions(wb)).toEqual({});
    expect(await db.asUser(wb, (c) => db.all(c, "select 1 from record_reaction"))).toEqual([]);
    expect(await db.asUser(wb, (c) => db.all(c, "select 1 from notification where kind = 'rhys_reacted'"))).toEqual([]);
    // Rhys's Today shows it as sent
    expect((await gm.recordsForRhys(rhys)).find((x) => x.clientId === ids.a && x.exerciseId === key.exerciseId && x.day === key.day)?.reaction).toBe("fire");

    // Bo's game is Bo's own: none of Alex's records count
    const gb = await gm.myGame(wb);
    expect(gb.level.points).toBeLessThan(g.level.points);
  });

  it("works out then vs now, plate talk and last month's Wrapped from Alex's own sets, and Bo gets none of it", async () => {
    const hk = await import("../live/hooks");
    const { londonDate } = await import("../env");
    const { lastMonth } = await import("@/domain/engagement/hooks");
    const wa = await who(jars.a);
    const wb = await who(jars.b);
    const today = londonDate();
    const day = (n: number) => new Date(Date.parse(`${today}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
    const lm = lastMonth(today);
    const inLast = new Date(Date.parse(`${lm.from}T12:00:00Z`) + 9 * 86_400_000).toISOString().slice(0, 10);
    // a barbell lift Alex hasn't done yet, so nothing else gets mixed in
    const used = new Set((await client.getWorkoutData(wa, ids.templateA!))!.workout.exercises.map((e) => e.ref.id));
    const bar = (await coach.listExercises(rhys)).find((e) => !e.archived && !used.has(e.id) && e.loading === "bilateral_total" && /barbell|squat rack/i.test(`${e.equipment} ${e.name}`))!;
    expect(bar).toBeTruthy();
    const at = (d: string) => `${d}T10:00:00.000Z`;
    const log = async (d: string, loadKg: number) => {
      const sid = crypto.uuid();
      const snap = {
        id: sid, workoutId: ids.templateA!, prescriptionVersion: 2, title: "Lower", status: "finished" as const, startedAt: at(d), finishedAt: at(d), notes: "", rev: 1,
        sets: [0, 1].map((i) => ({ id: `${bar.id}#${i}`, exerciseId: bar.id, setIndex: i, type: "straight" as const, loadKg, reps: 8, rir: 2, completedAt: at(d) })),
      };
      expect(await client.applyOp(wa, op("session.finish", sid), snap)).toBe("applied");
    };
    // Alex joined this month, so there's no last month to wrap yet
    expect(await hk.myWrapped(wa)).toBeNull();
    await db.asUser(rhys, (c) => c.query("update client set started_on = $1 where id = $2", [day(-120), ids.a]));
    await log(day(-84), 60);
    await log(inLast, 80);
    await log(day(-2), 100);

    const h = await hk.myProgressHooks(wa);
    const tn = h.thenNow.find((x) => x.exerciseId === bar.id);
    expect(tn).toMatchObject({ then: { loadKg: 60, reps: 8 }, now: { loadKg: 100, reps: 8 } });
    expect(h.plates.find((p) => p.exerciseId === bar.id)?.text).toBe(`That's a 20kg plate each side on ${bar.name} since you started.`);
    const w = await hk.myWrapped(wa);
    expect(w?.month).toBe(lm.month);
    expect(w?.cards.map((c) => c.kind)).toContain("prs");
    expect(JSON.stringify(w)).not.toMatch(/volume|bodyweight|kcal/i);

    // Bo sees none of Alex's lifts: everything is read through RLS as Bo
    const hb = await hk.myProgressHooks(wb);
    expect(hb.thenNow.some((x) => x.exerciseId === bar.id)).toBe(false);
    expect(hb.plates.some((x) => x.exerciseId === bar.id)).toBe(false);
    expect(JSON.stringify(await hk.myWrapped(wb))).not.toContain(bar.name);
    await db.asUser(rhys, (c) => c.query("update client set started_on = current_date where id = $1", [ids.a]));
  });

  it("brings clients across from a spreadsheet, all or none, with weights only for people who haven't joined", async () => {
    const { londonDate } = await import("../env");
    const today = londonDate();
    const tier = (await db.asUser(rhys, (c) => db.one<{ id: string }>(c, "select id from coaching_tier where archived_at is null order by sort limit 1")))?.id ?? null;
    const row = (n: string, e: string) => ({ name: n, email: e, tierId: tier, startedOn: "2026-01-05", dob: "1990-04-01", startKg: 90.5, currentKg: 85.2 });

    // one bad row stops the lot
    const existing = await db.asUser(rhys, (c) => db.one<{ email: string }>(c, "select email from client where id = $1", [ids.a]));
    const again = await coach.importClients(rhys, [row("Kit Lane", "kit.lane@example.test"), row("Same Email", existing!.email)]);
    expect(again.ok).toBe(false);
    expect(await db.asUser(rhys, (c) => db.one(c, "select 1 from client where email = 'kit.lane@example.test'"))).toBeNull();

    expect((await coach.importClients(rhys, [{ ...row("Kit Lane", "kit@example.test"), currentKg: 13 }])).ok).toBe(false);
    const r = await coach.importClients(rhys, [row("Kit Lane", "Kit.Lane@example.test"), { ...row("Mo Reyes", "mo.reyes@example.test"), startKg: null, startedOn: null, tierId: null }]);
    expect(r).toEqual({ ok: true, added: 2, weights: 3 });
    const kit = await db.asUser(rhys, (c) => db.one<{ id: string; status: string; started: string; dob: string; user_id: string | null }>(c,
      "select id, status::text status, to_char(started_on, 'YYYY-MM-DD') started, to_char(date_of_birth, 'YYYY-MM-DD') dob, user_id, preferred_name, full_name from client where email = 'kit.lane@example.test'"));
    // called Kit in the app; the full name from the sheet is kept
    expect(kit).toMatchObject({ status: "invited", started: "2026-01-05", dob: "1990-04-01", user_id: null, preferred_name: "Kit", full_name: "Kit Lane" });
    const w = await db.asUser(rhys, (c) => db.all<{ d: string; kg: string }>(c, "select to_char(day, 'YYYY-MM-DD') d, weight_kg::text kg from body_metric where client_id = $1 order by day", [kit!.id]));
    expect(w).toEqual([{ d: "2026-01-05", kg: "90.50" }, { d: today, kg: "85.20" }]);

    // import_weight is coach only, for a client who hasn't joined, and never over a logged day
    const A = await who(jars.a);
    expect((await db.asUser(rhys, (c) => db.one<{ ok: boolean }>(c, "select import_weight($1, '2026-02-01'::date, 80) ok", [ids.a])))?.ok).toBe(false);
    expect((await db.asUser(A, (c) => db.one<{ ok: boolean }>(c, "select import_weight($1, '2026-02-01'::date, 80) ok", [kit!.id])))?.ok).toBe(false);
    expect((await db.asUser(rhys, (c) => db.one<{ ok: boolean }>(c, "select import_weight($1, $2::date, 70) ok", [kit!.id, today])))?.ok).toBe(false);
    expect((await db.asUser(rhys, (c) => db.one<{ ok: boolean }>(c, "select import_weight($1, '2030-01-01'::date, 70) ok", [kit!.id])))?.ok).toBe(false);
    await expect(db.asUser(rhys, (c) => c.query("insert into body_metric (client_id, day, weight_kg) values ($1, '2026-03-01', 80)", [kit!.id]))).rejects.toThrow();
    // the client never sees someone else's import
    expect(await db.asUser(A, (c) => db.one(c, "select 1 from client where id = $1", [kit!.id]))).toBeNull();
    await db.asUser(rhys, (c) => c.query("update client set status = 'archived', archived_at = now() where email in ('kit.lane@example.test', 'mo.reyes@example.test')"));
  });

  it("lets Rhys take away, reword and add check-in questions for one client, and keeps what was asked with each check-in", async () => {
    const q = await import("../live/questions");
    const A = await who(jars.a);
    const B = await who(jars.b);
    const cq = (await q.clientQuestions(rhys, ids.a!))!;
    const form = cq.checkin.form!;
    const tierQs = form.sections.flatMap((s) => s.questions);
    const hide = tierQs.find((x) => x.required && !x.prefillFrom)!;
    const reword = tierQs.find((x) => x.kind === "scale" && x.id !== hide.id)!;
    expect(cq.checkin.tweak).toEqual({ hidden: [], extra: null, edits: {} });

    // refused: a question that isn't on the tier, changing a question's kind, an extra with a tier question's id, a client saving one
    expect(await q.saveTweak(rhys, ids.a!, "checkin", { hidden: ["nope"], extra: null })).toMatchObject({ ok: false });
    expect(await q.saveTweak(rhys, ids.a!, "checkin", { hidden: [], extra: null, edits: { [reword.id]: { kind: "text" } } })).toMatchObject({ ok: false });
    expect(await q.saveTweak(rhys, ids.a!, "checkin", { hidden: [], extra: null, edits: { nope: { label: "x" } } })).toMatchObject({ ok: false });
    expect(await q.saveTweak(rhys, ids.a!, "checkin", { hidden: [], extra: null, edits: { [reword.id]: { label: " " } } })).toMatchObject({ ok: false });
    expect(await q.saveTweak(rhys, ids.a!, "checkin", { hidden: [], extra: { id: "x", title: "More", questions: [{ id: reword.id, kind: "text", label: "Clash", required: false }] } })).toMatchObject({ ok: false });
    expect(await q.saveTweak(B, ids.a!, "checkin", { hidden: [], extra: null })).toMatchObject({ ok: false });

    const extra = { id: "x_alex", title: "", questions: [{ id: "q_job", kind: "text" as const, label: "How's the new job?", required: true }] };
    expect(await q.saveTweak(rhys, ids.a!, "checkin", { hidden: [hide.id], extra, edits: { [reword.id]: { label: "Energy at work" } } })).toEqual({ ok: true });
    expect((await q.clientQuestions(rhys, ids.a!))!.checkin.tweak).toEqual({ hidden: [hide.id], extra: { ...extra, title: "A few more" }, edits: { [reword.id]: { label: "Energy at work" } } });

    // Alex gets one normal check-in: the hidden (required) one isn't asked, the reworded one reads as Rhys wrote it for them, theirs is at the end
    const ctxA = (await client.getCheckinContext(A))!;
    const askedA = ctxA.plan.body.sections.flatMap((s) => s.questions);
    expect(askedA.map((x) => x.id)).not.toContain(hide.id);
    expect(askedA.at(-1)).toMatchObject({ id: "q_job", label: "How's the new job?" });
    expect(askedA.find((x) => x.id === reword.id)).toMatchObject({ kind: reword.kind, label: "Energy at work", required: reword.required });
    expect(ctxA.plan.body.sections.at(-1)!.title).toBe("A few more");
    // Bo gets the tier's check-in, with no trace of Alex's
    const ctxB = (await client.getCheckinContext(B))!;
    expect(ctxB.plan.body).toEqual(form);
    expect(JSON.stringify(ctxB)).not.toMatch(/new job|Energy at work/);
    // at the SQL level: Alex reads only their own row and can't change it; Bo reads nothing and can't make one
    expect((await db.asUser(A, (c) => db.all(c, "select * from client_checkin_tweak"))).length).toBe(1);
    expect((await db.asUser(B, (c) => db.all(c, "select * from client_checkin_tweak"))).length).toBe(0);
    expect((await db.asUser(A, (c) => c.query("update client_checkin_tweak set hidden = '{}' where client_id = $1", [ids.a]))).rowCount).toBe(0);
    await expect(db.asUser(B, (c) => c.query("insert into client_checkin_tweak (client_id) values ($1)", [ids.b]))).rejects.toThrow();

    // what's kept is checked against Alex's form: no answer to the hidden one, nothing made up, nothing that doesn't fit
    const cid = crypto.uuid();
    const { checkinDueDates } = await import("@/domain/coaching/plans");
    const { londonDate: londonToday } = await import("../env");
    // Alex has sent this week's already: the other week a check-in sent today can be for
    const otherWeek = checkinDueDates(londonToday(), ctxA.plan.body.dueDay).find((d) => d !== ctxA.dueOn)!;
    const answers = { [hide.id]: "should go", q_job: "Busy but good", [reword.id]: 6, junk: "x" };
    expect(await client.applyOp(A, op("checkin.submit", `checkin:${cid}`, { id: cid, formId: ctxA.plan.versionId, dueOn: otherWeek, answers, media: [], asked: askedA.map((x) => x.id) }), undefined)).toBe("applied");
    const row = await db.asUser(rhys, (c) => db.one<{ answers: Record<string, unknown> }>(c, "select answers from checkin where id = $1", [cid]));
    expect(row?.answers).toEqual({ q_job: "Busy but good", [reword.id]: 6 });
    // Rhys can't touch what was asked
    await expect(db.asUser(rhys, (c) => c.query("update checkin set tweak = null where id = $1", [cid]))).rejects.toThrow();

    // Rhys puts it all back afterwards: the sent check-in still reads against what Alex was asked
    expect(await q.saveTweak(rhys, ids.a!, "checkin", { hidden: [], extra: null, edits: {} })).toEqual({ ok: true });
    const sent = (await coach.listCheckins(rhys, { clientId: ids.a! })).find((x) => x.id === cid)!;
    const readAs = sent.template.sections.flatMap((s) => s.questions);
    expect(readAs.map((x) => x.id)).toEqual(askedA.map((x) => x.id));
    expect(readAs.find((x) => x.id === reword.id)?.label).toBe("Energy at work");
    expect(readAs.at(-1)?.label).toBe("How's the new job?");
    // and Alex's next one is the tier's again
    expect((await client.getCheckinContext(A))!.plan.body).toEqual(form);
  });

  it("keeps the Initial Q&A between each client and Rhys, and asks again when Rhys says", async () => {
    const q = await import("../live/questions");
    const rem = await import("../live/reminders");
    const A = await who(jars.a);
    const B = await who(jars.b);
    expect((await q.myIntake(A)).status).toBe("none");
    expect(await q.askIntake(rhys, ids.a!)).toMatchObject({ ok: false });
    const body = {
      title: "Before we start",
      sections: [{ id: "s1", title: "You", questions: [
        { id: "goal", kind: "text" as const, label: "What do you want from coaching?", required: true },
        { id: "train", kind: "choice" as const, label: "How often do you train now?", options: ["Not at all", "Once or twice a week", "Three or more"], required: false },
      ] }],
    };
    expect(await q.publishIntake(rhys)).toMatchObject({ ok: false });
    expect((await q.saveIntakeDraft(rhys, { ...body, sections: [{ ...body.sections[0]!, questions: [{ id: "x", kind: "photo", label: "x", required: false }] }] })).ok).toBe(false);
    expect((await q.saveIntakeDraft(rhys, body)).ok).toBe(true);
    // a draft never reaches a client, and a client can't write one
    expect((await q.myIntake(A)).status).toBe("none");
    expect(await q.saveIntakeDraft(A, body)).toMatchObject({ ok: false });
    await expect(db.asUser(A, (c) => c.query("insert into intake_version (id, coach_id, version, status, body) values ($1, $2, 99, 'draft', '{}')", [crypto.uuid(), rhys.userId]))).rejects.toThrow();
    expect(await q.publishIntake(rhys)).toEqual({ ok: true, version: 1 });
    expect((await q.loadIntake(rhys))).toMatchObject({ published: { version: 1 }, draft: null, askOnJoin: false, answered: 0 });

    // Alex and Bo were here before Rhys switched asking on, so they aren't asked
    expect((await q.myIntake(A)).status).toBe("not_asked");
    expect(await q.intakePending(A)).toBe(false);
    expect(await q.saveMyIntake(A, { goal: "x" }, false)).toMatchObject({ ok: false });
    // switched on: someone Rhys adds afterwards is asked when they join; the old hands still aren't
    expect((await q.setAskOnJoin(rhys, true)).ok).toBe(true);
    expect((await q.loadIntake(rhys)).askOnJoin).toBe(true);
    const dee = await coach.createClient(rhys, { name: "Dee", email: "dee@example.test", tierId: null });
    if (!dee.ok) throw new Error(dee.error);
    expect((await q.clientQuestions(rhys, dee.id))!.intake.status).toBe("todo");
    expect((await q.myIntake(A)).status).toBe("not_asked");

    // Rhys asks Alex, with one question reworded, one taken away and one just for Alex
    expect(await q.saveTweak(rhys, ids.a!, "intake", {
      hidden: ["train"], edits: { goal: { label: "What do you want from the next 12 weeks?" } },
      extra: { id: "xi", title: "For you", questions: [{ id: "knee", kind: "text", label: "How's the knee?", required: false }] },
    })).toEqual({ ok: true });
    expect((await q.askIntake(rhys, ids.a!)).ok).toBe(true);
    expect(await q.intakePending(A)).toBe(true);
    expect(await q.intakePending(B)).toBe(false);
    const mine = await q.myIntake(A);
    expect(mine.form!.sections.flatMap((s) => s.questions.map((x) => [x.id, x.label]))).toEqual([["goal", "What do you want from the next 12 weeks?"], ["knee", "How's the knee?"]]);
    expect(JSON.stringify(await q.myIntake(B))).not.toMatch(/knee|12 weeks/);

    // part-way, then sent; the required one is needed and the hidden one is dropped
    expect(await q.saveMyIntake(A, { knee: "Better" }, false)).toEqual({ ok: true, sent: false });
    expect((await q.myIntake(A))).toMatchObject({ status: "started", answers: { knee: "Better" } });
    expect((await q.clientQuestions(rhys, ids.a!))!.intake).toMatchObject({ status: "started", sent: null });
    expect(await q.saveMyIntake(A, { knee: "Better" }, true)).toMatchObject({ ok: false });
    expect(await q.saveMyIntake(A, { goal: "Get strong", knee: "Better", train: "Three or more" }, true)).toEqual({ ok: true, sent: true });
    expect(await q.intakePending(A)).toBe(false);
    const seen = (await q.clientQuestions(rhys, ids.a!))!.intake;
    expect(seen).toMatchObject({ status: "done", sent: { answers: { goal: "Get strong", knee: "Better" }, version: 1, current: true } });
    expect(seen.sent!.form.sections.flatMap((s) => s.questions.map((x) => x.label))).toEqual(["What do you want from the next 12 weeks?", "How's the knee?"]);

    // only Alex and Rhys can read it; Alex can't reopen it, Rhys can't write answers
    expect((await db.asUser(B, (c) => db.all(c, "select * from intake_answer where client_id = $1", [ids.a]))).length).toBe(0);
    await expect(db.asUser(B, (c) => c.query("insert into intake_answer (client_id, draft) values ($1, '{}')", [ids.a]))).rejects.toThrow();
    await db.asUser(A, (c) => c.query("update intake_answer set reopened_at = now() + interval '1 day' where client_id = $1", [ids.a]));
    expect((await q.myIntake(A)).status).toBe("done");
    await db.asUser(rhys, (c) => c.query(`update intake_answer set answers = '{"goal":"made up"}' where client_id = $1`, [ids.a]));
    expect((await q.clientQuestions(rhys, ids.a!))!.intake.sent!.answers.goal).toBe("Get strong");

    // Rhys hears that it's in, never what it says
    expect(await rem.notifyCoach(rhys.userId, ids.a!, { kind: "intake_answered", name: "Alex" }, "first", new Date("2027-02-03T12:00:00Z"))).toBe(true);
    const n = await db.asLogin((c) => db.one<{ title: string; body: string }>(c, "select title, body from notification where dedupe_key = $1", [`coach_intake_answered:${ids.a}:first`]));
    expect(n).toEqual({ title: "Alex has answered your questions", body: "Their answers are on their page." });

    // Ask again: it's back on Alex's Today with the last answers filled in; Rhys keeps the sent ones until new ones come
    expect((await q.askIntake(rhys, ids.a!)).ok).toBe(true);
    expect(await q.intakePending(A)).toBe(true);
    expect(await q.myIntake(A)).toMatchObject({ status: "todo", answers: { goal: "Get strong", knee: "Better" } });
    expect((await q.clientQuestions(rhys, ids.a!))!.intake).toMatchObject({ status: "todo", sent: { answers: { goal: "Get strong" } } });
    expect(await q.saveMyIntake(A, { goal: "Get stronger", knee: "Fine now" }, true)).toEqual({ ok: true, sent: true });
    expect((await q.clientQuestions(rhys, ids.a!))!.intake.sent!.answers).toEqual({ goal: "Get stronger", knee: "Fine now" });
  });

  it("lets Rhys hide, change and add habits for one client, and copy changes to tiers and other clients", async () => {
    const q = await import("../live/questions");
    const cp = await import("@/domain/coaching/copy-plans");
    const A = await who(jars.a);
    const B = await who(jars.b);
    const aTier = (await db.asUser(rhys, (c) => db.one<{ tier_id: string }>(c, "select tier_id from client where id = $1", [ids.a])))!.tier_id;
    const tierList = (await q.clientQuestions(rhys, ids.a!))!.habits.list!;
    const ids0 = tierList.map((h) => h.id);
    expect(ids0).toEqual(expect.arrayContaining(["h_weigh", "h_steps", "h_protein"]));
    const knee = { id: "h_x_knee", label: "Knee rehab", detail: "10 minutes", kind: "tick" as const, days: [] };

    // refused: a habit that isn't on the tier, a kind change, a target of 0, a client saving one
    expect(await q.saveHabitTweak(rhys, ids.a!, { hidden: ["nope"], extra: [], edits: {} })).toMatchObject({ ok: false });
    expect(await q.saveHabitTweak(rhys, ids.a!, { hidden: [], extra: [], edits: { h_steps: { kind: "tick" } } })).toMatchObject({ ok: false });
    expect(await q.saveHabitTweak(rhys, ids.a!, { hidden: [], extra: [], edits: { h_steps: { target: 0 } } })).toMatchObject({ ok: false });
    expect(await q.saveHabitTweak(A, ids.a!, { hidden: [], extra: [knee], edits: {} })).toMatchObject({ ok: false });
    expect(await q.saveHabitTweak(rhys, ids.a!, { hidden: ["h_protein"], extra: [knee], edits: { h_steps: { target: 6000 } } })).toEqual({ ok: true });

    // Alex's Today has one normal list with the changes in; ticking Alex's own habit works, for Bo it doesn't
    const today = await client.getToday(A);
    const shown = today.habits.map((h) => h.def);
    expect(shown.map((h) => h.id)).not.toContain("h_protein");
    expect(shown.find((h) => h.id === "h_steps")?.target).toBe(6000);
    expect(shown.at(-1)).toMatchObject({ id: "h_x_knee", label: "Knee rehab" });
    expect((await client.setHabit(A, "h_x_knee", true, null)).ok).toBe(true);
    expect((await client.setHabit(B, "h_x_knee", true, null)).ok).toBe(false);
    expect(JSON.stringify(await client.getToday(B))).not.toMatch(/Knee rehab/);
    // at the SQL level: Alex reads only their own row and can't change it; Bo reads nothing and can't make one
    expect((await db.asUser(A, (c) => db.all(c, "select * from client_habit_tweak"))).length).toBe(1);
    expect((await db.asUser(B, (c) => db.all(c, "select * from client_habit_tweak"))).length).toBe(0);
    expect((await db.asUser(A, (c) => c.query("update client_habit_tweak set hidden = '{}' where client_id = $1", [ids.a]))).rowCount).toBe(0);
    await expect(db.asUser(B, (c) => c.query("insert into client_habit_tweak (client_id) values ($1)", [ids.b]))).rejects.toThrow();

    // copying Alex's changes to other clients: previewed first, then all or none
    const { setup } = await coach.loadSetup(rhys);
    const other = setup.tiers.find((t) => t.id !== aTier && (setup.plans[t.id]!.habits.published?.body ?? []).some((h) => h.id === "h_creatine") && !ids0.includes("h_creatine"))!;
    const gus = await coach.createClient(rhys, { name: "Gus", email: "gus@example.test", tierId: aTier });
    const fin = await coach.createClient(rhys, { name: "Fin", email: "fin@example.test", tierId: other.id });
    if (!gus.ok || !fin.ok) throw new Error("clients");
    expect(await q.applyToClients(rhys, ids.a!, [ids.a], false)).toMatchObject({ ok: false });
    expect(await q.applyToClients(B, ids.a!, [gus.id], true)).toMatchObject({ ok: false });
    const pv = await q.applyToClients(rhys, ids.a!, [gus.id, fin.id], false);
    if (!pv.ok) throw new Error(pv.error);
    // Fin's tier has no protein habit, so hiding it doesn't apply to Fin; the steps target does
    expect(pv.rows.find((r) => r.id === fin.id)).toMatchObject({ dropped: 1, replaces: false, problem: null });
    expect(pv.rows.find((r) => r.id === gus.id)).toMatchObject({ dropped: 0, replaces: false, problem: null });
    expect((await db.asUser(rhys, (c) => db.all(c, "select 1 from client_habit_tweak where client_id = any($1)", [[gus.id, fin.id]]))).length).toBe(0);
    // an extra that clashes with Fin's tier stops everyone, Gus included
    const creatine = { ...knee, id: "h_creatine", label: "Creatine" };
    expect(await q.saveHabitTweak(rhys, ids.a!, { hidden: ["h_protein"], extra: [knee, creatine], edits: { h_steps: { target: 6000 } } })).toEqual({ ok: true });
    const refused = await q.applyToClients(rhys, ids.a!, [gus.id, fin.id], true);
    expect(refused).toMatchObject({ ok: false });
    expect(!refused.ok && refused.error).toMatch(/^Nothing's changed\. Fin:/);
    expect((await db.asUser(rhys, (c) => db.all(c, "select 1 from client_habit_tweak where client_id = any($1)", [[gus.id, fin.id]]))).length).toBe(0);
    expect(await q.applyToClients(rhys, ids.a!, [gus.id], true)).toMatchObject({ ok: true });
    expect((await q.clientQuestions(rhys, gus.id))!.habits.tweak).toEqual({ hidden: ["h_protein"], extra: [knee, creatine], edits: { h_steps: { target: 6000 } } });

    // copying a tier's habits to another tier makes a draft only: nobody's list changes until it's published
    expect(await q.saveHabitTweak(rhys, ids.a!, { hidden: ["h_protein"], extra: [knee], edits: { h_steps: { target: 6000 } } })).toEqual({ ok: true });
    const before = setup.plans[aTier]!.habits.published!;
    const copied = cp.copyToTiers(setup, "habits", other.id, [aTier]);
    expect((await coach.saveSetup(rhys, copied)).ok).toBe(true);
    const drafted = (await coach.loadSetup(rhys)).setup.plans[aTier]!.habits;
    expect(drafted.published).toEqual(before);
    expect(drafted.draft).toEqual(setup.plans[other.id]!.habits.published!.body);
    expect((await client.getToday(A)).habits.map((h) => h.def.id)).toContain("h_x_knee");
    expect((await client.getToday(A)).habits.map((h) => h.def.id)).not.toContain("h_creatine");
    // Alex's hidden habit isn't on the copy, so Rhys is told one client has changes that won't apply
    expect(await q.staleTweakCount(rhys, "habits", [aTier], drafted.draft)).toBe(2); // Alex and Gus
    expect(await q.staleTweakCount(B, "habits", [aTier], drafted.draft)).toBe(0);
    // published: that hidden id is dropped quietly, the changed target and the extra stay
    const live = cp.publishTiers((await coach.loadSetup(rhys)).setup, "habits", [aTier], new Date().toISOString());
    expect(live.published).toEqual([aTier]);
    expect((await coach.saveSetup(rhys, live.setup)).ok).toBe(true);
    expect((await q.clientQuestions(rhys, ids.a!))!.habits.tweak).toEqual({ hidden: [], extra: [knee], edits: { h_steps: { target: 6000 } } });
    expect(await db.asUser(rhys, (c) => db.one<{ hidden: string[] }>(c, "select hidden from client_habit_tweak where client_id = $1", [ids.a]))).toEqual({ hidden: [] });

    // put things back for the tests after this one
    const back = (await coach.loadSetup(rhys)).setup;
    back.plans[aTier]!.habits = { ...back.plans[aTier]!.habits, draft: before.body };
    expect((await coach.saveSetup(rhys, cp.publishTiers(back, "habits", [aTier], new Date().toISOString()).setup)).ok).toBe(true);
    expect(await q.saveHabitTweak(rhys, ids.a!, { hidden: [], extra: [], edits: {} })).toEqual({ ok: true });
  });

  it("lets Rhys ask for proof, and only uses what a client has said yes to", async () => {
    const pf = await import("../live/proof");
    const rem = await import("../live/reminders");
    const A = await who(jars.a);
    const B = await who(jars.b);

    // a real PR: a lighter session five days ago, a heavier set today
    const wd = (await client.getWorkoutData(A, ids.templateA!))!;
    const ex = wd.workout.exercises[0]!.ref.id;
    const ago = new Date(Date.now() - 5 * 86_400_000).toISOString();
    const now = new Date().toISOString();
    const sess = (at: string, kg: number) => ({ id: crypto.uuid(), workoutId: ids.templateA!, prescriptionVersion: 1, title: "Upper", status: "finished" as const, startedAt: at, finishedAt: at, notes: "", rev: 1,
      sets: [{ id: `${ex}#w`, exerciseId: ex, setIndex: 0, type: "warmup" as const, loadKg: kg + 100, reps: 1, completedAt: at }, { id: `${ex}#0`, exerciseId: ex, setIndex: 1, type: "straight" as const, loadKg: kg, reps: 8, completedAt: at }] });
    for (const s of [sess(ago, 50), sess(now, 120)]) expect(await client.applyOp(A, op("session.finish", s.id), s)).toBe("applied");
    let board = await pf.proofBoard(rhys);
    const pr = board.wins.find((w) => w.clientId === ids.a && w.kind === "pr" && w.big === "120kg × 8");
    expect(pr).toBeDefined();
    // the warm-up at 220kg was never a win
    expect(JSON.stringify(board.wins)).not.toContain("220kg");
    expect(board.suggestions.some((s) => s.clientId === ids.a && s.ask === "testimonial" && s.milestone.kind === "pr")).toBe(true);

    // only Rhys asks, and a new ask never carries an answer
    await expect(db.asUser(A, (c) => c.query("insert into proof_ask (id, coach_id, client_id, kind, source_key) values ($1, $2, $3, 'testimonial', 'x')", [crypto.uuid(), rhys.userId, ids.a]))).rejects.toThrow();
    const sneaky = crypto.uuid();
    await db.asUser(rhys, (c) => c.query("insert into proof_ask (id, coach_id, client_id, kind, source_key, answered_at, quote, use) values ($1, $2, $3, 'testimonial', 'manual:sneaky', now(), 'Made up', 'first_name')", [sneaky, rhys.userId, ids.a]));
    expect(await db.asUser(rhys, (c) => db.one(c, "select 1 from proof_usable where id = $1", [sneaky]))).toBeNull();
    expect(await db.asUser(rhys, (c) => db.one(c, "select quote, use, answered_at from proof_ask where id = $1", [sneaky]))).toEqual({ quote: null, use: null, answered_at: null });
    // and Rhys can't answer for them
    await expect(db.asUser(rhys, (c) => c.query("update proof_ask set use = 'first_name', quote = 'x' where id = $1", [sneaky]))).resolves.toMatchObject({ rowCount: 0 });
    // a win can't be bodyweight, food or volume, even written straight into Postgres
    await expect(db.asUser(rhys, (c) => c.query("insert into proof_ask (id, coach_id, client_id, kind, source_key, win) values ($1, $2, $3, 'win', 'w:x', $4)",
      [crypto.uuid(), rhys.userId, ids.a, JSON.stringify({ kind: "pr", title: "Bodyweight", big: "-4kg", detail: "", text: "" })]))).rejects.toThrow();
    await expect(db.asUser(rhys, (c) => c.query("insert into proof_ask (id, coach_id, client_id, kind, source_key, win) values ($1, $2, $3, 'win', 'w:y', $4)",
      [crypto.uuid(), rhys.userId, ids.a, JSON.stringify({ kind: "volume", title: "Squat", big: "12,000kg", detail: "", text: "" })]))).rejects.toThrow();
    // clear the hand-made one so Rhys's real ask below is the open one (answered as "just for Rhys")
    expect((await pf.answerAsk(A, sneaky, { quote: "Fine", use: "private" })).ok).toBe(true);

    // Rhys asks Alex for a few words; once at a time
    const t = await pf.askFor(rhys, ids.a!, "testimonial", "manual");
    if (!t.ok) throw new Error(t.error);
    expect((await pf.askFor(rhys, ids.a!, "testimonial", "manual")).ok).toBe(false);
    expect((await pf.askFor(rhys, ids.a!, "testimonial", `testimonial:${ids.b}:weeks:12`)).ok).toBe(false);
    // Alex hears in fixed words; nothing about what was asked
    expect(await rem.notifyEvent(rhys, [ids.a!], "rhys_asks", t.id)).toBe(1);
    const note = await db.asUser(A, (c) => db.one<{ title: string; body: string }>(c, "select title, body from notification where kind = 'rhys_asks' order by sent_at desc limit 1"));
    expect(note).toEqual({ title: "Rhys has a quick ask", body: "Have a look when you've a minute. It's on your Today screen." });

    // Bo can't see or answer Alex's asks
    expect(await pf.myAsks(B)).toEqual([]);
    expect(await pf.openAskCount(B)).toBe(0);
    expect(await db.asUser(B, (c) => db.one<{ n: number }>(c, "select count(*)::int n from proof_ask where client_id = $1", [ids.a]))).toEqual({ n: 0 });
    expect((await pf.answerAsk(B, t.id, { quote: "Not mine", use: "first_name" })).ok).toBe(false);
    expect((await db.asUser(B, (c) => c.query("update proof_ask set use = 'first_name', quote = 'x' where id = $1", [t.id]))).rowCount).toBe(0);
    expect(await pf.openAskCount(A)).toBe(1);

    // nothing usable until a yes
    board = await pf.proofBoard(rhys);
    expect(board.asks.find((a) => a.id === t.id)).toMatchObject({ status: "asked", usable: null });
    expect((await pf.answerAsk(A, t.id, { quote: "", use: "first_name" })).ok).toBe(false);
    expect((await pf.answerAsk(A, t.id, { quote: "Stronger than ever.", stars: 9, use: "first_name" })).ok).toBe(false);
    const ans = await pf.answerAsk(A, t.id, { quote: "Stronger than ever, and I actually enjoy training now.", stars: 5, use: "private" });
    expect(ans).toEqual({ ok: true, coachId: rhys.userId, name: "Alex" });
    expect((await pf.answerAsk(A, t.id, { quote: "Again", use: "first_name" })).ok).toBe(false);
    board = await pf.proofBoard(rhys);
    expect(board.asks.find((a) => a.id === t.id)).toMatchObject({ status: "no", usable: null, quote: "Stronger than ever, and I actually enjoy training now.", stars: 5 });
    // the words are fixed once sent; only what Rhys can use changes
    await expect(db.asUser(A, (c) => c.query("update proof_ask set quote = 'changed' where id = $1", [t.id]))).rejects.toThrow();
    expect((await pf.changeUse(A, t.id, "no")).ok).toBe(false); // not a choice for words
    expect(await pf.changeUse(A, t.id, "first_name")).toMatchObject({ ok: true, changed: true });
    board = await pf.proofBoard(rhys);
    const yes = board.asks.find((a) => a.id === t.id)!;
    expect(yes.status).toBe("yes");
    expect(yes.usable?.who).toBe("Alex");
    expect(yes.usable?.caption).toContain("Stronger than ever");
    expect(yes.usable?.story.who).toBe("Alex");
    // Rhys hears that they answered, never what they said
    expect(await rem.notifyCoach(rhys.userId, ids.a!, { kind: "proof_answered", name: "Alex" }, `${t.id}:answered`)).toBe(true);
    const rn = await db.asUser(rhys, (c) => db.one<{ title: string; body: string }>(c, "select title, body from notification where kind = 'coach_proof' order by sent_at desc limit 1"));
    expect(rn).toEqual({ title: "Alex has answered your ask", body: "It's on Proof." });

    // taking it back hides it straight away
    expect((await pf.changeUse(A, t.id, "private")).ok).toBe(true);
    expect(await db.asUser(rhys, (c) => db.one(c, "select 1 from proof_usable where id = $1", [t.id]))).toBeNull();
    board = await pf.proofBoard(rhys);
    expect(board.asks.find((a) => a.id === t.id)).toMatchObject({ status: "withdrawn", usable: null });
    // every change is kept as consent, with a version, against the ask
    const consent = await db.asUser(A, (c) => db.all<{ granted: boolean; detail: string; version: string }>(c,
      "select granted, detail, version from consent where kind = 'testimonial_use' and ref = $1 order by recorded_at, detail", [t.id]));
    expect(consent.map((x) => [x.detail, x.granted])).toEqual([["private", false], ["first_name", true], ["private", false]]);
    expect(consent.every((x) => x.version === "proof-v1")).toBe(true);

    // asking to use the PR: the client sees the real set, and a made-up win is turned away
    expect((await pf.askToUseWin(rhys, ids.a!, "pr:not-a-real-set")).ok).toBe(false);
    const w = await pf.askToUseWin(rhys, ids.a!, pr!.key);
    if (!w.ok) throw new Error(w.error);
    expect((await pf.askToUseWin(rhys, ids.a!, pr!.key)).ok).toBe(false);
    const mine = await pf.myAsks(A);
    expect(mine.find((a) => a.id === w.id)?.win).toMatchObject({ kind: "pr", big: "120kg × 8" });
    expect((await pf.answerAsk(A, w.id, { use: "private" })).ok).toBe(false); // not a choice for a win
    expect((await pf.answerAsk(A, w.id, { use: "anonymous" })).ok).toBe(true);
    board = await pf.proofBoard(rhys);
    const usedWin = board.asks.find((a) => a.id === w.id)!;
    expect(usedWin.usable).toMatchObject({ who: null, story: { who: "A client", big: "120kg × 8" } });
    expect(usedWin.usable!.caption).not.toContain("Alex");
    expect(board.wins.find((x) => x.key === pr!.key)?.ask).toEqual({ id: w.id, status: "yes" });

    // the review link: https on a Google domain, saved by Rhys, and the ask carries it
    expect((await pf.saveReviewLink(rhys, "http://g.page/r/abc/review")).ok).toBe(false);
    expect((await pf.askFor(rhys, ids.a!, "review", "manual")).ok).toBe(false);
    expect((await pf.saveReviewLink(rhys, "https://g.page/r/abc/review")).ok).toBe(true);
    await expect(db.asUser(rhys, (c) => c.query("update proof_setting set review_url = 'https://evil.example/x'"))).rejects.toThrow();
    const r = await pf.askFor(rhys, ids.a!, "review", "manual");
    if (!r.ok) throw new Error(r.error);
    expect((await pf.myAsks(A)).find((a) => a.id === r.id)?.reviewUrl).toBe("https://g.page/r/abc/review");
    expect(await pf.answerAsk(A, r.id, {})).toMatchObject({ ok: true });
    expect((await pf.myAsks(A)).find((a) => a.id === r.id)?.status).toBe("seen");

    // a dismissed suggestion is stored for Rhys's own client only
    expect((await pf.dismissSuggestion(rhys, `testimonial:${ids.a}:weeks:12`)).ok).toBe(true);
    expect((await pf.dismissSuggestion(rhys, `testimonial:${crypto.uuid()}:weeks:12`)).ok).toBe(false);
    expect((await pf.dismissSuggestion(rhys, "nonsense")).ok).toBe(false);
    // Undo on "Not now": only Rhys, only his own dismissal, then it's hidden again for the rest
    expect((await pf.undismissSuggestion(A, `testimonial:${ids.a}:weeks:12`)).ok).toBe(false);
    expect((await pf.undismissSuggestion(rhys, `testimonial:${ids.a}:weeks:12`)).ok).toBe(true);
    expect((await pf.undismissSuggestion(rhys, `testimonial:${ids.a}:weeks:12`)).ok).toBe(false);
    expect((await pf.dismissSuggestion(rhys, `testimonial:${ids.a}:weeks:12`)).ok).toBe(true);
    await expect(db.asUser(A, (c) => c.query("insert into proof_dismissed (coach_id, client_id, key) values ($1, $2, 'x')", [rhys.userId, ids.a]))).rejects.toThrow();
    // clients never read Rhys's settings or dismissals
    expect(await db.asUser(A, (c) => db.all(c, "select * from proof_setting"))).toEqual([]);
    expect(await db.asUser(A, (c) => db.all(c, "select * from proof_dismissed"))).toEqual([]);
    // nobody deletes an ask
    expect((await db.asUser(rhys, (c) => c.query("delete from proof_ask where id = $1", [t.id]))).rowCount).toBe(0);
    expect((await db.asUser(A, (c) => c.query("delete from proof_ask where id = $1", [t.id]))).rowCount).toBe(0);
  });

  it("puts a win in Team wins only by the owner's choice, never says whose, and takes it off when they say", async () => {
    const pf = await import("../live/proof");
    const tw = await import("../live/team");
    const A = await who(jars.a);
    const B = await who(jars.b);
    expect(await tw.teamFeed(B)).toEqual([]);
    const pr = (await tw.myWins(A)).wins.find((w) => w.win.kind === "pr" && w.win.big === "120kg × 8")!;
    expect(pr).toMatchObject({ canAdd: true, team: null, caption: expect.stringContaining("New PB") });
    expect(pr.story.who).toBe("Alex");

    // Rhys can post only a win Alex said yes to, and it goes in with no numbers
    const asks = (await pf.proofBoard(rhys)).asks;
    const winAsk = asks.find((a) => a.clientId === ids.a && a.kind === "win" && a.status === "yes")!;
    const words = asks.find((a) => a.clientId === ids.a && a.kind === "testimonial")!;
    expect((await tw.postTeamWin(rhys, words.id)).ok).toBe(false);
    await expect(db.asUser(rhys, (c) => c.query("insert into team_win (id, coach_id, client_id, source_key, kind, win, won_on, posted_by, ask_id) values ($1, $2, $3, 'x', 'pr', $4, current_date, 'coach', $5)",
      [crypto.uuid(), rhys.userId, ids.a, JSON.stringify({ kind: "pr", title: "Squat", big: "1kg × 1", detail: "", date: "2026-01-01", text: "" }), words.id]))).rejects.toThrow();
    const posted = await tw.postTeamWin(rhys, winAsk.id);
    if (!posted.ok) throw new Error(posted.error);
    expect((await tw.postTeamWin(rhys, winAsk.id)).ok).toBe(false);

    // Bo sees it with no name, no client id and no load
    let feed = await tw.teamFeed(B);
    expect(feed).toHaveLength(1);
    expect(feed[0]).toMatchObject({ mine: false, numbers: null, line: expect.stringMatching(/^A client hit an? .+ PB today$/) });
    const raw = await db.asUser(B, (c) => db.all<Record<string, unknown>>(c, "select * from team_feed()"));
    expect(Object.keys(raw[0]!).sort()).toEqual(["from_numbers", "id", "kind", "mine", "numbers", "title", "won_on"]);
    expect(JSON.stringify(raw)).not.toMatch(new RegExp(`${ids.a}|Alex|(?<![0-9a-f.:-])120(?![0-9a-f-])`, "i"));
    expect(await db.asUser(B, (c) => db.all(c, "select * from team_win"))).toEqual([]);
    expect((await tw.teamFeed(A))[0]?.mine).toBe(true);
    // nobody outside the clients gets the list
    expect(await db.asUser(rhys, (c) => db.all(c, "select * from team_feed()"))).toEqual([]);

    // taking back Rhys's use of the win takes it off Team wins at once
    expect((await pf.changeUse(A, winAsk.id, "no")).ok).toBe(true);
    expect(await tw.teamFeed(B)).toEqual([]);
    expect((await tw.postTeamWin(rhys, winAsk.id)).ok).toBe(false);

    // only the owner adds their own win; Bo can't add Alex's, by key or by SQL
    expect((await tw.addMyWin(B, pr.key, false)).ok).toBe(false);
    await expect(db.asUser(B, (c) => c.query("insert into team_win (id, coach_id, client_id, source_key, kind, win, won_on, posted_by) values ($1, $2, $3, 'y', 'pr', $4, current_date, 'client')",
      [crypto.uuid(), rhys.userId, ids.a, JSON.stringify({ kind: "pr", title: "Squat", big: "1kg × 1", detail: "", date: "2026-01-01", text: "" })]))).rejects.toThrow();
    // and nothing about bodyweight or food goes in, even straight into Postgres
    await expect(db.asUser(A, (c) => c.query("insert into team_win (id, coach_id, client_id, source_key, kind, win, won_on, posted_by) values ($1, $2, $3, 'z', 'pr', $4, current_date, 'client')",
      [crypto.uuid(), rhys.userId, ids.a, JSON.stringify({ kind: "pr", title: "Bodyweight", big: "-3kg", detail: "", date: "2026-01-01", text: "" })]))).rejects.toThrow();

    // Alex puts it back themselves, then shows the numbers
    expect((await tw.addMyWin(A, pr.key, false)).ok).toBe(true);
    feed = await tw.teamFeed(B);
    expect(feed.map((f) => f.numbers)).toEqual([null]);
    const mine = (await tw.myWins(A)).wins.find((w) => w.key === pr.key)!;
    expect(mine.team).toMatchObject({ on: true, numbers: false });
    expect((await tw.changeMyTeamWin(A, mine.team!.id, { numbers: true })).ok).toBe(true);
    expect((await tw.teamFeed(B))[0]?.numbers).toBe("120kg × 8");
    expect((await tw.changeMyTeamWin(B, mine.team!.id, { on: false })).ok).toBe(false);
    expect((await db.asUser(B, (c) => c.query("update team_win set withdrawn_at = now() where id = $1", [mine.team!.id]))).rowCount).toBe(0);

    // Rhys can hide it (and only hide it)
    await expect(db.asUser(rhys, (c) => c.query("update team_win set show_numbers = false where id = $1", [mine.team!.id]))).rejects.toThrow();
    await expect(db.asUser(rhys, (c) => c.query("update team_win set withdrawn_at = now() where id = $1", [mine.team!.id]))).rejects.toThrow();
    expect((await tw.hideTeamWin(rhys, mine.team!.id, true)).ok).toBe(true);
    expect(await tw.teamFeed(B)).toEqual([]);
    expect((await tw.coachTeamWins(rhys)).items.find((x) => x.id === mine.team!.id)).toMatchObject({ hidden: true, name: "Alex" });
    await expect(db.asUser(A, (c) => c.query("update team_win set hidden_at = null where id = $1", [mine.team!.id]))).rejects.toThrow();
    expect((await tw.hideTeamWin(rhys, mine.team!.id, false)).ok).toBe(true);
    expect(await tw.teamFeed(B)).toHaveLength(1);

    // Alex takes it off
    expect((await tw.changeMyTeamWin(A, mine.team!.id, { on: false })).ok).toBe(true);
    expect(await tw.teamFeed(B)).toEqual([]);
    expect(await tw.teamFeed(A)).toEqual([]);
    const consent = await db.asUser(A, (c) => db.all<{ detail: string; granted: boolean; version: string }>(c,
      "select detail, granted, version from consent where kind = 'team_wins' order by recorded_at, detail"));
    expect(consent.map((x) => [x.detail, x.granted])).toEqual([["off", false], ["no_numbers", true], ["with_numbers", true], ["off", false]]);
    expect(consent.every((x) => x.version === "team-v1")).toBe(true);
    // nobody deletes
    expect((await db.asUser(A, (c) => c.query("delete from team_win"))).rowCount).toBe(0);
    expect((await db.asUser(rhys, (c) => c.query("delete from team_win"))).rowCount).toBe(0);

    // Lifting Lab: a WhatsApp group invite link only; clients can open it and read nothing else of Rhys's
    expect((await tw.saveLiftingLabLink(rhys, "https://wa.me/447700900000")).ok).toBe(false);
    expect((await tw.saveLiftingLabLink(rhys, "https://chat.whatsapp.com/AbCdEf123456")).ok).toBe(true);
    await expect(db.asUser(rhys, (c) => c.query("update proof_setting set lifting_lab_url = 'https://evil.example/x'"))).rejects.toThrow();
    expect((await tw.myWins(B)).liftingLab).toBe("https://chat.whatsapp.com/AbCdEf123456");
    expect(await db.asUser(B, (c) => db.all(c, "select * from proof_setting"))).toEqual([]);
  });

  it("gives a template to clients all or none, as drafts or published, and flags who's been changed since", async () => {
    const tpl = await import("../live/templates");
    const vol = await import("../live/volume");
    const { workingSet } = await import("@/domain/coaching/programme");
    const { lineSignature } = await import("@/domain/coaching/templates");
    const lib = (await coach.listExercises(rhys)).filter((e) => !e.archived);
    const body = (reps: number) => ({
      name: "Hybrid – 4 day", timeFit: { allowed: ["superset", "fewer_sets"] as ("superset" | "fewer_sets")[], minMinutes: 30 },
      workouts: [{ title: "Full body", exercises: [
        { exerciseId: lib[0]!.id, sets: [{ type: "warmup" as const, repsMin: 10, repsMax: 10 }, workingSet(reps, reps + 2), workingSet(reps, reps + 2)] },
        { exerciseId: lib[1]!.id, sets: [workingSet(), workingSet()] },
      ] }],
    });
    const A = await who(jars.a);
    const B = await who(jars.b);

    const made = await tpl.createTemplate(rhys, "programme", { name: "Hybrid – 4 day", note: "For the runners" });
    if (!made.ok) throw new Error(made.error);
    const id = made.id;
    // only library exercises, and saving the same thing twice is still the same version
    expect((await tpl.saveProgrammeTemplate(rhys, id, { ...body(8), workouts: [{ title: "X", exercises: [{ exerciseId: crypto.uuid(), sets: [workingSet()] }] }] }, true)).ok).toBe(false);
    expect(await tpl.saveProgrammeTemplate(rhys, id, body(8), true)).toEqual({ ok: true, version: 1 });
    expect(await tpl.saveProgrammeTemplate(rhys, id, body(8), true)).toEqual({ ok: true, version: 1, unchanged: true });

    // a client can't read a template, or see one through the server
    expect(await db.asUser(A, (c) => db.one<{ n: number }>(c, "select count(*)::int n from programme_template"))).toEqual({ n: 0 });
    expect(await db.asUser(A, (c) => db.one<{ n: number }>(c, "select count(*)::int n from programme_template_version"))).toEqual({ n: 0 });
    expect(await tpl.getTemplate({ userId: A.userId, role: "client" }, "programme", id)).toBeNull();
    await expect(db.asUser(A, (c) => c.query("update programme_template set name = 'Mine'"))).resolves.toMatchObject({ rowCount: 0 });

    const sigs = async (cids: string[]) => {
      const page = (await tpl.getTemplate(rhys, "programme", id))!;
      return { page, expect: Object.fromEntries(cids.map((cid) => [cid, lineSignature(page.lines.find((l) => l.clientId === cid)!)])) };
    };
    let { page, expect: seen } = await sigs([ids.a!, ids.b!]);
    expect(page.lines.find((l) => l.clientId === ids.a)).toMatchObject({ kind: "replace", editedSince: false, hasDraft: false });

    // all or none: a client who isn't Rhys's (another coach's) stops the lot, through RLS
    const otherCoach = crypto.uuid(), otherClient = crypto.uuid();
    await db.asLogin(async (c) => {
      await c.query("insert into app_user (id, email, name, role) values ($1, 'other.coach@example.test', 'Other', 'coach')", [otherCoach]);
      await c.query("insert into coach (user_id) values ($1)", [otherCoach]);
      await c.query("insert into client (id, coach_id, preferred_name, email, status) values ($1, $2, 'Not Rhys''s', 'theirs@example.test', 'invited')", [otherClient, otherCoach]);
    });
    const beforeA = await coach.loadProgramme(rhys, ids.a!);
    const refused = await tpl.applyTemplate(rhys, { kind: "programme", templateId: id, version: 1, clientIds: [ids.a!, otherClient], mode: "publish", expect: { ...seen, [otherClient]: "new:-:-:-" } });
    expect(refused.ok).toBe(false);
    const afterA = await coach.loadProgramme(rhys, ids.a!);
    expect(afterA.published?.version).toBe(beforeA.published?.version);
    expect(afterA.draft).toBeNull();
    // a preview that's out of date, or a version that's moved on, is refused too
    expect((await tpl.applyTemplate(rhys, { kind: "programme", templateId: id, version: 1, clientIds: [ids.a!], mode: "publish", expect: { [ids.a!]: "new:-:-:-" } })).ok).toBe(false);
    expect((await tpl.applyTemplate(rhys, { kind: "programme", templateId: id, version: 2, clientIds: [ids.a!], mode: "publish", expect: seen })).ok).toBe(false);

    // drafts: nothing changes for the clients until Rhys publishes
    const titles = async (w: typeof A) => (await client.getToday(w)).workouts.map((x) => x.title);
    const [was, wasB] = [await titles(A), await titles(B)];
    const drafted = await tpl.applyTemplate(rhys, { kind: "programme", templateId: id, version: 1, clientIds: [ids.a!, ids.b!], mode: "draft", expect: seen });
    expect(drafted).toMatchObject({ ok: true, published: [], drafted: [ids.a, ids.b] });
    expect(await titles(A)).toEqual(was);
    expect(await titles(B)).toEqual(wasB);
    expect((await coach.loadProgramme(rhys, ids.a!)).draft?.workouts[0]!.title).toBe("Full body");
    expect((await tpl.programmeOrigin(rhys, ids.a!))?.draft?.source).toMatchObject({ templateId: id, version: 1 });

    ({ page, expect: seen } = await sigs([ids.a!, ids.b!]));
    expect(page.lines.find((l) => l.clientId === ids.a)).toMatchObject({ kind: "replace", hasDraft: true });
    expect(page.summary.usage).toMatchObject({ usedBy: 0, drafts: 2 });
    const pub = await tpl.applyTemplate(rhys, { kind: "programme", templateId: id, version: 1, clientIds: [ids.a!, ids.b!], mode: "publish", expect: seen });
    expect(pub).toMatchObject({ ok: true, published: [ids.a, ids.b], skipped: 0 });
    expect(await titles(A)).toEqual(["Full body"]);
    expect((await tpl.programmeOrigin(rhys, ids.a!))?.published).toMatchObject({ source: { templateId: id, templateName: "Hybrid – 4 day", version: 1 }, edited: false });
    // the old versions are still there
    const versions = await db.asUser(rhys, (c) => db.all<{ status: string }>(c, "select v.status::text status from programme_version v where v.client_id = $1 order by v.version", [ids.a]));
    expect(versions.at(-1)?.status).toBe("published");
    expect(versions.filter((v) => v.status === "superseded").length).toBeGreaterThan(0);

    // "Update them": v2 is out, and Alex's was changed by hand since
    expect(await tpl.saveProgrammeTemplate(rhys, id, body(10), true)).toEqual({ ok: true, version: 2 });
    const hand = (await coach.loadProgramme(rhys, ids.a!)).published!.body;
    hand.workouts[0]!.exercises[1]!.sets.push(workingSet());
    expect((await coach.saveProgramme(rhys, ids.a!, hand, true)).ok).toBe(true);
    ({ page, expect: seen } = await sigs([ids.a!, ids.b!]));
    expect(page.lines.find((l) => l.clientId === ids.a)).toMatchObject({ kind: "update", onVersion: 1, editedSince: true });
    expect(page.lines.find((l) => l.clientId === ids.b)).toMatchObject({ kind: "update", onVersion: 1, editedSince: false });
    expect(page.summary.usage).toMatchObject({ usedBy: 2, older: 2, edited: 1 });
    expect((await tpl.programmeOrigin(rhys, ids.a!))?.published).toMatchObject({ source: { version: 1 }, edited: true, latest: 2 });
    const upd = await tpl.applyTemplate(rhys, { kind: "programme", templateId: id, version: 2, clientIds: [ids.a!, ids.b!], mode: "publish", expect: seen });
    expect(upd.ok).toBe(true);
    ({ page } = await sigs([]));
    expect(page.summary.usage).toMatchObject({ usedBy: 2, older: 0, edited: 0 });
    expect(page.lines.find((l) => l.clientId === ids.a)).toMatchObject({ kind: "same", skip: true });

    // food targets: a draft from a template stays off the client's phone until it's published
    const ft = await tpl.createTemplate(rhys, "targets", { name: "Cut" });
    if (!ft.ok) throw new Error(ft.error);
    const cut = { training: { proteinG: 170, carbsG: 200, fatG: 60, daysPerWeek: 4 }, rest: { proteinG: 170, carbsG: 140, fatG: 60, daysPerWeek: 3 } };
    expect((await tpl.saveTargetTemplate(rhys, ft.id, { ...cut, rest: { ...cut.rest, daysPerWeek: 4 } })).ok).toBe(false);
    expect(await tpl.saveTargetTemplate(rhys, ft.id, cut)).toEqual({ ok: true, version: 2 });
    const tp = (await tpl.getTemplate(rhys, "targets", ft.id))!;
    const tline = tp.lines.find((l) => l.clientId === ids.a)!;
    const liveBefore = await coach.loadTargets(A, ids.a!);
    expect((await tpl.applyTemplate(rhys, { kind: "targets", templateId: ft.id, version: 2, clientIds: [ids.a!], mode: "draft", expect: { [ids.a!]: lineSignature(tline) } })).ok).toBe(true);
    expect(await coach.loadTargets(A, ids.a!)).toEqual(liveBefore);
    expect((await tpl.targetsOrigin(rhys, ids.a!))?.draft?.targets).toEqual(cut);
    expect((await tpl.publishTargetDraft(rhys, ids.a!)).ok).toBe(true);
    expect((await coach.loadTargets(A, ids.a!))?.targets).toEqual(cut);
    expect((await tpl.targetsOrigin(rhys, ids.a!))?.published).toMatchObject({ source: { version: 2 }, edited: false });

    // Rhys's weekly-sets ranges are his to set
    expect((await vol.saveRanges(rhys, { all: { redBelow: 6, greenMin: 10, greenMax: 20, redAbove: 25, mustTrain: false }, muscles: { calves: { redBelow: 4, greenMin: 6, greenMax: 12, redAbove: 16, mustTrain: true } } })).ok).toBe(true);
    expect((await vol.saveRanges(rhys, { all: { redBelow: 12, greenMin: 10, greenMax: 20, redAbove: 25, mustTrain: false }, muscles: {} })).ok).toBe(false);
    expect((await vol.loadRanges(rhys)).muscles.calves).toMatchObject({ greenMax: 12, mustTrain: true });
    expect((await vol.saveRanges({ userId: A.userId, role: "client" }, { all: { redBelow: 1, greenMin: 2, greenMax: 3, redAbove: 4, mustTrain: false }, muscles: {} })).ok).toBe(false);
    // and what Alex logged is counted by the exercise done, by week
    const weeks = await vol.loggedWeeks(rhys, ids.a!);
    expect(weeks.weeks).toHaveLength(4);
    expect(await vol.loggedWeeks({ userId: B.userId, role: "client" }, ids.a!)).toMatchObject({ sets: [] });
  });

  it("keeps Loom replies, At risk, Patterns and Past clients to Rhys and the right client", async () => {
    const rd = await import("../live/radar");
    const wbk = await import("../live/winback");
    const td = await import("../live/today");
    const A = await who(jars.a);
    const B = await who(jars.b);
    const nobody = { userId: crypto.uuid(), role: "coach" as const };
    const su = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await su.connect();
    try {
      /* ---- Loom replies ---- */
      const kb = (await db.asUser(rhys, (c) => db.one<{ id: string }>(c, "select id from checkin where client_id = $1 and status = 'submitted' order by due_on desc limit 1", [ids.b])))!.id;
      const vid = "0281766fa2d04bb788eaf19e65135184";
      for (const bad of [`http://www.loom.com/share/${vid}`, `https://loom.com.evil.com/share/${vid}`, `https://www.loom.com/share/nope`, "https://www.youtube.com/watch?v=abcdefghijk"]) {
        expect(await coach.replyToCheckin(rhys, kb, "", undefined, bad)).toMatchObject({ ok: false, error: expect.stringMatching(/Loom/) });
      }
      expect((await coach.replyToCheckin(rhys, kb, "  ")).ok).toBe(false);
      // a video on its own is a reply; only the embed URL is kept
      expect(await coach.replyToCheckin(rhys, kb, "", undefined, `https://www.loom.com/share/Week-6-${vid}?sid=x`)).toEqual({ ok: true });
      const embed = `https://www.loom.com/embed/${vid}`;
      expect((await client.getToday(B)).reply).toMatchObject({ text: "", extras: { loom: embed } });
      expect((await client.myCheckins(B)).find((x) => x.id === kb)).toMatchObject({ reply: "", extras: { loom: embed } });
      expect((await coach.listCheckins(rhys, { clientId: ids.b! })).find((x) => x.id === kb)?.extras?.loom).toBe(embed);
      // it still counts as replied
      expect((await coach.listCheckins(rhys, { clientId: ids.b!, waitingOnly: true })).map((x) => x.id)).not.toContain(kb);
      // editing the words keeps the video; Alex never sees Bo's
      expect((await coach.replyToCheckin(rhys, kb, "Watch this one.")).ok).toBe(true);
      expect((await client.getToday(B)).reply).toMatchObject({ text: "Watch this one.", extras: { loom: embed } });
      expect(JSON.stringify(await client.myCheckins(A))).not.toContain(vid);
      expect(await db.asUser(A, (c) => db.one(c, "select 1 from checkin where id = $1", [kb]))).toBeNull();
      // Postgres refuses a bad link or an empty reply, whatever the server does; Bo can't write one
      await expect(db.asUser(rhys, (c) => c.query(`update checkin set reply_extras = '{"loom":"https://evil.example/embed/${vid}"}' where id = $1`, [kb]))).rejects.toThrow(/checkin_reply_loom/);
      await expect(db.asUser(rhys, (c) => c.query("update checkin set coach_reply = '', reply_extras = null where id = $1", [kb]))).rejects.toThrow(/checkin_reply_something/);
      await expect(db.asUser(B, (c) => c.query(`update checkin set reply_extras = '{"loom":"${embed}"}' where id = $1`, [kb]))).rejects.toThrow();

      /* ---- At risk ---- */
      // Alex has been with Rhys for two months and hasn't opened the app for ten days
      await su.query("update client set started_on = current_date - 60, created_at = now() - interval '60 days', last_seen_at = now() - interval '10 days' where id = $1", [ids.a]);
      await su.query("update client_invite set used_at = now() - interval '60 days' where client_id = $1 and used_at is not null", [ids.a]);
      const w = await rd.watchBoard(rhys);
      const alex = w.risk.find((r) => r.clientId === ids.a);
      expect(alex?.signals.map((s) => s.id)).toContain("app");
      expect(alex?.signals.find((s) => s.id === "app")?.text).toBe("Hasn't opened the app for 10 days.");
      // Bo joined this week: too soon to judge
      expect(w.risk.find((r) => r.clientId === ids.b)).toBeUndefined();
      // the reads go through RLS: someone who isn't Rhys gets nothing, and a client gets nothing
      expect(await rd.watchBoard(nobody)).toEqual({ risk: [], patterns: [] });
      expect(await rd.watchBoard(A)).toEqual({ risk: [], patterns: [] });
      expect(await db.asUser(nobody, (c) => db.all(c, "select id from client"))).toEqual([]);
      // Today lists them and counts them on the rail
      const board = await td.todayBoard(rhys);
      expect(board.risk.map((r) => r.clientId)).toContain(ids.a);
      expect(td.peopleWhoNeedYou({ checkins: [], goals: [], alerts: [], risk: board.risk })).toBeGreaterThanOrEqual(1);

      // "Spoke to them": off the list for 14 days; only the snooze is stored, and only Rhys sees it
      expect(await rd.snoozeRisk(nobody, ids.a!)).toEqual({ ok: false });
      expect(await rd.snoozeRisk(rhys, ids.a!)).toEqual({ ok: true });
      expect((await rd.watchBoard(rhys)).risk.find((r) => r.clientId === ids.a)).toBeUndefined();
      const snooze = await db.asUser(rhys, (c) => db.all<{ until: string }>(c, "select to_char(until, 'YYYY-MM-DD') until from radar_snooze where client_id = $1", [ids.a]));
      expect(snooze).toHaveLength(1);
      expect(await db.asUser(A, (c) => db.all(c, "select * from radar_snooze"))).toEqual([]);
      await expect(db.asUser(A, (c) => c.query("insert into radar_snooze (client_id, coach_id, until) values ($1, $2, current_date)", [ids.a, rhys.userId]))).rejects.toThrow();
      await expect(db.asUser(A, (c) => c.query("delete from radar_snooze").then((r) => r.rowCount))).resolves.toBe(0);
      // Undo: back on the list at once; nobody else can undo it
      expect(await rd.unsnoozeRisk(nobody, ids.a!)).toEqual({ ok: false });
      expect(await rd.unsnoozeRisk(A, ids.a!)).toEqual({ ok: false });
      expect(await rd.unsnoozeRisk(rhys, ids.a!)).toEqual({ ok: true });
      expect((await rd.watchBoard(rhys)).risk.find((r) => r.clientId === ids.a)).toBeDefined();
      expect(await rd.snoozeRisk(rhys, ids.a!)).toEqual({ ok: true });
      // a client cancelling stamps the time in Postgres; Rhys's cancellations from earlier have it too
      expect((await db.asUser(rhys, (c) => db.one<{ n: number }>(c, "select count(*)::int n from booking where status = 'cancelled' and cancelled_at is null")))?.n).toBe(0);

      /* ---- Patterns ---- */
      expect(await rd.dismissPattern(rhys, ids.a!, "drop:energy")).toEqual({ ok: true });
      expect(await rd.dismissPattern(rhys, ids.a!, "drop:energy; select 1")).toEqual({ ok: false });
      expect(await rd.dismissPattern(nobody, ids.a!, "steps:down")).toEqual({ ok: false });
      // Undo on "Got it"
      expect(await rd.undismissPattern(nobody, ids.a!, "drop:energy")).toEqual({ ok: false });
      expect(await rd.undismissPattern(rhys, ids.a!, "drop:energy; select 1")).toEqual({ ok: false });
      expect(await rd.undismissPattern(rhys, ids.a!, "drop:energy")).toEqual({ ok: true });
      expect(await db.asUser(rhys, (c) => db.all(c, "select 1 from pattern_dismissal where client_id = $1 and pattern_key = 'drop:energy'", [ids.a]))).toEqual([]);
      expect(await rd.dismissPattern(rhys, ids.a!, "drop:energy")).toEqual({ ok: true });
      expect(await db.asUser(A, (c) => db.all(c, "select * from pattern_dismissal"))).toEqual([]);
      expect(await db.asUser(B, (c) => db.all(c, "select * from pattern_dismissal"))).toEqual([]);
      await expect(db.asUser(A, (c) => c.query("insert into pattern_dismissal (client_id, coach_id, pattern_key, until) values ($1, $2, 'steps:down', current_date)", [ids.a, rhys.userId]))).rejects.toThrow();

      /* ---- Past clients ---- */
      const { setup } = await coach.loadSetup(rhys);
      const pat = await coach.createClient(rhys, { name: "Pat Moss", email: "pat.moss@example.test", tierId: setup.tiers[0]!.id });
      if (!pat.ok) throw new Error(pat.error);
      expect((await coach.updateClient(rhys, pat.id, { status: "paused" })).ok).toBe(true);
      expect((await su.query("select paused_at is not null p from client where id = $1", [pat.id])).rows[0].p).toBe(true);
      // paused this week: not yet; paused 40 days ago: on the list
      expect((await wbk.pastClients(rhys)).map((r) => r.name)).not.toContain("Pat Moss");
      await su.query("update client set paused_at = now() - interval '40 days' where id = $1", [pat.id]);
      const list = await wbk.pastClients(rhys);
      expect(list.find((r) => r.clientId === pat.id)).toMatchObject({ why: "paused", wins: [], lastContact: null });
      // the archived ones from the spreadsheet are there too (called by their first names)
      expect(list.map((r) => r.name)).toEqual(expect.arrayContaining(["Kit", "Mo"]));
      expect((await td.todayBoard(rhys)).past).toBe(list.length);

      const kit = list.find((r) => r.name === "Kit")!.clientId;
      const mo = list.find((r) => r.name === "Mo")!.clientId;
      expect((await wbk.markContacted(rhys, kit, "x".repeat(141))).ok).toBe(false);
      expect(await wbk.markContacted(rhys, kit, "Said maybe in January")).toEqual({ ok: true });
      expect(await wbk.hidePast(rhys, mo)).toEqual({ ok: true });
      const after = await wbk.pastClients(rhys);
      expect(after.find((r) => r.clientId === kit)?.lastContact?.note).toBe("Said maybe in January");
      expect(after.find((r) => r.clientId === mo)).toBeUndefined();
      // Undo on "Not now": back on the list; nobody else can do it
      expect(await wbk.unhidePast(nobody, mo)).toEqual({ ok: false });
      expect(await wbk.unhidePast(rhys, mo)).toEqual({ ok: true });
      expect((await wbk.pastClients(rhys)).find((r) => r.clientId === mo)).toBeDefined();
      expect(await wbk.hidePast(rhys, mo)).toEqual({ ok: true });
      // only Rhys: not a client, not anyone else
      expect(await wbk.pastClients(A)).toEqual([]);
      expect(await wbk.pastClients(nobody)).toEqual([]);
      expect(await wbk.markContacted(nobody, kit, "hi")).toMatchObject({ ok: false });
      expect(await db.asUser(A, (c) => db.all(c, "select * from winback_note"))).toEqual([]);
      await expect(db.asUser(A, (c) => c.query("insert into winback_note (client_id, coach_id, note) values ($1, $2, 'x')", [ids.a, rhys.userId]))).rejects.toThrow();
      await db.asUser(rhys, (c) => c.query("update client set status = 'archived', archived_at = now() where id = $1", [pat.id]));
      // rows about Bo, for the sweep below: Bo must never see them
      expect((await rd.snoozeRisk(rhys, ids.b!)).ok).toBe(true);
      expect((await rd.dismissPattern(rhys, ids.b!, "steps:down")).ok).toBe(true);
      expect((await wbk.markContacted(rhys, ids.b!, "Chatted at the gym")).ok).toBe(true);
    } finally {
      await su.end();
    }
  });

  it("moves a booking in one step by the rules, never shows a client whose time is busy, keeps off-plan sessions private, and hashes Rhys's calendar link", async () => {
    const bk = await import("../live/booking");
    const cal = await import("../live/calendar");
    const gl = await import("../live/goals");
    const op = await import("../live/off-plan");
    const cr = await import("../crypto");
    const A = await who(jars.a);
    const B = await who(jars.b);
    const now = bk.londonNow();
    const dayAhead = (n: number) => new Date(Date.parse(`${now.date}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
    const pt = (await bk.myBooking(A)).setup.types[0]!.id; // PT session: 60 min, 1 a week, book 0h ahead, cancel 24h ahead
    const D = dayAhead(15), NEXT = dayAhead(22);
    const at = async (id: string) => (await db.asUser(rhys, (c) => db.one<{ d: string; t: string; status: string }>(c,
      "select to_char((starts_at at time zone 'Europe/London')::date, 'YYYY-MM-DD') d, to_char(starts_at at time zone 'Europe/London', 'HH24:MI') t, status from booking where id = $1", [id])));

    // Alex books; Bo has the afternoon
    const a1 = await bk.bookSession(A, pt, D, "10:00");
    const b1 = await bk.bookSession(B, pt, D, "14:00");
    if (!a1.ok || !b1.ok) throw new Error("couldn't book");

    // the calendar: Bo sees Alex's time as a bare busy range, never a name or an id, and their own as theirs
    const bo = await cal.myCalendar(B);
    expect(bo.setup.bookings.map((x) => x.id)).toEqual([b1.id]);
    expect(bo.setup.blocks).toContainEqual(expect.objectContaining({ date: D, from: "10:00", to: "11:00" }));
    expect(JSON.stringify(bo)).not.toMatch(new RegExp(`${ids.a}|Alex|${a1.id}`));
    expect(bo.weeks).toBe(cal.CALENDAR_WEEKS);
    expect(bo.monday <= now.date).toBe(true);

    // a move is one step: the new time is booked and the old one let go
    const m1 = await cal.moveMyBooking(A, a1.id, D, "12:00");
    expect(m1).toMatchObject({ ok: true, note: { name: "Alex", session: "PT session", to: expect.stringMatching(/^\w{3} 12:00$/) } });
    expect(await at(a1.id)).toEqual({ d: D, t: "12:00", status: "booked" });
    const b2 = await bk.bookSession(B, pt, NEXT, "10:00");
    expect(b2.ok).toBe(true);
    expect((await bk.loadDiary(rhys, D)).setup.bookings.filter((x) => x.date === D).map((x) => x.start).sort()).toEqual(["12:00", "14:00"]);

    // refused, and nothing changes: an overlap, off the grid, the same time, the week's limit, someone else's booking
    expect(await cal.moveMyBooking(A, a1.id, D, "14:00")).toMatchObject({ ok: false, error: expect.stringMatching(/taken/) });
    expect(await cal.moveMyBooking(A, a1.id, D, "14:30")).toMatchObject({ ok: false, error: expect.stringMatching(/isn't one of Rhys's slots/) });
    expect(await cal.moveMyBooking(A, a1.id, D, "12:00")).toMatchObject({ ok: false, error: expect.stringMatching(/already/) });
    const a2 = await bk.bookSession(A, pt, NEXT, "16:00");
    if (!a2.ok) throw new Error(a2.error);
    expect(await cal.moveMyBooking(A, a1.id, NEXT, "18:00")).toMatchObject({ ok: false, error: expect.stringMatching(/your lot for that week/) });
    expect(await cal.moveMyBooking(B, a1.id, D, "16:00")).toMatchObject({ ok: false, error: expect.stringMatching(/Couldn't find/) });
    expect((await db.asUser(B, (c) => db.one<{ r: string }>(c, "select move_booking($1, now() + interval '20 days') r", [a1.id])))?.r).toBe("not_found");
    expect(await at(a1.id)).toEqual({ d: D, t: "12:00", status: "booked" });
    // moving within its own week doesn't trip the limit (it's still one that week)
    expect((await cal.moveMyBooking(A, a2.id, NEXT, "18:00")).ok).toBe(true);
    // a client still can't write a booking row directly
    await expect(db.asUser(A, (c) => c.query("update booking set starts_at = starts_at + interval '1 hour' where id = $1", [a1.id]))).resolves.toMatchObject({ rowCount: 0 });

    // notice: the new time has to be far enough ahead; the old one outside the book-ahead and cancel windows
    const diary = await bk.loadDiary(rhys, now.date);
    const type = diary.setup.types.find((t) => t.id === pt)!;
    expect((await bk.saveTypes(rhys, [{ ...type, noticeHours: 168 }])).ok).toBe(true);
    expect(await cal.moveMyBooking(A, a1.id, dayAhead(3), "10:00")).toMatchObject({ ok: false, error: expect.stringMatching(/too soon/) });
    expect((await bk.saveTypes(rhys, [{ ...type, noticeHours: 0 }])).ok).toBe(true);
    // the next slot a couple of hours off, under the 24-hour cancel window
    const soon = (() => {
      const [h] = now.time.split(":").map(Number);
      const next = h! + 2;
      return next < 6 ? { d: now.date, t: "06:00" } : next <= 21 ? { d: now.date, t: `${String(next).padStart(2, "0")}:00` } : { d: dayAhead(1), t: "06:00" };
    })();
    const near = await bk.bookSession(B, pt, soon.d, soon.t);
    if (!near.ok) throw new Error(near.error);
    expect(await cal.moveMyBooking(B, near.id, dayAhead(30), "10:00")).toMatchObject({ ok: false, error: expect.stringMatching(/too close to move/) });
    expect(await at(near.id)).toEqual({ d: soon.d, t: soon.t, status: "booked" });

    // Rhys moves a booking from his diary; an overlap is refused there too
    expect(await cal.coachMoveBooking(rhys, a1.id, D, "14:00")).toMatchObject({ ok: false, error: expect.stringMatching(/clashes/) });
    expect(await cal.coachMoveBooking(rhys, a1.id, D, "08:00")).toMatchObject({ ok: true, clientId: ids.a, session: "PT session" });
    expect(await at(a1.id)).toEqual({ d: D, t: "08:00", status: "booked" });
    expect(await cal.coachMoveBooking(rhys, a1.id, "2020-01-01", "08:00")).toMatchObject({ ok: false });

    // time off over several days: busy to clients, never the note, and it cancels nothing
    const off = await cal.addTimeOff(rhys, { from: D, until: dayAhead(17), note: "Lanzarote" });
    expect(off).toEqual({ ok: true, clashes: 2 });
    expect(await cal.addTimeOff(rhys, { from: D, until: dayAhead(14) })).toMatchObject({ ok: false });
    expect(await at(a1.id)).toMatchObject({ status: "booked" });
    const boLater = await bk.myBooking(B, 40);
    expect(boLater.setup.blocks).toContainEqual(expect.objectContaining({ date: dayAhead(16), from: "00:00", to: "24:00" }));
    expect(JSON.stringify(boLater)).not.toContain("Lanzarote");
    expect(await bk.bookSession(B, pt, dayAhead(16), "10:00")).toMatchObject({ ok: false, error: expect.stringMatching(/taken/) });
    expect((await bk.loadDiary(rhys, dayAhead(16))).setup.blocks).toContainEqual(expect.objectContaining({ date: dayAhead(16), note: "Lanzarote" }));
    const list = await cal.listTimeOff(rhys);
    const hol = list.find((t) => t.note === "Lanzarote")!;
    expect(hol).toMatchObject({ from: D, until: dayAhead(17), fromTime: null });
    await expect(db.asUser(B, (c) => db.one<{ n: number }>(c, "select count(*)::int n from coach_block"))).resolves.toEqual({ n: 0 });
    await expect(db.asUser(B, (c) => c.query("select coach_block_ranges($1, now(), now() + interval '30 days')", [rhys.userId]))).rejects.toThrow(/permission/);
    expect((await cal.removeTimeOff(rhys, hol.id)).ok).toBe(true);
    expect((await cal.removeTimeOff(B, hol.id)).ok).toBe(false);

    // Rhys's calendar link: a long random token, only its SHA-256 kept, and only the latest works
    expect(await auth.calendarFeedMadeAt(rhys)).toBeNull();
    expect(await auth.newCalendarFeed(B)).toEqual({ ok: false });
    const f1 = await auth.newCalendarFeed(rhys);
    if (!f1.ok) throw new Error("no feed");
    expect(f1.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const row = await db.asLogin((c) => db.one<{ h: Buffer; all: string }>(c, "select token_hash h, f::text all from calendar_feed f where coach_id = $1", [rhys.userId]));
    expect(Buffer.compare(row!.h, cr.sha256(Buffer.from(f1.token, "utf8")))).toBe(0);
    expect(row!.all).not.toContain(f1.token);
    expect(await auth.coachForCalendarToken(f1.token)).toEqual({ userId: rhys.userId, role: "coach" });
    expect(await auth.coachForCalendarToken(f1.token.slice(0, 42) + (f1.token.endsWith("A") ? "B" : "A"))).toBeNull();
    expect(await auth.coachForCalendarToken("short")).toBeNull();
    await expect(db.asUser(B, (c) => c.query("select 1 from calendar_feed"))).rejects.toThrow(/permission/);
    await expect(db.asUser(rhys, (c) => c.query("select 1 from calendar_feed"))).rejects.toThrow(/permission/);
    const f2 = await auth.newCalendarFeed(rhys);
    if (!f2.ok) throw new Error("no feed");
    expect(await auth.coachForCalendarToken(f1.token)).toBeNull();
    expect(await auth.coachForCalendarToken(f2.token)).toEqual({ userId: rhys.userId, role: "coach" });
    const feed = await cal.feedEvents(rhys);
    expect(feed.map((x) => x.first).sort()).toEqual(["Alex", "Alex", "Bo", "Bo", "Bo"]);
    expect(JSON.stringify(feed)).not.toMatch(/@|kg|weight/i);
    await auth.stopCalendarFeed(rhys);
    expect(await auth.coachForCalendarToken(f2.token)).toBeNull();

    // off-plan sessions: the client's own and Rhys's, nobody else's
    const today = (await import("../env")).londonDate();
    expect((await gl.logCardio(A, { date: today, kind: "class", minutes: 45, rpe: 7, label: "Spin", note: "Felt good" })).ok).toBe(true);
    expect((await gl.logCardio(A, { date: today, kind: "gym", minutes: 60 })).ok).toBe(true);
    expect((await gl.logCardio(A, { date: today, kind: "class", minutes: 45, rpe: 11 })).ok).toBe(false);
    await expect(db.asUser(A, (c) => c.query("insert into cardio_entry (id, client_id, day, kind, minutes, rpe) values (gen_random_uuid(), $1, current_date, 'gym', 30, 0)", [ids.a]))).rejects.toThrow();
    const mine = await op.myOffPlan(A);
    expect(mine).toContainEqual(expect.objectContaining({ kind: "class", label: "Spin", rpe: 7, minutes: 45 }));
    expect(mine.find((x) => x.kind === "gym")?.effort).toBeUndefined();
    expect(JSON.stringify(await op.myOffPlan(B))).not.toContain("Spin");
    expect((await db.asUser(B, (c) => db.one<{ n: number }>(c, "select count(*)::int n from cardio_entry where client_id = $1", [ids.a])))?.n).toBe(0);
    const spin = mine.find((x) => x.label === "Spin")!;
    await expect(db.asUser(B, (c) => c.query("update cardio_entry set minutes = 5 where id = $1", [spin.id]))).resolves.toMatchObject({ rowCount: 0 });
    await expect(db.asUser(B, (c) => c.query("insert into cardio_entry (id, client_id, day, kind, minutes) values (gen_random_uuid(), $1, current_date, 'class', 30)", [ids.a]))).rejects.toThrow();
    const rhysView = await op.clientOffPlan(rhys, ids.a!);
    expect(rhysView?.entries.map((x) => x.kind).sort()).toEqual(expect.arrayContaining(["class", "gym"]));
    expect(rhysView?.week.extra).toBeGreaterThanOrEqual(2);
    expect(await op.clientOffPlan(B, ids.a!)).toBeNull();
    // a class or gym session never counts toward Rhys's cardio number
    const { cardioWeek } = await import("@/domain/engagement/cardio");
    expect(cardioWeek(mine.filter((x) => x.kind === "class" || x.kind === "gym"), ids.a!, today, 60)).toMatchObject({ minutes: 0, counted: 0 });

    // tidy up for the tests after
    for (const id of [a1.id, a2.id, b1.id, near.id, ...(b2.ok ? [b2.id] : [])]) await bk.coachCancelBooking(rhys, id);
  });

  it("holds up when lots happens at once: food totals, the weekly limit, deadlocks, the same photo twice", async () => {
    const bk = await import("../live/booking");
    const cal = await import("../live/calendar");
    const A = await who(jars.a);
    const B = await who(jars.b);
    const today = bk.londonNow().date;
    const dayAhead = (n: number) => new Date(Date.parse(`${today}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

    // food: 12 adds at once, and the day total is still the sum of the entries
    const adds = await Promise.all(Array.from({ length: 12 }, (_, i) => client.addFoodEntry(A, { kind: "macros", proteinG: 10 + i, carbsG: 20, fatG: 5 })));
    expect(adds.every((r) => r.ok)).toBe(true);
    const drift = await db.asUser(rhys, (c) => db.one<{ log: string; sum: string }>(c, `
      select l.kcal::text log, (select sum(e.kcal) from nutrition_entry e where e.client_id = l.client_id and e.day = l.day)::text sum
        from nutrition_log l where l.client_id = $1 and l.day = $2`, [ids.a, today]));
    expect(drift!.log).toBe(drift!.sum);
    // the same add sent twice (a lost reply, a double tap): one entry, the same one back both times
    const fid = crypto.uuid();
    const twice = await Promise.all([0, 1].map(() => client.addFoodEntry(A, { id: fid, kind: "kcal", kcal: 250 })));
    expect(twice.map((r) => r.ok && r.entry.id)).toEqual([fid, fid]);
    expect((await db.asUser(A, (c) => db.all(c, "select 1 from nutrition_entry where id = $1", [fid]))).length).toBe(1);
    // and Bo can't take Alex's id
    expect((await client.addFoodEntry(B, { id: fid, kind: "kcal", kcal: 250 })).ok).toBe(false);

    // the weekly limit (PT: 1 a week) holds when four go in at once
    const pt = (await bk.myBooking(A)).setup.types[0]!.id;
    const mon = dayAhead(42 - ((new Date(`${dayAhead(42)}T12:00:00Z`).getUTCDay() + 6) % 7)); // a Monday six weeks out
    const wk = (n: number) => new Date(Date.parse(`${mon}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
    const four = await Promise.all([1, 2, 3, 4].map((n) => bk.bookSession(A, pt, wk(n), "10:00")));
    expect(four.filter((r) => r.ok)).toHaveLength(1);

    // bookings and moves crossing each other never error (a deadlock is answered "taken")
    const mine = four.find((r) => r.ok) as { ok: true; id: string };
    const bo = await bk.bookSession(B, pt, wk(1), "14:00");
    if (!bo.ok) throw new Error("Bo couldn't book");
    const storm = await Promise.allSettled([
      cal.moveMyBooking(A, mine.id, wk(1), "14:00"), cal.moveMyBooking(B, bo.id, wk(2), "10:00"),
      cal.moveMyBooking(A, mine.id, wk(2), "10:00"), cal.moveMyBooking(B, bo.id, wk(1), "10:00"),
      bk.bookSession(B, pt, wk(3), "10:00"), cal.coachMoveBooking(rhys, bo.id, wk(5), "09:00"), cal.coachMoveBooking(rhys, mine.id, wk(5), "09:00"),
    ]);
    expect(storm.filter((r) => r.status === "rejected")).toEqual([]);
    // each move counts, so a move back to an earlier time still has its own notification key
    const moves = await db.asUser(rhys, (c) => db.all<{ moves: number }>(c, "select moves from booking where id = any($1::uuid[])", [[mine.id, bo.id]]));
    expect(moves.reduce((n, r) => n + r.moves, 0)).toBeGreaterThanOrEqual(2);
    for (const id of [mine.id, bo.id]) await db.asUser(rhys, (c) => c.query("update booking set status = 'cancelled' where id = $1", [id]));

    // the same photo uploaded twice at once: one stored, one told it's a duplicate, one file on disk
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 9, 9, 9, 9]);
    const pid = crypto.uuid();
    const before = readdirSync(process.env.MEDIA_DIR!, { recursive: true }).length;
    const two = await Promise.all([0, 1].map(() => media.saveMedia(A, { id: pid, slot: "front", bytes: jpeg })));
    expect(two.map((r) => r.duplicate).sort()).toEqual([false, true]);
    expect(readdirSync(process.env.MEDIA_DIR!, { recursive: true }).length - before).toBeLessThanOrEqual(2); // the file (and at most a new folder)
    expect((await db.asUser(A, (c) => db.all(c, "select 1 from media where id = $1", [pid]))).length).toBe(1);
    await expect(media.saveMedia(B, { id: pid, slot: "front", bytes: jpeg })).rejects.toThrow(/bad id/);
  });

  it("keeps PRs, progress and habits to finished sessions and each client's own habit list", async () => {
    const mo = await import("../live/motivation");
    const gm = await import("../live/game");
    const q = await import("../live/questions");
    const A = await who(jars.a);
    const wd = (await client.getWorkoutData(A, ids.templateA!))!;
    const ex = wd.workout.exercises[0]!.ref.id;
    // a session thrown away with a silly set in it: never a record, never progress
    const sid = crypto.uuid();
    const at = new Date(Date.now() - 3600_000).toISOString();
    const session = { id: sid, workoutId: ids.templateA!, prescriptionVersion: 1, title: "Upper", status: "discarded" as const, startedAt: at, finishedAt: null, notes: "", rev: 1,
      sets: [{ id: `${ex}#0`, exerciseId: ex, setIndex: 0, type: "straight" as const, loadKg: 977, reps: 5, completedAt: at }] };
    expect(await client.applyOp(A, op("session.discard", sid), session)).toBe("applied");
    const SILLY = /(?<![0-9a-f.:-])977(?![0-9a-f-])/i; // the load, never part of an id or a time
    expect(JSON.stringify(await mo.myRecords(A))).not.toMatch(SILLY);
    expect(JSON.stringify(await client.myProgress(A))).not.toMatch(SILLY);
    expect(JSON.stringify(await db.asUser(A, (c) => mo.workingSets(c)))).not.toMatch(SILLY);
    expect(JSON.stringify(await db.asUser(rhys, (c) => gm.newRecords(rhys, c, 7)))).not.toMatch(SILLY);

    // Rhys's changes to one client's habits are the habits every screen works from
    expect(await q.saveHabitTweak(rhys, ids.a!, { hidden: ["h_protein"], extra: [{ id: "h_x_mobility", label: "Mobility", detail: "5 minutes", kind: "tick", days: [] }], edits: {} })).toEqual({ ok: true });
    await db.asUser(rhys, async (c) => {
      const many = await q.habitsForMany(c, [ids.a!, ids.b!]);
      for (const id of [ids.a!, ids.b!]) expect(many.get(id) ?? []).toEqual((await q.habitsFor(c, id))?.body ?? []);
      expect(many.get(ids.a!)!.map((h) => h.id)).not.toContain("h_protein");
      expect(many.get(ids.a!)!.map((h) => h.id)).toContain("h_x_mobility");
    });
    expect(await q.saveHabitTweak(rhys, ids.a!, { hidden: [], extra: [], edits: {} })).toEqual({ ok: true });
  });

  it("works out Rhys's rail counts cheaply, with the same numbers as the board", async () => {
    const td = await import("../live/today");
    const board = await td.todayBoard(rhys);
    expect(await td.railCounts(rhys)).toEqual({ today: td.peopleWhoNeedYou(board), checkins: board.checkins.length, goals: board.goals.length });
  });

  it("caps scheduled reminders at two a day in Postgres, refuses check-ins for made-up weeks, and checks review links the same way as the app", async () => {
    const pf = await import("../live/proof");
    const A = await who(jars.a);
    const B = await who(jars.b);
    // a third scheduled reminder for the same client and date is never recorded; events aren't capped
    const d = "2027-03-03";
    const rec = (k: string) => db.asUser(rhys, (c) => db.one<{ id: string | null }>(c, "select record_notification($1, $2, $3, 't', 'b', 'inbox') id", [ids.a, k, `${k}:${ids.a}:${d}`]));
    expect((await rec("session_morning"))?.id).toBeTruthy();
    expect((await rec("checkin_day"))?.id).toBeTruthy();
    expect((await rec("habits_evening"))?.id).toBeNull();
    expect((await rec("from_rhys"))?.id).toBeTruthy();
    await db.asUser(rhys, (c) => c.query("delete from notification where client_id = $1 and right(dedupe_key, 10) = $2", [ids.a, d]).catch(() => undefined));

    // a check-in for a week months away: refused for good (422), at the app and in Postgres
    const ctx = (await client.getCheckinContext(B))!;
    const odd = crypto.uuid();
    await expect(client.applyOp(B, op("checkin.submit", `checkin:${odd}`, { id: odd, formId: ctx.plan.versionId, dueOn: "2027-06-02", answers: {}, media: [] }), undefined))
      .rejects.toBeInstanceOf(client.SyncRefused);
    await expect(db.asUser(B, (c) => c.query("insert into checkin (id, client_id, template_version_id, due_on, status) values ($1, $2, $3, '2027-06-02', 'submitted')", [odd, ids.b, ctx.plan.versionId])))
      .rejects.toMatchObject({ code: "23514" });

    // review links: pasted a bit differently, stored the way Postgres checks it; anything else gets words, not an error
    expect(await pf.saveReviewLink(rhys, " https://G.PAGE:443/r/AbC123/review#top ")).toEqual({ ok: true });
    expect((await db.asUser(rhys, (c) => db.one<{ review_url: string }>(c, "select review_url from proof_setting")))?.review_url).toBe("https://g.page/r/AbC123/review");
    for (const bad of ["https://www.google.com/url?q=https://evil.example", "https://sites.google.com/view/x", "https://g.page?x=1"]) {
      expect(await pf.saveReviewLink(rhys, bad)).toMatchObject({ ok: false, error: expect.any(String) });
    }
    await expect(db.asUser(rhys, (c) => c.query("update proof_setting set review_url = 'https://sites.google.com/view/x'"))).rejects.toMatchObject({ code: "23514" });

    // shows_weight answers only for a client the caller can see
    expect((await db.asUser(B, (c) => db.one<{ s: boolean }>(c, "select shows_weight($1) s", [ids.a])))?.s).toBe(false);
  });

  it("keeps each person's colour to themselves: their own row only, Rhys can't read a client's, and only the listed colours", async () => {
    const prefs = await import("../live/prefs");
    const wb = await who(jars.b);
    const bo = { userId: wb.userId, role: "client" as const };
    // no row yet: they haven't been asked
    expect(await prefs.myPref(bo)).toBeNull();
    expect(await prefs.savePref(bo, { accent: "teal" })).toEqual({ ok: true, pref: { accent: "teal", theme: "system" } });
    expect(await prefs.savePref(bo, { theme: "dark" })).toEqual({ ok: true, pref: { accent: "teal", theme: "dark" } });
    expect(await prefs.myPref(bo)).toEqual({ accent: "teal", theme: "dark" });
    expect(await prefs.savePref(rhys, { accent: "rose", theme: "light" })).toMatchObject({ ok: true });
    expect(await prefs.myPref(rhys)).toEqual({ accent: "rose", theme: "light" });

    // Rhys can't read Bo's, and Bo can't read Rhys's: each sees one row, their own
    const seen = async (w: { userId: string; role: "coach" | "client" }) => db.asUser(w, (c) => db.all<{ user_id: string }>(c, "select user_id from user_pref"));
    expect((await seen(rhys)).map((r) => r.user_id)).toEqual([rhys.userId]);
    expect((await seen(bo)).map((r) => r.user_id)).toEqual([bo.userId]);
    // and can't change it, or make one for someone else
    expect(await db.asUser(rhys, (c) => c.query("update user_pref set accent = 'slate' where user_id = $1", [bo.userId]).then((r) => r.rowCount))).toBe(0);
    expect(await db.asUser(bo, (c) => c.query("update user_pref set accent = 'slate' where user_id = $1", [rhys.userId]).then((r) => r.rowCount))).toBe(0);
    await db.asUser(rhys, (c) => c.query("delete from user_pref where user_id = $1", [rhys.userId])).catch(() => undefined); // no delete grant: stays
    await expect(db.asUser(bo, (c) => c.query("insert into user_pref (user_id, accent) values ($1, 'slate')", [rhys.userId]))).rejects.toThrow(/row-level security/);
    expect(await prefs.myPref(bo)).toEqual({ accent: "teal", theme: "dark" });
    expect(await prefs.myPref(rhys)).toEqual({ accent: "rose", theme: "light" });

    // only the hand-picked colours and the three themes, at the app and in Postgres
    for (const bad of [{ accent: "purple" }, { accent: "#6A93D5" }, { theme: "sepia" }, { accent: "teal", user_id: rhys.userId }, {}]) {
      expect(await prefs.savePref(bo, bad as never)).toMatchObject({ ok: false, error: expect.any(String) });
    }
    await expect(db.asUser(bo, (c) => c.query("update user_pref set accent = 'gold' where user_id = $1", [bo.userId]))).rejects.toMatchObject({ code: "23514" });
    await expect(db.asUser(bo, (c) => c.query("update user_pref set theme = 'sepia' where user_id = $1", [bo.userId]))).rejects.toMatchObject({ code: "23514" });
    expect(await prefs.myPref(bo)).toEqual({ accent: "teal", theme: "dark" });
  });

  it("rolls on to the next workout in order, including one left without tapping Finish", async () => {
    const wa = await who(jars.a);
    const cur = (await coach.loadProgramme(rhys, ids.a!)).published!.body;
    const exs = cur.workouts[0]!.exercises;
    expect((await coach.saveProgramme(rhys, ids.a!, { ...cur, workouts: ["A", "B", "C"].map((title) => ({ title, exercises: exs })) }, true)).ok).toBe(true);
    const title = async () => (await client.getToday(wa)).next?.title;
    const byTitle = async (t: string) => (await client.getToday(wa)).workouts.find((w) => w.title === t)!.id;
    const ex = (await client.getWorkoutData(wa, await byTitle("A")))!.workout.exercises[0]!.ref.id;
    const log = async (t: string, hoursAgo: number, status: "active" | "finished", sets = 1) => {
      const sid = crypto.uuid();
      const at = new Date(Date.now() - hoursAgo * 3600_000).toISOString();
      const s = { id: sid, workoutId: await byTitle(t), prescriptionVersion: 1, title: t, status, startedAt: at, finishedAt: status === "finished" ? at : null, notes: "", rev: 1,
        sets: Array.from({ length: sets }, (_, i) => ({ id: `${ex}#${i}`, exerciseId: ex, setIndex: i, type: "straight" as const, loadKg: 50, reps: 8, rir: 2, completedAt: at })) };
      expect(await client.applyOp(wa, op(status === "finished" ? "session.finish" : "session.start", sid), s)).toBe("applied");
    };
    // the old programme's last finished workout sat first, so this one carries on from the first
    expect(await title()).toBe("B");
    // everything logged earlier in this file happened "now": move it back a few days
    const su = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await su.connect();
    await su.query("update workout_session set started_at = started_at - interval '4 days' where client_id = $1", [ids.a]);
    await su.end();
    expect(await title()).toBe("B");
    await log("B", 30, "finished");
    expect(await title()).toBe("C");
    // started C a day ago, logged sets, never tapped Finish: it still counts
    await log("C", 20, "active");
    expect(await title()).toBe("A");
    // one opened and left with nothing logged doesn't move it on
    await log("B", 19, "active", 0);
    expect(await title()).toBe("A");
    // one going right now doesn't either (it's the one to carry on with)
    await log("A", 1, "active");
    expect(await title()).toBe("A");
    // picked out of order on Train: the order goes on from there, and wraps round
    await log("C", 0.5, "finished");
    expect(await title()).toBe("A");
  });

  it("keeps the first-login walkthrough to each person: their own row only, two logins at most, and Rhys's switch for clients", async () => {
    const wt = await import("../live/walkthrough");
    const wb = await who(jars.b);
    const bo = { userId: wb.userId, role: "client" as const };
    const login = (n: number) => Buffer.alloc(32, n); // a stand-in for a sign-in's stored token hash
    // nothing yet: it starts on the first login, and a reload of that login doesn't count again
    expect(await wt.walkState(bo)).toBeNull();
    expect(await wt.startsNow(bo, login(1))).toBe(true);
    await wt.markShown(bo, login(1));
    await wt.markShown(bo, login(1));
    expect(await wt.walkState(bo)).toMatchObject({ shows: 1, ended: null });
    expect(await wt.startsNow(bo, login(1))).toBe(true);
    // a second login, not finished: shown again; a third: not, whatever happens
    expect(await wt.startsNow(bo, login(2))).toBe(true);
    await wt.markShown(bo, login(2));
    expect(await wt.startsNow(bo, login(3))).toBe(false);
    await wt.markShown(bo, login(3));
    expect(await wt.walkState(bo)).toMatchObject({ shows: 2, lastVisit: wt.visitFor(login(2)) });
    await expect(db.asUser(bo, (c) => c.query("update walkthrough set shows = 3 where user_id = $1", [bo.userId]))).rejects.toMatchObject({ code: "23514" });
    // the visit is a hash, never the sign-in itself
    expect(wt.visitFor(login(2))).toMatch(/^[0-9a-f]{16}:\d{4}-\d{2}-\d{2}$/);
    expect(wt.visitFor(login(2))).not.toContain(login(2).toString("hex").slice(0, 16));
    // Done or Skip ends it for good
    expect(await wt.startsNow(rhys, login(4))).toBe(true);
    await wt.markShown(rhys, login(4));
    await wt.endWalk(rhys, "skipped");
    expect(await wt.walkState(rhys)).toMatchObject({ shows: 1, ended: "skipped" });
    expect(await wt.startsNow(rhys, login(4))).toBe(false);
    expect(await wt.startsNow(rhys, login(5))).toBe(false);

    // each person sees and changes only their own row; Rhys can't read a client's
    const seen = async (w: { userId: string; role: "coach" | "client" }) => db.asUser(w, (c) => db.all<{ user_id: string }>(c, "select user_id from walkthrough"));
    expect((await seen(rhys)).map((r) => r.user_id)).toEqual([rhys.userId]);
    expect((await seen(bo)).map((r) => r.user_id)).toEqual([bo.userId]);
    expect(await db.asUser(rhys, (c) => c.query("update walkthrough set ended = null, ended_at = null where user_id = $1", [bo.userId]).then((r) => r.rowCount))).toBe(0);
    expect(await db.asUser(bo, (c) => c.query("update walkthrough set ended = null, ended_at = null where user_id = $1", [rhys.userId]).then((r) => r.rowCount))).toBe(0);
    await expect(db.asUser(bo, (c) => c.query("insert into walkthrough (user_id) values ($1)", [rhys.userId]))).rejects.toThrow(/row-level security/);
    // no delete policy: a row can't be wiped to start the count again
    await db.asUser(bo, (c) => c.query("delete from walkthrough where user_id = $1", [bo.userId])).catch(() => undefined);
    expect(await wt.walkState(bo)).toMatchObject({ shows: 2 });
    expect(await wt.walkState(rhys)).toMatchObject({ ended: "skipped" });

    // Rhys's switch: on until he turns it off, then a client's walkthrough doesn't start by itself
    const wa = await who(jars.a);
    const al = { userId: wa.userId, role: "client" as const };
    expect(await wt.clientTourOn(rhys)).toBe(true);
    expect(await wt.tourOff(al)).toBe(false);
    expect(await wt.setClientTour(al, false)).toMatchObject({ ok: false });
    expect(await wt.setClientTour(rhys, false)).toEqual({ ok: true });
    expect(await wt.clientTourOn(rhys)).toBe(false);
    expect(await wt.tourOff(al)).toBe(true);
    expect(await wt.startsNow(al, login(6))).toBe(false);
    // the client still can't read the switched-off step itself
    expect(await db.asUser(al, (c) => db.one<{ n: number }>(c, "select count(*)::int n from onboarding_step where kind = 'tour'"))).toEqual({ n: 0 });
    expect(await wt.setClientTour(rhys, true)).toEqual({ ok: true });
    expect(await db.asUser(rhys, (c) => db.one<{ n: number }>(c, "select count(*)::int n from onboarding_step where kind = 'tour'"))).toEqual({ n: 1 });
    expect(await wt.tourOff(al)).toBe(false);
    expect(await wt.startsNow(al, login(6))).toBe(true);
  });

  it("keeps every table shut to the wrong person at the SQL level", async () => {
    const wb = await who(jars.b);
    const tables = await db.asLogin((c) => db.all<{ t: string }>(c, `
      select c.relname t from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r' and c.relname <> 'schema_migration'`));
    const swept: string[] = [];
    for (const { t } of tables) {
      // Bo sees nothing of Alex's in any table with a client_id
      const hasClient = await db.asLogin((c) => db.one(c, "select 1 from information_schema.columns where table_name = $1 and column_name = 'client_id'", [t]));
      if (!hasClient) continue;
      const n = await db.asUser(wb, (c) => db.one<{ n: number }>(c, `select count(*)::int n from ${t} where client_id = $1`, [ids.a]).catch(() => ({ n: 0 })));
      expect({ t, n: n?.n }).toEqual({ t, n: 0 });
      swept.push(t);
    }
    // Proof's tables hold Alex's rows by now, and are in the sweep (the view reads through them)
    expect(swept).toEqual(expect.arrayContaining(["proof_ask", "proof_dismissed", "team_win", "consent"]));
    expect(await db.asUser(wb, (c) => db.one<{ n: number }>(c, "select count(*)::int n from proof_usable where client_id = $1", [ids.a]))).toEqual({ n: 0 });
    expect(await db.asUser(wb, (c) => db.one<{ n: number }>(c, "select count(*)::int n from proof_setting"))).toEqual({ n: 0 });
    // templates and weekly-sets ranges are Rhys's alone: a client reads none of them and can't write one
    for (const t of ["programme_template", "programme_template_version", "target_template", "target_template_version", "volume_range"]) {
      const n = await db.asUser(wb, (c) => db.one<{ n: number }>(c, `select count(*)::int n from ${t}`));
      expect({ t, n: n?.n }).toEqual({ t, n: 0 });
    }
    await expect(db.asUser(wb, (c) => c.query("insert into programme_template (id, coach_id, name) values ($1, $2, 'Mine')", [crypto.uuid(), rhys.userId]))).rejects.toThrow();
    // RLS is forced on every table
    const open = await db.asLogin((c) => db.all<{ t: string }>(c, `
      select c.relname t from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r' and not (c.relrowsecurity and c.relforcerowsecurity) and c.relname <> 'schema_migration'`));
    expect(open).toEqual([]);
    // every automation kind the app knows can be saved (branches rewrote this check one after another)
    const { META } = await import("@/domain/coaching/automations");
    const kinds = await db.asLogin((c) => db.one<{ d: string }>(c, "select pg_get_constraintdef(oid) d from pg_constraint where conname = 'automation_kind_check'"));
    for (const k of Object.keys(META)) expect({ k, allowed: kinds!.d.includes(`'${k}'`) }).toEqual({ k, allowed: true });
    // Rhys-only tables: a client never sees a row, not even one about themselves
    for (const t of ["radar_snooze", "pattern_dismissal", "winback_note"]) {
      const n = await db.asUser(wb, (c) => db.one<{ n: number }>(c, `select count(*)::int n from ${t}`));
      expect({ t, n: n?.n }).toEqual({ t, n: 0 });
      const mine = await db.asUser(rhys, (c) => db.one<{ n: number }>(c, `select count(*)::int n from ${t} where client_id = $1`, [wb.clientId]));
      expect({ t, rhysSees: (mine?.n ?? 0) > 0 }).toEqual({ t, rhysSees: true });
    }
    // colour and theme (user_pref): keyed on user_id, not client_id, so checked by hand. Bo sees
    // only Bo's row; Rhys sees only his own, never a client's
    expect(await db.asUser(wb, (c) => db.one<{ n: number }>(c, "select count(*)::int n from user_pref where user_id <> $1", [wb.userId]))).toEqual({ n: 0 });
    expect(await db.asUser(rhys, (c) => db.one<{ n: number }>(c, "select count(*)::int n from user_pref where user_id <> $1", [rhys.userId]))).toEqual({ n: 0 });
    // the walkthrough (walkthrough) is the same: each person's own row, nobody else's
    expect(await db.asUser(wb, (c) => db.one<{ n: number }>(c, "select count(*)::int n from walkthrough where user_id <> $1", [wb.userId]))).toEqual({ n: 0 });
    expect(await db.asUser(rhys, (c) => db.one<{ n: number }>(c, "select count(*)::int n from walkthrough where user_id <> $1", [rhys.userId]))).toEqual({ n: 0 });
    // the app role can't touch auth tables at all
    for (const t of ["auth_password", "auth_totp", "auth_session", "sign_in_code", "auth_attempt", "schema_migration", "calendar_feed"]) {
      await expect(db.asUser(wb, (c) => c.query(`select 1 from ${t} limit 1`))).rejects.toThrow(/permission/);
    }
    // a client can't promote themselves or move to another tier
    await expect(db.asUser(wb, (c) => c.query("update app_user set role = 'coach' where id = $1", [wb.userId]))).resolves.toBeDefined();
    const role = await db.asLogin((c) => db.one<{ role: string }>(c, "select role::text role from app_user where id = $1", [wb.userId]));
    expect(role?.role).toBe("client");
    const r = await db.asUser(wb, (c) => c.query("update client set tier_id = null where id = $1", [wb.clientId]).then((x) => x.rowCount).catch(() => 0));
    expect(r).toBe(0);
  });

  it("signs a paused or archived client out, and lets the coach end sessions", async () => {
    await auth.endClientSessions(rhys, ids.b!);
    phone(jars.b);
    expect(await auth.getSession()).toBeNull();
    expect((await coach.updateClient(rhys, ids.a!, { status: "archived" })).ok).toBe(true);
    phone(jars.a);
    expect(await auth.getSession()).toBeNull();
  });
});
