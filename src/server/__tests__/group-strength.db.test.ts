/**
 * Group coaching against a real Postgres: Rhys's groups are his alone, he can put a bundle of his own
 * clients in at once (never someone else's), and a member reads their group's words but never who
 * else is in it. Needs TEST_DATABASE_URL (see live.db.test.ts). Synthetic data only.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import pg from "pg";

const ADMIN = process.env.TEST_DATABASE_URL;
const DB = `${process.env.TEST_DB_NAME ?? "rdh_live_test"}_str`;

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

describe.skipIf(!ADMIN)("Shred 8 strength test, overview and nudges against Postgres", () => {
  let auth: typeof import("../auth");
  let coach: typeof import("../live/coach");
  let groups: typeof import("../live/groups");
  let prog: typeof import("../live/group-programme");
  let st: typeof import("../live/group-strength");
  let nz: typeof import("../live/group-nudges");
  let crypto: typeof import("../crypto");
  let seed: typeof import("../seed");
  let db: typeof import("../db");
  let su: pg.Client;
  const rhysJar: Jar = new Map();
  let rhys: { userId: string; role: "coach" };
  let other: { userId: string; role: "coach" };
  let ash: { userId: string; role: "client"; clientId: string };
  let bea: { userId: string; role: "client"; clientId: string };
  const ids: Record<string, string> = {};

  async function joinedClient(name: string, email: string) {
    jar = rhysJar;
    const c = await coach.createClient(rhys, { name, email, tierId: ids.tier! });
    if (!c.ok) throw new Error(c.error);
    const inv = await auth.makeInvite(rhys, c.id);
    if (!inv.ok) throw new Error(inv.error);
    jar = new Map();
    expect((await auth.acceptInvite(inv.token)).ok).toBe(true);
    const sc = await auth.getSession();
    jar = rhysJar;
    return { id: c.id, who: { userId: sc!.userId, role: "client" as const, clientId: sc!.clientId! } };
  }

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
    // @ts-expect-error plain .mjs script
    const { migrate } = await import("../../../scripts/migrate.mjs");
    await migrate(process.env.DATABASE_URL);
    auth = await import("../auth");
    coach = await import("../live/coach");
    groups = await import("../live/groups");
    prog = await import("../live/group-programme");
    st = await import("../live/group-strength");
    nz = await import("../live/group-nudges");
    crypto = await import("../crypto");
    seed = await import("../seed");
    db = await import("../db");
    su = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await su.connect();
  }, 60_000);

  afterAll(async () => {
    await su?.end();
    await db?.pool().end();
  });

  it("sets up Rhys, two joined clients, and a second coach with a client of their own", async () => {
    jar = rhysJar;
    const r = await auth.setupStart({ token: process.env.SETUP_TOKEN!, name: "Rhys", email: "rhys@example.test", password: "a-long-test-password" });
    if (!r.ok) throw new Error(r.error);
    expect(await auth.setupFinish(process.env.SETUP_TOKEN!, crypto.totpAt(r.secret, crypto.stepOf(Date.now())), seed.seedCoach)).toEqual({ ok: true });
    const s = await auth.getSession();
    rhys = { userId: s!.userId, role: "coach" };
    const { setup } = await coach.loadSetup(rhys);
    ids.tier = setup.tiers[0]!.id;
    const a = await joinedClient("Ash", "ash@example.test");
    const b = await joinedClient("Bea", "bea@example.test");
    ids.ash = a.id; ids.bea = b.id; ash = a.who; bea = b.who;
    const otherId = crypto.uuid();
    await su.query("insert into app_user (id, email, name, role) values ($1, 'other.coach@example.test', 'Other', 'coach')", [otherId]);
    await su.query("insert into coach (user_id) values ($1)", [otherId]);
    other = { userId: otherId, role: "coach" };
    ids.theirClient = crypto.uuid();
    await su.query("insert into client (id, coach_id, preferred_name, status) values ($1, $2, 'Zed', 'invited')", [ids.theirClient, otherId]);
  });

  const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
  const shift = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

  it("a programme that started today: lifts, first test, locked after week 1", async () => {
    const g = await prog.setUpShred8(rhys);
    if (!g.ok) throw new Error(g.error);
    ids.group = g.id;
    // start the programme today so week 1 is now; it ends 55 days on (8 weeks)
    expect(await prog.saveProgramme(rhys, g.id, { startsOn: today(), endsOn: shift(today(), 55), cap: 20, whatsappUrl: "", eatOutGuide: "" })).toEqual({ ok: true });
    expect(await groups.addGroupMembers(rhys, g.id, [ids.ash!, ids.bea!])).toMatchObject({ ok: true });
    const t0 = await st.loadMyTest(ash, g.id);
    expect(t0).toMatchObject({ window: "week1", lifts: [], formula: "epley" });
    expect(await st.saveLifts(ash, g.id, ["Squat"])).toMatchObject({ ok: false });
    expect(await st.saveLifts(ash, g.id, ["Squat", "Bench press", "Deadlift", "Row"])).toMatchObject({ ok: false });
    expect(await st.saveLifts(ash, g.id, ["Squat", "Bench press"])).toEqual({ ok: true });
    const t1 = (await st.loadMyTest(ash, g.id))!;
    expect(t1.lifts.map((l) => l.name)).toEqual(["Squat", "Bench press"]);
    // swap one lift: Squat stays (and keeps its result), Bench press becomes Deadlift
    const squat = t1.lifts[0]!;
    expect(await st.logResult(ash, g.id, squat.id, 100, 5)).toEqual({ ok: true, e1rm: 116.7 });
    expect(await st.logResult(ash, g.id, squat.id, 100, 11)).toMatchObject({ ok: false });
    expect(await st.saveLifts(ash, g.id, ["squat", "Deadlift"])).toEqual({ ok: true });
    const t2 = (await st.loadMyTest(ash, g.id))!;
    expect(t2.lifts.map((l) => l.name)).toEqual(["Squat", "Deadlift"]);
    expect(t2.lifts[0]!.start).toMatchObject({ weightKg: 100, reps: 5, e1rm: 116.7 });
    // can't log for someone else's lift
    expect(await st.logResult(bea, g.id, squat.id, 50, 5)).toMatchObject({ ok: false });
    // an update replaces the first test
    expect(await st.logResult(ash, g.id, squat.id, 110, 3)).toEqual({ ok: true, e1rm: 121 });
    // the re-test isn't open yet
    await su.query("update group_programme set e1rm_formula = 'brzycki' where group_id = $1", [g.id]);
    expect(await st.logResult(ash, g.id, t2.lifts[1]!.id, 100, 5)).toEqual({ ok: true, e1rm: 112.5 });
  });

  it("locks after week 1 and opens the re-test in week 8 (Postgres checks the dates itself)", async () => {
    const g = ids.group!;
    // week 1 over: it started 20 days ago
    await su.query("update group_programme set starts_on = current_date - 20, ends_on = current_date + 35 where group_id = $1", [g]);
    expect(await st.saveLifts(ash, g, ["Squat", "Bench press"])).toMatchObject({ ok: false });
    const lifts = (await st.loadMyTest(ash, g))!.lifts;
    expect(await st.logResult(ash, g, lifts[0]!.id, 120, 3)).toMatchObject({ ok: false });
    // straight to Postgres as the client: refused by the triggers even without the app's check
    await expect(db.asUser(ash, (c) => c.query("insert into strength_lift (id, group_id, client_id, slot, name) values ($1,$2,$3,3,'Row')", [crypto.uuid(), g, ash.clientId]))).rejects.toThrow();
    await expect(db.asUser(ash, (c) => c.query("insert into strength_result (id, group_id, client_id, lift_id, phase, weight_kg, reps, e1rm_kg, formula, tested_on) values ($1,$2,$3,$4,'end',100,5,999,'epley',current_date)", [crypto.uuid(), g, ash.clientId, lifts[0]!.id]))).rejects.toThrow();
    // week 8 now: ends in 3 days
    await su.query("update group_programme set starts_on = current_date - 52, ends_on = current_date + 3 where group_id = $1", [g]);
    expect(await st.logResult(ash, g, lifts[0]!.id, 120, 3)).toMatchObject({ ok: true });
    // e1rm can't be made up: even an insert claiming 999 is recomputed
    await db.asUser(ash, (c) => c.query("update strength_result set e1rm_kg = 999 where lift_id = $1 and phase = 'end'", [lifts[0]!.id]));
    const { rows } = await su.query("select e1rm_kg::float8 e from strength_result where lift_id = $1 and phase = 'end'", [lifts[0]!.id]);
    expect(rows[0].e).toBeLessThan(200);
  });

  it("the leaderboard: percentages only, named only for opt-ins, finished people only", async () => {
    const g = ids.group!;
    const lifts = (await st.loadMyTest(ash, g))!.lifts;
    // finish Ash's other lift too (week 8 is open)
    expect(await st.logResult(ash, g, lifts[1]!.id, 120, 3)).toMatchObject({ ok: true });
    let board = (await st.loadMyTest(bea, g))!.board;
    expect(board).toHaveLength(1);
    expect(board[0]).toMatchObject({ label: "Anonymous", isMe: false });
    expect(Object.keys(board[0]!).sort()).toEqual(["isMe", "label", "name", "pct", "rank", "who"]);
    expect(await st.setMyPrefs(ash, g, { named: true })).toEqual({ ok: true });
    board = (await st.loadMyTest(bea, g))!.board;
    expect(board[0]).toMatchObject({ label: "Ash" });
    expect((await st.loadMyTest(ash, g))!.board[0]).toMatchObject({ label: "Ash (you)", isMe: true });
    // someone outside the group sees nothing
    const cara = await joinedClient("Cara", "cara@example.test");
    expect(await st.loadMyTest(cara.who, g)).toBeNull();
    const { rows } = await db.asUser(cara.who, (c) => c.query("select * from group_strength_rows($1)", [g]));
    expect(rows).toHaveLength(0);
  });

  it("tracker: picked once and it stays; Rhys can't be fooled by the app either", async () => {
    const g = ids.group!;
    expect(await st.setMyPrefs(bea, g, { tracker: "mfp" })).toEqual({ ok: true });
    expect(await st.setMyPrefs(bea, g, { tracker: "app" })).toMatchObject({ ok: true }); // keeps mfp (coalesce), no error
    expect((await st.loadMyTest(bea, g))!.tracker).toBe("mfp");
    await expect(db.asUser(bea, (c) => c.query("update group_member_pref set tracker = 'app' where group_id = $1", [g]))).rejects.toThrow();
    expect(await st.setMyPrefs(bea, g, { tracker: "x" as never })).toMatchObject({ ok: false });
  });

  it("progress and Rhys's overview", async () => {
    const g = ids.group!;
    await su.query("update group_programme set starts_on = current_date - 20, ends_on = current_date + 35 where group_id = $1", [g]);
    await su.query("insert into body_metric (client_id, day, weight_kg, steps) values ($1, current_date - 18, 80, 9000), ($1, current_date - 17, 79, 11000)", [ids.ash]);
    const p = (await st.loadMyProgress(ash, g))!;
    expect(p.weeks).toHaveLength(8);
    expect(p.weeks[0]).toMatchObject({ n: 1, avgWeightKg: 79.5, avgSteps: 10000, checkin: "missed" });
    const o = (await st.loadOverview(rhys, g))!;
    expect(o.window).toBe("between");
    const bea1 = o.rows.find((r) => r.name === "Bea")!;
    expect(bea1.signals).toContain("No lifts picked");
    expect(o.rows[0]!.signals.length).toBeGreaterThanOrEqual(o.rows[o.rows.length - 1]!.signals.length);
    expect(await st.loadOverview(ash, g)).toBeNull();
    expect(await st.loadOverview(other, g)).toBeNull();
  });

  it("nudges: standing words until edited, saved by Rhys only, and the tick writes each once", async () => {
    const g = ids.group!;
    const n0 = await nz.loadNudges(rhys, g);
    expect(n0.map((n) => n.kind)).toEqual(["start", "stopped", "retest7", "retest8", "finish"]);
    const stopped = n0.find((n) => n.kind === "stopped")!;
    expect(await nz.saveNudge(ash as never, g, stopped)).toMatchObject({ ok: false });
    expect(await nz.saveNudge(rhys, g, { ...stopped, body: "Weighed 80 kg, hey {name}" })).toMatchObject({ ok: false });
    expect(await nz.saveNudge(rhys, g, { ...stopped, body: "Hey {name}, what got in the way?", gapDays: 1 })).toEqual({ ok: true });
    expect((await nz.loadNudges(rhys, g)).find((n) => n.kind === "stopped")!.body).toBe("Hey {name}, what got in the way?");
    expect(await nz.loadNudges(ash as never, g)).toEqual(n0); // a member just gets the standing words, never Rhys's rows
    // a member can't read the nudge rows at all
    const { rows } = await db.asUser(ash, (c) => c.query("select * from group_nudge"));
    expect(rows).toHaveLength(0);
    // the tick: with no phone allowed nothing is sent or written, and it never throws
    const r = await nz.groupNudgeTick(rhys, new Date());
    expect(r).toEqual({ sent: 0 });
  });

  it("the tick sends the start nudge once, only to someone who allowed notifications, with data-free words", async () => {
    const g = ids.group!;
    await su.query("update group_programme set starts_on = current_date, ends_on = current_date + 55 where group_id = $1", [g]);
    await su.query("insert into push_subscription (id, user_id, endpoint, p256dh, auth) values ($1, $2, 'https://push.example.test/ash', 'k', 'a')", [crypto.uuid(), ash.userId]);
    const at = new Date(`${today()}T10:00:00Z`);
    const first = await nz.groupNudgeTick(rhys, at);
    expect(first).toEqual({ sent: 1 });
    expect((await nz.groupNudgeTick(rhys, at))).toEqual({ sent: 0 });
    const { rows } = await su.query("select kind, title, body, client_id from notification where kind like 'gn\\_%'");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "gn_start", client_id: ids.ash });
    expect(rows[0].body).toContain("Ash");
    expect(rows[0].body).not.toContain("{");
    // in their quiet hours nothing goes
    await su.query("delete from notification where kind like 'gn\\_%'");
    expect(await nz.groupNudgeTick(rhys, new Date(`${today()}T22:30:00Z`))).toEqual({ sent: 0 });
  });
});
