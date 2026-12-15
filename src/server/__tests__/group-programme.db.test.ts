/**
 * Group coaching against a real Postgres: Rhys's groups are his alone, he can put a bundle of his own
 * clients in at once (never someone else's), and a member reads their group's words but never who
 * else is in it. Needs TEST_DATABASE_URL (see live.db.test.ts). Synthetic data only.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import pg from "pg";

const ADMIN = process.env.TEST_DATABASE_URL;
const DB = `${process.env.TEST_DB_NAME ?? "rdh_live_test"}_gpr`;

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

describe.skipIf(!ADMIN)("Group programme against Postgres", () => {
  let auth: typeof import("../auth");
  let coach: typeof import("../live/coach");
  let groups: typeof import("../live/groups");
  let prog: typeof import("../live/group-programme");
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

  it("sets up Shred 8 once, with its dates, 20 spaces and four calls", async () => {
    expect(await prog.setUpShred8(ash)).toMatchObject({ ok: false });
    const r = await prog.setUpShred8(rhys);
    if (!r.ok) throw new Error(r.error);
    ids.group = r.id;
    expect(await prog.setUpShred8(rhys)).toEqual({ ok: true, id: r.id });
    const p = await prog.loadProgramme(rhys, r.id);
    expect(p!.programme).toMatchObject({ startsOn: "2027-02-08", endsOn: "2027-04-04", cap: 20 });
    expect(p!.calls.map((c) => c.day)).toEqual(["2027-02-09", "2027-02-23", "2027-03-09", "2027-03-23"]);
    expect(p!.calls[0]).toMatchObject({ atTime: "18:30", title: "Kick off call", zoomUrl: "" });
  });

  it("saves settings, refuses a bad link, and enforces the cap when adding", async () => {
    const base = { startsOn: "2027-02-08", endsOn: "2027-04-04", cap: 1, whatsappUrl: "", eatOutGuide: "Order the grilled one." };
    expect(await prog.saveProgramme(rhys, ids.group!, { ...base, whatsappUrl: "https://evil.example/x" })).toMatchObject({ ok: false });
    expect(await prog.saveProgramme(rhys, ids.group!, { ...base, cap: 31 })).toMatchObject({ ok: false });
    expect(await prog.saveProgramme(other, ids.group!, base)).toMatchObject({ ok: false });
    expect(await prog.saveProgramme(rhys, ids.group!, base)).toEqual({ ok: true });
    expect(await groups.addGroupMembers(rhys, ids.group!, [ids.ash!, ids.bea!])).toMatchObject({ ok: false });
    expect((await groups.loadGroup(rhys, ids.group!))!.members).toHaveLength(0);
    expect(await groups.addGroupMembers(rhys, ids.group!, [ids.ash!])).toMatchObject({ ok: true, added: 1 });
    expect(await groups.addGroupMembers(rhys, ids.group!, [ids.bea!])).toMatchObject({ ok: false });
    expect(await prog.saveProgramme(rhys, ids.group!, { ...base, cap: 20, whatsappUrl: "https://chat.whatsapp.com/AbC123" })).toEqual({ ok: true });
    expect(await groups.addGroupMembers(rhys, ids.group!, [ids.bea!])).toMatchObject({ ok: true, added: 1 });
    expect(await prog.saveProgramme(rhys, ids.group!, { ...base, cap: 1 })).toMatchObject({ ok: false });
  });

  it("calls: add, change, remove, and a bad Zoom link is refused", async () => {
    const day = { day: "2027-03-30", atTime: "19:00", title: "Extra call", zoomUrl: "" };
    expect(await prog.saveCall(rhys, ids.group!, null, { ...day, zoomUrl: "http://zoom.us/j/1" })).toMatchObject({ ok: false });
    expect(await prog.saveCall(rhys, ids.group!, null, day)).toEqual({ ok: true });
    const calls = (await prog.loadProgramme(rhys, ids.group!))!.calls;
    const extra = calls.find((c) => c.title === "Extra call")!;
    expect(await prog.saveCall(rhys, ids.group!, extra.id, { ...day, zoomUrl: "https://us02web.zoom.us/j/123" })).toEqual({ ok: true });
    expect((await prog.loadProgramme(rhys, ids.group!))!.calls.find((c) => c.id === extra.id)!.zoomUrl).toContain("zoom.us");
    expect(await prog.removeCall(other, ids.group!, extra.id)).toMatchObject({ ok: false });
    expect(await prog.removeCall(rhys, ids.group!, extra.id)).toEqual({ ok: true });
  });

  it("members read their own group's programme; non-members and other coaches read nothing", async () => {
    expect((await prog.loadProgramme(ash, ids.group!))!.calls).toHaveLength(4);
    expect((await prog.loadProgramme(ash, ids.group!))!.programme.eatOutGuide).toBe("Order the grilled one.");
    expect(await prog.loadProgramme(other, ids.group!)).toBeNull();
    const cara = await joinedClient("Cara", "cara@example.test");
    expect(await prog.loadProgramme(cara.who, ids.group!)).toBeNull();
    // a member can't write
    expect(await prog.saveProgramme(ash, ids.group!, { startsOn: "2027-02-08", endsOn: "2027-04-04", cap: 5, whatsappUrl: "", eatOutGuide: "" })).toMatchObject({ ok: false });
  });

  it("adds paid people in one go: new ones invited, existing ones left alone, all or none at the cap", async () => {
    const g = await prog.setUpShred8(rhys); // Shred 8 already exists from earlier; same group
    if (!g.ok) throw new Error(g.error);
    const p = (await prog.loadProgramme(rhys, g.id))!.programme;
    await prog.saveProgramme(rhys, g.id, { startsOn: p.startsOn, endsOn: p.endsOn, cap: 4, whatsappUrl: p.whatsappUrl, eatOutGuide: p.eatOutGuide });
    expect(await prog.addSignups(ash, g.id, [{ name: "Zed", email: "zed@example.test" }], null)).toMatchObject({ ok: false });
    const before = (await groups.loadGroup(rhys, g.id))!.members.length;
    // Ash and Bea are in already (2). Three new people would make 5 > 4: nobody is made.
    const tooMany = await prog.addSignups(rhys, g.id, [
      { name: "Dee", email: "dee@example.test" }, { name: "Eli", email: "eli@example.test" }, { name: "Fay", email: "fay@example.test" }], null);
    expect(tooMany).toMatchObject({ ok: false });
    const { rows } = await su.query("select count(*)::int n from client where email in ('dee@example.test','eli@example.test','fay@example.test')");
    expect(rows[0].n).toBe(0);
    expect((await groups.loadGroup(rhys, g.id))!.members).toHaveLength(before);
    // two fit: one existing (Ash, untouched) and one new
    const ok = await prog.addSignups(rhys, g.id, [{ name: "Ash", email: "ash@example.test" }, { name: "Dee", email: "dee@example.test" }], null);
    expect(ok).toEqual({ ok: true, created: 1, reused: 1 });
    const pending = await prog.pendingLogins(rhys, g.id);
    expect(pending.map((x) => x.name)).toEqual(["Dee"]);
    expect(await prog.pendingLogins(ash, g.id)).toEqual([]);
    // a message saves for Rhys only
    expect(await prog.saveInviteMessage(rhys, g.id, "Hey {name}, {link}")).toEqual({ ok: true });
    expect(await prog.saveInviteMessage(ash, g.id, "x")).toMatchObject({ ok: false });
    expect((await prog.loadProgramme(rhys, g.id))!.programme.inviteMessage).toBe("Hey {name}, {link}");
    // and a link can be made for the person waiting
    const auth2 = await import("../auth");
    const link = await auth2.makeInvite(rhys, pending[0]!.id);
    expect(link.ok).toBe(true);
  });
});
