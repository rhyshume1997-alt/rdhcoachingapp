/**
 * Group coaching against a real Postgres: Rhys's groups are his alone, he can put a bundle of his own
 * clients in at once (never someone else's), and a member reads their group's words but never who
 * else is in it. Needs TEST_DATABASE_URL (see live.db.test.ts). Synthetic data only.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import pg from "pg";

const ADMIN = process.env.TEST_DATABASE_URL;
const DB = `${process.env.TEST_DB_NAME ?? "rdh_live_test"}_grp`;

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

describe.skipIf(!ADMIN)("Group coaching against Postgres", () => {
  let auth: typeof import("../auth");
  let coach: typeof import("../live/coach");
  let groups: typeof import("../live/groups");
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

  it("makes a group, rejects bad names, and only Rhys can", async () => {
    expect(await groups.createGroup(rhys, { name: "  " })).toMatchObject({ ok: false });
    expect(await groups.createGroup(ash, { name: "Mine" })).toMatchObject({ ok: false });
    const g = await groups.createGroup(rhys, { name: "Spring block" });
    if (!g.ok) throw new Error(g.error);
    ids.group = g.id;
    expect((await groups.listGroups(rhys)).map((x) => x.name)).toEqual(["Spring block"]);
    expect(await groups.listGroups(other)).toEqual([]);
    expect(await groups.listGroups(ash)).toEqual([]);
  });

  it("adds a bundle at once, skips people already in, and refuses someone else's client", async () => {
    expect(await groups.addGroupMembers(rhys, ids.group!, [])).toMatchObject({ ok: false });
    expect(await groups.addGroupMembers(rhys, ids.group!, [ids.ash!, ids.theirClient!])).toMatchObject({ ok: false });
    // all or none: Ash wasn't added by the refused bundle
    expect((await groups.loadGroup(rhys, ids.group!))!.members).toHaveLength(0);
    expect(await groups.addGroupMembers(rhys, ids.group!, [ids.ash!, ids.bea!])).toEqual({ ok: true, added: 2, already: 0 });
    expect(await groups.addGroupMembers(rhys, ids.group!, [ids.ash!])).toEqual({ ok: true, added: 0, already: 1 });
    const d = (await groups.loadGroup(rhys, ids.group!))!;
    expect(d.members.map((m) => m.name)).toEqual(["Ash", "Bea"]);
    expect(d.candidates.map((m) => m.name)).not.toContain("Ash");
    // another coach can't see or change it
    expect(await groups.loadGroup(other, ids.group!)).toBeNull();
    expect(await groups.addGroupMembers(other, ids.group!, [ids.theirClient!])).toMatchObject({ ok: false });
    // Postgres holds the line even if the code didn't
    await expect(db.asUser(rhys, (c) => c.query("insert into coach_group_member (group_id, client_id) values ($1, $2)", [ids.group, ids.theirClient]))).rejects.toThrow();
  });

  it("saves the welcome and the weekly focus; the focus date moves only when the focus does", async () => {
    expect(await groups.saveGroupWords(rhys, ids.group!, { name: "", welcome: "", focus: "" })).toMatchObject({ ok: false });
    expect(await groups.saveGroupWords(rhys, ids.group!, { name: "Spring block", welcome: "Welcome in. Log your own numbers.", focus: "Slow lowers on every rep." })).toEqual({ ok: true });
    await su.query("update coach_group set focus_on = '2020-01-01' where id = $1", [ids.group]);
    await groups.saveGroupWords(rhys, ids.group!, { name: "Spring block", welcome: "Welcome in.", focus: "Slow lowers on every rep." });
    expect((await groups.loadGroup(rhys, ids.group!))!.focusOn).toBe("2020-01-01");
    await groups.saveGroupWords(rhys, ids.group!, { name: "Spring block", welcome: "Welcome in.", focus: "Pause at the bottom." });
    expect((await groups.loadGroup(rhys, ids.group!))!.focusOn).not.toBe("2020-01-01");
  });

  it("a member reads their own group's words, never who else is in it", async () => {
    const mine = await groups.myGroups(ash);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ name: "Spring block", focus: "Pause at the bottom." });
    expect((await db.asUser(ash, (c) => c.query("select client_id from coach_group_member"))).rows).toEqual([{ client_id: ids.ash }]);
    expect((await db.asUser(bea, (c) => c.query("select client_id from coach_group_member"))).rows).toEqual([{ client_id: ids.bea }]);
    // a member can't change the group or add anyone
    await expect(db.asUser(ash, (c) => c.query("update coach_group set focus = 'mine'"))).resolves.toMatchObject({ rowCount: 0 });
    await expect(db.asUser(ash, (c) => c.query("insert into coach_group_member (group_id, client_id) values ($1, $2)", [ids.group, ids.ash]))).rejects.toThrow();
    expect(await groups.myGroups(rhys)).toEqual([]);
  });

  it("removing someone takes the group away from them; archiving hides it from members", async () => {
    expect(await groups.removeGroupMember(rhys, ids.group!, ids.bea!)).toEqual({ ok: true });
    expect(await groups.myGroups(bea)).toEqual([]);
    expect(await groups.removeGroupMember(rhys, ids.group!, ids.bea!)).toMatchObject({ ok: false });
    expect(await groups.archiveGroup(rhys, ids.group!)).toEqual({ ok: true });
    expect(await groups.myGroups(ash)).toEqual([]);
    expect(await groups.listGroups(rhys)).toEqual([]);
  });
});
