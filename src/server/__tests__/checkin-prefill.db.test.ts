/**
 * The check-in's "From your logs this week" and "Same as last week" against a real Postgres: worked
 * out from the client's own weigh-ins, steps, sessions (capped at planned) and habit ticks over the
 * last 7 days, and their own last check-in. RLS keeps another client's rows out even if their id is
 * asked for. Needs TEST_DATABASE_URL (see live.db.test.ts). Synthetic data only.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import pg from "pg";

const ADMIN = process.env.TEST_DATABASE_URL;
const DB = `${process.env.TEST_DB_NAME ?? "rdh_live_test"}_ciprefill`;

type Jar = Map<string, string>;
let jar: Jar = new Map();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (k: string) => (jar.has(k) ? { name: k, value: jar.get(k)! } : undefined),
    set: (k: string, v: string) => void jar.set(k, v),
    delete: (k: string) => void jar.delete(k),
  }),
  headers: async () => new Headers({ "cf-connecting-ip": "203.0.113.11", "user-agent": "vitest" }),
}));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`redirect ${to}`); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

describe.skipIf(!ADMIN)("Check-in prefill against Postgres", () => {
  let auth: typeof import("../auth");
  let coach: typeof import("../live/coach");
  let client: typeof import("../live/client");
  let help: typeof import("../live/checkin-prefill");
  let crypto: typeof import("../crypto");
  let seed: typeof import("../seed");
  let db: typeof import("../db");
  let su: pg.Client;
  const rhysJar: Jar = new Map();
  let rhys: { userId: string; role: "coach" };
  const who: Record<string, { userId: string; role: "client"; clientId: string }> = {};
  const ids: Record<string, string> = {};
  let tierId = "";
  let habitVersion = "";
  let formId = "";
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
  const day = (n: number, from = today) => { const t = new Date(`${from}T12:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };

  const habit = (cid: string, d: string, key: string, value: number | null, done = true) =>
    su.query("insert into habit_log (client_id, day, habit_key, plan_version_id, done, value) values ($1, $2, $3, $4, $5, $6) on conflict (client_id, day, habit_key) do update set value = excluded.value, done = excluded.done",
      [cid, d, key, habitVersion, done, value]);
  const session = (cid: string, d: string) =>
    su.query("insert into workout_session (id, client_id, title_snapshot, status, started_at, finished_at) values ($1, $2, 'Full body', 'finished', ($3::date + time '07:00') at time zone 'Europe/London', ($3::date + time '08:00') at time zone 'Europe/London')", [randomUUID(), cid, d]);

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
    client = await import("../live/client");
    help = await import("../live/checkin-prefill");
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

  it("sets Rhys up with two clients on a tier with a weigh-in and a steps habit", async () => {
    jar = rhysJar;
    const r = await auth.setupStart({ token: process.env.SETUP_TOKEN!, name: "Rhys", email: "rhys@example.test", password: "a-long-test-password" });
    if (!r.ok) throw new Error(r.error);
    expect(await auth.setupFinish(process.env.SETUP_TOKEN!, crypto.totpAt(r.secret, crypto.stepOf(Date.now())), seed.seedCoach)).toEqual({ ok: true });
    const s = await auth.getSession();
    rhys = { userId: s!.userId, role: "coach" };
    // a tier whose habits have the kg weigh-in and the steps number
    const hv = (await su.query(`select v.id, v.tier_id from habit_plan_version v where v.status = 'published'
      and v.body @> '[{"id":"h_weigh","kind":"log"}]' and v.body @> '[{"id":"h_steps"}]' limit 1`)).rows[0] as { id: string; tier_id: string };
    expect(hv).toBeTruthy();
    habitVersion = hv.id;
    tierId = hv.tier_id;
    formId = (await su.query("select id from checkin_template_version where tier_id = $1 and status = 'published'", [tierId])).rows[0].id;
    for (const [k, name] of [["ash", "Ash"], ["bea", "Bea"]] as const) {
      const c = await coach.createClient(rhys, { name, email: `${k}@example.test`, tierId });
      if (!c.ok) throw new Error(c.error);
      ids[k] = c.id;
      const t = { proteinG: 160, carbsG: 200, fatG: 70 };
      expect((await coach.saveTargets(rhys, c.id, { training: { ...t, daysPerWeek: 3 }, rest: { ...t, daysPerWeek: 4 } })).ok).toBe(true);
      const inv = await auth.makeInvite(rhys, c.id);
      if (!inv.ok) throw new Error(inv.error);
      jar = new Map();
      expect((await auth.acceptInvite(inv.token)).ok).toBe(true);
      const sc = await auth.getSession();
      who[k] = { userId: sc!.userId, role: "client", clientId: sc!.clientId! };
      jar = rhysJar;
      await su.query("update client set started_on = $2 where id = $1", [c.id, day(-40)]);
    }
  });

  it("averages their own weigh-ins and steps, caps sessions at planned, and counts habit ticks", async () => {
    for (const [n, kg] of [[-1, 82.6], [-2, 82.2], [-4, 82.4], [-5, 82.0], [-9, 90]] as const) await habit(ids.ash!, day(n), "h_weigh", kg);
    for (const [n, st] of [[-1, 9000], [-3, 7000], [-6, 8000]] as const) await habit(ids.ash!, day(n), "h_steps", st, st >= 8000);
    for (const n of [-1, -2, -3, -5]) await session(ids.ash!, day(n)); // four in the week, three planned
    await session(ids.ash!, day(-12));
    // Bea's numbers must never reach Ash's form
    for (const n of [-1, -2, -3]) await habit(ids.bea!, day(n), "h_weigh", 60);

    const ctx = (await client.getCheckinContext(who.ash!))!;
    const h = await help.checkinHelp(who.ash!, ctx.dueOn, today);
    expect(h.week.weighIn).toEqual({ avgKg: 82.3, days: 4 });
    expect(h.week.steps).toEqual({ avg: 8000, days: 3 });
    expect(h.week.sessions).toEqual({ done: 3, planned: 3 });
    expect(h.week.habits!.ticked).toBe(6); // four weigh-ins and the two steps days over 8,000
    expect(h.week.habits!.due).toBeGreaterThanOrEqual(6);
    expect(h.last).toBeNull();
  });

  it("brings back last week's check-in answers, and nothing older", async () => {
    const ctx = (await client.getCheckinContext(who.ash!))!;
    await su.query("insert into checkin (id, client_id, template_version_id, due_on, submitted_at, answers, status) values ($1, $2, $3, $4, ($4::date + time '09:00') at time zone 'Europe/London', $5, 'submitted')",
      [randomUUID(), ids.ash, formId, day(-21, ctx.dueOn), JSON.stringify({ energy: 3 })]);
    expect((await help.checkinHelp(who.ash!, ctx.dueOn, today)).last).toBeNull();
    await su.query("insert into checkin (id, client_id, template_version_id, due_on, submitted_at, answers, status) values ($1, $2, $3, $4, ($4::date + time '09:00') at time zone 'Europe/London', $5, 'submitted')",
      [randomUUID(), ids.ash, formId, day(-7, ctx.dueOn), JSON.stringify({ energy: 7, adherence: "Close most days" })]);
    await su.query("insert into checkin (id, client_id, template_version_id, due_on, submitted_at, answers, status) values ($1, $2, $3, $4, ($4::date + time '09:00') at time zone 'Europe/London', $5, 'submitted')",
      [randomUUID(), ids.bea, formId, day(-7, ctx.dueOn), JSON.stringify({ energy: 2 })]);
    const h = await help.checkinHelp(who.ash!, ctx.dueOn, today);
    expect(h.last).toEqual({ dueOn: day(-7, ctx.dueOn), answers: { energy: 7, adherence: "Close most days" } });
  });

  it("reads only the signed-in client's rows, even if another client's id is asked for", async () => {
    const ctx = (await client.getCheckinContext(who.ash!))!;
    const sneaky = { ...who.ash!, clientId: ids.bea! };
    const h = await help.checkinHelp(sneaky, ctx.dueOn, today);
    expect(h.week.weighIn).toBeNull();
    expect(h.week.steps).toBeNull();
    expect(h.last).toBeNull();
    // and Bea's own form has Bea's numbers only
    const b = await help.checkinHelp(who.bea!, ctx.dueOn, today);
    expect(b.week.weighIn).toEqual({ avgKg: 60, days: 3 });
    expect(b.week.sessions).toEqual({ done: 0, planned: 3 });
    expect(b.last!.answers).toEqual({ energy: 2 });
  });
});
