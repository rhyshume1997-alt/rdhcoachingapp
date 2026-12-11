/**
 * Numbers (/rhys/insights) against a real Postgres: the ended_on trigger and status log, the
 * coach-only counting functions, and that a client gets nothing from any of it, the export
 * route included. Needs TEST_DATABASE_URL (see live.db.test.ts). Synthetic data only.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import pg from "pg";

const ADMIN = process.env.TEST_DATABASE_URL;
const DB = `${process.env.TEST_DB_NAME ?? "rdh_live_test"}_ins`;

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

describe.skipIf(!ADMIN)("Numbers against Postgres", () => {
  let auth: typeof import("../auth");
  let coach: typeof import("../live/coach");
  let ins: typeof import("../live/insights");
  let crypto: typeof import("../crypto");
  let seed: typeof import("../seed");
  let db: typeof import("../db");
  let su: pg.Client;
  const rhysJar: Jar = new Map(), aJar: Jar = new Map();
  let rhys: { userId: string; role: "coach" };
  let wa: { userId: string; role: "client"; clientId: string };
  const ids: Record<string, string> = {};
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
  const day = (n: number) => { const t = new Date(`${today}T12:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };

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
    ins = await import("../live/insights");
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

  it("sets Rhys up and adds clients, one of whom joins", async () => {
    jar = rhysJar;
    const r = await auth.setupStart({ token: process.env.SETUP_TOKEN!, name: "Rhys", email: "rhys@example.test", password: "a-long-test-password" });
    if (!r.ok) throw new Error(r.error);
    const done = await auth.setupFinish(process.env.SETUP_TOKEN!, crypto.totpAt(r.secret, crypto.stepOf(Date.now())), seed.seedCoach);
    expect(done).toEqual({ ok: true });
    const s = await auth.getSession();
    rhys = { userId: s!.userId, role: "coach" };
    const { setup } = await coach.loadSetup(rhys);
    ids.tier = setup.tiers[0]!.id;
    for (const [k, name] of [["a", "Ash"], ["b", "Bea"], ["c", "Cal"]] as const) {
      const c = await coach.createClient(rhys, { name, email: `${k}@example.test`, tierId: ids.tier });
      if (!c.ok) throw new Error(c.error);
      ids[k] = c.id;
    }
    const inv = await auth.makeInvite(rhys, ids.a!);
    if (!inv.ok) throw new Error(inv.error);
    jar = aJar;
    expect((await auth.acceptInvite(inv.token)).ok).toBe(true);
    const sa = await auth.getSession();
    wa = { userId: sa!.userId, role: "client", clientId: sa!.clientId! };
    jar = rhysJar;
  });

  it("sets ended_on when a client's archived, keeps it while they stay archived, clears it when they come back, and logs each change", async () => {
    const ended = async () => (await su.query("select to_char(ended_on, 'YYYY-MM-DD') e from client where id = $1", [ids.c])).rows[0].e;
    expect(await ended()).toBeNull();
    expect((await coach.updateClient(rhys, ids.c!, { status: "archived" })).ok).toBe(true);
    expect(await ended()).toBe(today);
    // a later edit while archived keeps the day they left
    await su.query("update client set ended_on = $2::date where id = $1", [ids.c, day(-40)]);
    await su.query("update client set status = 'archived', preferred_name = 'Cal' where id = $1", [ids.c]);
    expect(await ended()).toBe(day(-40));
    expect((await coach.updateClient(rhys, ids.c!, { status: "paused" })).ok).toBe(true);
    expect(await ended()).toBeNull();
    expect((await coach.updateClient(rhys, ids.c!, { status: "archived" })).ok).toBe(true);
    const log = await db.asUser(rhys, (c) => db.all<{ f: string | null; t: string }>(c, "select from_status::text f, to_status::text t from client_status_change where client_id = $1 order by at, id", [ids.c]));
    expect(log).toEqual([{ f: null, t: "invited" }, { f: "invited", t: "archived" }, { f: "archived", t: "paused" }, { f: "paused", t: "archived" }]);
  });

  it("gives Rhys real numbers: clients, check-ins, sessions capped at plan, PRs and lifts going up", async () => {
    // synthetic logs for Ash, written as the superuser: a lift that goes up, sessions, a check-in with a reply
    const ex = (await su.query("select id from exercise where loading not in ('bodyweight', 'assisted') order by name limit 1")).rows[0].id;
    await su.query("update client set started_on = $2::date where id = $1", [ids.a, day(-120)]);
    const session = async (d: string, sets: [number, number, string][]) => {
      const sid = randomUUID();
      await su.query("insert into workout_session (id, client_id, title_snapshot, status, started_at, finished_at) values ($1, $2, 'Lower', 'finished', ($3::date + time '07:00') at time zone 'Europe/London', ($3::date + time '08:00') at time zone 'Europe/London')", [sid, ids.a, d]);
      for (const [i, [load, reps, type]] of sets.entries())
        await su.query("insert into logged_set (id, session_id, client_id, exercise_id, position, type, load_kg, reps, completed_at) values ($1, $2, $3, $4, $5::int, $6::set_type, $7, $8, ($9::date + time '07:10') at time zone 'Europe/London' + $5::int * interval '2 minutes')",
          [randomUUID(), sid, ids.a, ex, i, type, load, reps, d]);
    };
    await session(day(-70), [[100, 5, "working"]]);
    await session(day(-40), [[105, 5, "working"], [200, 5, "warmup"]]); // the warm-up never counts
    await session(day(-10), [[110, 5, "working"], [130, 3, "restpause"]]);
    await su.query("insert into checkin (id, client_id, template_version_id, due_on, submitted_at, answers, status, reviewed_at, coach_reply, reply_extras) select gen_random_uuid(), $1, v.id, $2::date, ($2::date + time '09:00') at time zone 'Europe/London', '{}', 'submitted', ($2::date + time '19:00') at time zone 'Europe/London', 'Nice', '{\"loom\":\"https://www.loom.com/embed/0123456789abcdef0123456789abcdef\"}' from checkin_template_version v where v.tier_id = $3 and v.status = 'published' limit 1",
      [ids.a, day(-20), ids.tier]);

    const d = await ins.insights(rhys, "90d");
    expect(d.clients.active + d.clients.paused).toBeGreaterThanOrEqual(1);
    expect(d.clients.invited).toBe(1); // Bea, never joined
    expect(d.clients.now.left).toBe(0); // Cal never joined, so archiving them isn't someone leaving
    expect(d.checkins.now.replies).toBe(1);
    expect(d.checkins.now.medianHours).toBe(10);
    expect(d.checkins.now.loomPct).toBe(100);
    // 105 beat 100 in its month, 110 beat 105; the first month's never a PR
    const prs = d.results.prs.months.reduce((n, m) => n + m.n, 0);
    expect(prs).toBe(2);
    const rows = await db.asUser(rhys, (c) => db.all<{ client_id: string | null; up0: number | null; of0: number | null }>(c, "select client_id, up0, of0 from insights_sets($1::date, $2::date) where client_id is not null", [`${day(-365).slice(0, 7)}-01`, today]));
    expect(rows).toEqual([{ client_id: ids.a, up0: 1, of0: 1 }]);
  });

  it("stores tier prices for Rhys only and estimates from them", async () => {
    expect((await ins.setTierPrice(rhys, ids.tier!, 12000)).ok).toBe(true);
    const d = await ins.insights(rhys, "30d");
    expect(d.money.tiers.find((t) => t.id === ids.tier)?.pence).toBe(12000);
    expect(d.money.estimate.monthlyPence).toBe(12000 * d.money.estimate.priced);
  });

  it("gives a client nothing: no functions, no prices, no status log, no page and no export", async () => {
    for (const sql of [
      "select * from insights_mine()",
      "select * from insights_weekly('2020-01-01')",
      "select * from insights_checkins('2020-01-01', '{}')",
      "select * from insights_sets('2020-01-01', current_date)",
      "select * from insights_goal_hits()",
      "select * from tier_price",
      "select * from client_status_change",
    ]) {
      expect((await db.asUser(wa, (c) => c.query(sql))).rowCount, sql).toBe(0);
    }
    await expect(db.asUser(wa, (c) => c.query("insert into tier_price (tier_id, coach_id, monthly_pence) values ($1, $2, 1)", [ids.tier, rhys.userId]))).rejects.toThrow();
    await expect(ins.insights(wa, "90d")).rejects.toThrow();
    expect((await ins.setTierPrice(wa, ids.tier!, 1)).ok).toBe(false);
    await expect(ins.exportCsv(wa, "clients")).rejects.toThrow();

    const { GET } = await import("../../app/api/rhys/insights/route");
    const get = () => GET(new Request("http://localhost:3000/api/rhys/insights?table=clients"));
    jar = aJar;
    expect((await get()).status).toBe(403);
    jar = new Map();
    expect((await get()).status).toBe(401);
    jar = rhysJar;
    const ok = await get();
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toMatch(/text\/csv/);
    const csv = await ok.text();
    expect(csv.split("\r\n")[0]).toBe('"Name","Full name","Tier","Status","Started","Left","Months with Rhys"');
    expect(csv).toContain('"Cal"');
    expect(csv).not.toMatch(/@example\.test/);
    expect((await GET(new Request("http://localhost:3000/api/rhys/insights?table=nope"))).status).toBe(400);
  });
});
