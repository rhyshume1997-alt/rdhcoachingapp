/**
 * Moving up against a real Postgres: the daily check moves a ready client up one tier and tells
 * Rhys, once a London day, never two tiers, never someone paused or not joined; tier changes reset
 * the time and the tick and are logged by Postgres; and RLS keeps the settings and moves to the right
 * people. Needs TEST_DATABASE_URL (see live.db.test.ts). Synthetic data only.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import pg from "pg";

const ADMIN = process.env.TEST_DATABASE_URL;
const DB = `${process.env.TEST_DB_NAME ?? "rdh_live_test"}_ladder`;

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

describe.skipIf(!ADMIN)("Moving up against Postgres", () => {
  let auth: typeof import("../auth");
  let coach: typeof import("../live/coach");
  let ladder: typeof import("../live/ladder");
  let crypto: typeof import("../crypto");
  let seed: typeof import("../seed");
  let db: typeof import("../db");
  let su: pg.Client;
  const rhysJar: Jar = new Map();
  let rhys: { userId: string; role: "coach" };
  const who: Record<string, { userId: string; role: "client"; clientId: string }> = {};
  const ids: Record<string, string> = {};
  let tiers: { id: string; name: string }[] = [];
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
  const day = (n: number, from = today) => { const t = new Date(`${from}T12:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
  const weekday = (d: string) => ((new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
  // mid-morning in London, and before the check starts (07:30), whatever the time of year
  const morning = new Date(`${today}T10:00:00Z`);
  const early = new Date(`${today}T05:00:00Z`);

  const tierOf = async (cid: string) => (await su.query("select tier_id, tier_understood_at is not null ticked, tier_since from client where id = $1", [cid])).rows[0] as { tier_id: string; ticked: boolean; tier_since: Date };

  /** Ten weeks of doing everything: 3 sessions a week, every habit, every check-in on its day, "Bang on most days". */
  async function goodLogs(cid: string, tierId: string) {
    // midday on the London date 70 days back, so it's 10 weeks at any hour (now() - 70 days can land
    // on the next London day late in the evening, across a clock change)
    await su.query("update client set tier_since = $2::timestamptz where id = $1", [cid, `${day(-70)}T12:00:00Z`]);
    const habits = (await su.query("select id, body from habit_plan_version where tier_id = $1 and status = 'published'", [tierId])).rows[0] as { id: string; body: { id: string }[] } | undefined;
    const form = (await su.query("select id, body from checkin_template_version where tier_id = $1 and status = 'published'", [tierId])).rows[0] as { id: string; body: { dueDay: number } };
    for (let n = 70; n >= 1; n--) {
      const d = day(-n);
      if ([1, 3, 5].includes(weekday(d)))
        await su.query("insert into workout_session (id, client_id, title_snapshot, status, started_at, finished_at) values ($1, $2, 'Full body', 'finished', ($3::date + time '07:00') at time zone 'Europe/London', ($3::date + time '08:00') at time zone 'Europe/London')", [randomUUID(), cid, d]);
      for (const h of habits?.body ?? [])
        await su.query("insert into habit_log (client_id, day, habit_key, plan_version_id, done) values ($1, $2, $3, $4, true) on conflict do nothing", [cid, d, h.id, habits!.id]);
      if (weekday(d) === form.body.dueDay)
        await su.query("insert into checkin (id, client_id, template_version_id, due_on, submitted_at, answers, status) values ($1, $2, $3, $4, ($4::date + time '09:00') at time zone 'Europe/London', $5, 'submitted')",
          [randomUUID(), cid, form.id, d, JSON.stringify({ adherence: "Bang on most days" })]).catch(() => {}); // already in for that week
    }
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
    ladder = await import("../live/ladder");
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

  it("sets Rhys up with clients who've joined, one who's paused and one who hasn't joined", async () => {
    jar = rhysJar;
    const r = await auth.setupStart({ token: process.env.SETUP_TOKEN!, name: "Rhys", email: "rhys@example.test", password: "a-long-test-password" });
    if (!r.ok) throw new Error(r.error);
    expect(await auth.setupFinish(process.env.SETUP_TOKEN!, crypto.totpAt(r.secret, crypto.stepOf(Date.now())), seed.seedCoach)).toEqual({ ok: true });
    const s = await auth.getSession();
    rhys = { userId: s!.userId, role: "coach" };
    tiers = (await coach.loadSetup(rhys)).setup.tiers.map((t) => ({ id: t.id, name: t.name }));
    expect(tiers.length).toBeGreaterThan(2);
    for (const [k, name] of [["ash", "Ash"], ["bea", "Bea"], ["cal", "Cal"], ["dee", "Dee"]] as const) {
      const c = await coach.createClient(rhys, { name, email: `${k}@example.test`, tierId: tiers[0]!.id });
      if (!c.ok) throw new Error(c.error);
      ids[k] = c.id;
      const t = { proteinG: 160, carbsG: 200, fatG: 70 };
      expect((await coach.saveTargets(rhys, c.id, { training: { ...t, daysPerWeek: 3 }, rest: { ...t, daysPerWeek: 4 } })).ok).toBe(true);
    }
    for (const k of ["ash", "bea", "dee"]) {
      const inv = await auth.makeInvite(rhys, ids[k]!);
      if (!inv.ok) throw new Error(inv.error);
      jar = new Map();
      expect((await auth.acceptInvite(inv.token)).ok).toBe(true);
      const sc = await auth.getSession();
      who[k] = { userId: sc!.userId, role: "client", clientId: sc!.clientId! };
      // they joined ten weeks ago
      await su.query("update client_invite set used_at = now() - interval '71 days' where client_id = $1", [ids[k]]);
    }
    jar = rhysJar;
    for (const k of ["ash", "bea", "cal", "dee"]) await goodLogs(ids[k]!, tiers[0]!.id);
    expect((await coach.updateClient(rhys, ids.bea!, { status: "paused" })).ok).toBe(true);
  });

  it("works out each rule from the logs, and won't move anyone until Rhys ticks", async () => {
    const l = await ladder.clientLadder(rhys, ids.ash!);
    expect(l!.tier!.id).toBe(tiers[0]!.id);
    expect(l!.next!.id).toBe(tiers[1]!.id);
    expect(l!.status.rules.map((r) => [r.id, r.state])).toEqual([
      ["time", "pass"], ["checkins", "pass"], ["sessions", "pass"], ["habits", "pass"], ["adherence", "pass"], ["understands", "fail"],
    ]);
    expect(l!.status.rules[1]!.text).toMatch(/^Check-ins on time: [78] of the last 8\. Needs 7\.$/);
    expect(l!.status.ready).toBe(false);
    expect((await ladder.ladderTick(rhys, morning)).moved).toBe(0);
    expect(await tierOf(ids.ash!)).toMatchObject({ tier_id: tiers[0]!.id });
  });

  it("moves a ready client up one tier once a day, logs why, resets the time and tick, and tells Rhys with no health data", async () => {
    // the ones that didn't get checked above (nobody was ticked) can be checked today
    for (const k of ["ash", "bea", "cal", "dee"]) expect((await ladder.setUnderstands(rhys, ids[k]!, true)).ok).toBe(true);
    expect((await ladder.clientLadder(rhys, ids.ash!))!.status.ready).toBe(true);
    // before 07:30 London: nothing yet
    expect(await ladder.ladderTick(rhys, early)).toEqual({ checked: 0, moved: 0 });

    const r = await ladder.ladderTick(rhys, morning);
    expect(r.moved).toBe(2); // Ash and Dee; Bea's paused, Cal hasn't joined
    const ash = await tierOf(ids.ash!);
    expect(ash.tier_id).toBe(tiers[1]!.id);
    expect(ash.ticked).toBe(false);
    expect(Date.now() - ash.tier_since.getTime()).toBeLessThan(60_000);
    expect((await tierOf(ids.bea!)).tier_id).toBe(tiers[0]!.id);
    expect((await tierOf(ids.cal!)).tier_id).toBe(tiers[0]!.id);

    const moves = (await su.query("select from_tier_id, to_tier_id, to_tier_name, direction, how, reasons, coach_seen_at from client_tier_move where client_id = $1", [ids.ash])).rows;
    expect(moves).toHaveLength(1);
    expect(moves[0]).toMatchObject({ from_tier_id: tiers[0]!.id, to_tier_id: tiers[1]!.id, to_tier_name: tiers[1]!.name, direction: "up", how: "auto", coach_seen_at: null });
    expect(moves[0].reasons).toHaveLength(6);
    expect(moves[0].reasons[0]).toMatch(/^Time on .+: 10 weeks\. Needs 8\.$/);

    const notes = (await su.query("select title, body, dedupe_key from notification where kind = 'coach_moved_up' order by title")).rows;
    expect(notes.map((n) => n.title)).toEqual([`Ash moved up to ${tiers[1]!.name}.`.slice(0, 60), `Dee moved up to ${tiers[1]!.name}.`.slice(0, 60)]);
    expect(notes[0].body).toBe("Their new check-in and habits start now.");
    expect((await su.query("select count(*)::int n from tier_ladder_check where checked_on = $1", [today])).rows[0].n).toBe(2);
  });

  it("never moves anyone twice in a day, or more than one tier, even if everything's put back", async () => {
    // put Ash straight back in line for the next tier: ticked, ten good weeks on this one, today's check forgotten
    await goodLogs(ids.ash!, tiers[1]!.id);
    await ladder.setUnderstands(rhys, ids.ash!, true);
    await su.query("delete from tier_ladder_check");
    expect((await ladder.clientLadder(rhys, ids.ash!))!.status.ready).toBe(true);
    // the check runs again, but Postgres has already had Ash move up on their own today
    expect((await ladder.ladderTick(rhys, morning)).moved).toBe(0);
    expect((await tierOf(ids.ash!)).tier_id).toBe(tiers[1]!.id);
    // and straight in SQL, as Rhys: refused the same way
    const again = await db.asUser(rhys, (c) => db.one<{ id: string | null }>(c, "select ladder_move($1, $2, 1, 'auto', '[]') id", [ids.ash, tiers[1]!.id]));
    expect(again!.id).toBeNull();
    // a stale "from" never moves anyone: they're not on tier 1 any more
    const stale = await db.asUser(rhys, (c) => db.one<{ id: string | null }>(c, "select ladder_move($1, $2, 1, 'coach', '[]') id", [ids.ash, tiers[0]!.id]));
    expect(stale!.id).toBeNull();
    expect((await su.query("select count(*)::int n from client_tier_move where client_id = $1", [ids.ash])).rows[0].n).toBe(1);
    // the once-a-day index is the backstop under it all
    await expect(su.query("insert into client_tier_move (client_id, coach_id, to_tier_id, to_tier_name, direction, how) values ($1, $2, $3, 'x', 'up', 'auto')", [ids.ash, rhys.userId, tiers[2]!.id])).rejects.toThrow(/client_tier_move_auto_daily/);
  });

  it("does nothing when Rhys switches it off", async () => {
    await su.query("delete from tier_ladder_check");
    const s = await ladder.ladderSettings(rhys);
    expect(s.settings.on).toBe(true);
    expect((await ladder.saveLadderSettings(rhys, { ...s.settings, on: false })).ok).toBe(true);
    await su.query("update client set tier_since = $2::timestamptz where id = $1", [ids.dee, `${day(-70)}T12:00:00Z`]);
    await ladder.setUnderstands(rhys, ids.dee!, true);
    await su.query("delete from client_tier_move where client_id = $1", [ids.dee]); // as if Dee hadn't moved today
    expect(await ladder.ladderTick(rhys, morning)).toEqual({ checked: 0, moved: 0 });
    expect((await ladder.saveLadderSettings(rhys, { ...s.settings, on: true, rules: { ...s.settings.rules, weeksOnTier: 99 } })).ok).toBe(false);
    expect((await ladder.saveLadderSettings(rhys, { ...s.settings, on: true, rules: { ...s.settings.rules, weeksOnTier: 20 } })).ok).toBe(true);
    expect((await ladder.ladderTick(rhys, morning)).moved).toBe(0); // 10 weeks isn't 20
    expect((await ladder.ladderSettings(rhys)).settings.rules.weeksOnTier).toBe(20);
  });

  it("lets Rhys move people up and down by hand, one step, logged as his, and not on his Today", async () => {
    const down = await ladder.moveTier(rhys, ids.cal!, -1);
    expect(down).toEqual({ ok: false, error: "They're on the first tier." });
    const up = await ladder.moveTier(rhys, ids.cal!, 1);
    expect(up).toEqual({ ok: true, tier: tiers[1]!.name });
    const m = (await su.query("select how, direction, coach_seen_at is not null seen from client_tier_move where client_id = $1", [ids.cal])).rows;
    expect(m).toEqual([{ how: "coach", direction: "up", seen: true }]);
    expect((await tierOf(ids.cal!)).ticked).toBe(false);
    // the tier picker on their page is logged too
    expect((await coach.updateClient(rhys, ids.cal!, { tierId: tiers[0]!.id })).ok).toBe(true);
    expect((await su.query("select direction, how from client_tier_move where client_id = $1 order by moved_at desc limit 1", [ids.cal])).rows[0]).toEqual({ direction: "down", how: "coach" });
    const top = tiers[tiers.length - 1]!;
    await su.query("update client set tier_id = $2 where id = $1", [ids.cal, top.id]);
    expect(await ladder.moveTier(rhys, ids.cal!, 1)).toEqual({ ok: false, error: "They're on the top tier." });
    // Today lists only the moves the app made, until Rhys taps Got it
    const board = await db.asUser(rhys, (c) => ladder.movedUpForRhys(c));
    expect(board.map((x) => x.name)).toEqual(["Ash"]); // Dee's move was taken out above
    expect((await ladder.seenMovesUp(rhys, board.map((x) => x.id))).ok).toBe(true);
    expect(await db.asUser(rhys, (c) => ladder.movedUpForRhys(c))).toEqual([]);
  });

  it("keeps the settings and moves away from clients, and Rhys away from other coaches' clients", async () => {
    const ash = who.ash!;
    // a client reads no settings and can't write any
    expect(await db.asUser(ash, (c) => db.all(c, "select * from tier_ladder_setting"))).toEqual([]);
    await expect(db.asUser(ash, (c) => c.query("insert into tier_ladder_setting (coach_id, enabled) values ($1, false)", [rhys.userId]))).rejects.toThrow();
    // only their own moves, and they can't make one or write one
    const mine = await db.asUser(ash, (c) => db.all<{ client_id: string }>(c, "select client_id from client_tier_move"));
    expect(mine.length).toBe(1);
    expect(mine.every((x) => x.client_id === ids.ash)).toBe(true);
    await expect(db.asUser(ash, (c) => c.query("select ladder_move($1, $2, 1, 'coach', '[]')", [ids.ash, tiers[1]!.id]))).rejects.toThrow(/only Rhys/);
    await expect(db.asUser(ash, (c) => c.query("insert into client_tier_move (client_id, coach_id, to_tier_id, to_tier_name, direction, how) values ($1, $2, $3, 'x', 'up', 'coach')", [ids.ash, rhys.userId, tiers[2]!.id]))).rejects.toThrow(/permission denied/);
    await expect(db.asUser(ash, (c) => c.query("update client_tier_move set coach_seen_at = now()"))).rejects.toThrow(/only Rhys/);
    await expect(db.asUser(ash, (c) => c.query("update client set tier_understood_at = now() where id = $1", [ids.ash]))).resolves.toMatchObject({ rowCount: 0 });
    // the one line on Today, once
    const line = await ladder.myMoveUp(ash);
    expect(line).toEqual({ id: expect.any(String), tier: tiers[1]!.name });
    expect((await ladder.seeMyMove(ash, line!.id)).ok).toBe(true);
    expect(await ladder.myMoveUp(ash)).toBeNull();
    // Bea, paused, never moved, so has nothing to see
    expect(await ladder.myMoveUp(who.bea!)).toBeNull();

    // another coach's client: Rhys can't see, tick or move them
    const other = randomUUID(), otherTier = randomUUID(), otherTier2 = randomUUID(), otherClient = randomUUID();
    await su.query("insert into app_user (id, email, name, role) values ($1, 'other@example.test', 'Other', 'coach')", [other]);
    await su.query("insert into coach (user_id) values ($1)", [other]);
    await su.query("insert into coaching_tier (id, coach_id, name, sort) values ($1, $3, 'One', 0), ($2, $3, 'Two', 1)", [otherTier, otherTier2, other]);
    await su.query("insert into client (id, coach_id, preferred_name, tier_id, status) values ($1, $2, 'Zed', $3, 'active')", [otherClient, other, otherTier]);
    expect(await ladder.clientLadder(rhys, otherClient)).toBeNull();
    expect(await ladder.moveTier(rhys, otherClient, 1)).toEqual({ ok: false, error: "Put them on a tier first." });
    expect((await ladder.setUnderstands(rhys, otherClient, true)).ok).toBe(false);
    const moved = await db.asUser(rhys, (c) => db.one<{ id: string | null }>(c, "select ladder_move($1, $2, 1, 'coach', '[]') id", [otherClient, otherTier]));
    expect(moved!.id).toBeNull();
    expect((await su.query("select tier_id from client where id = $1", [otherClient])).rows[0].tier_id).toBe(otherTier);
    await su.query("update client set tier_id = $2 where id = $1", [otherClient, otherTier2]);
    expect(await db.asUser(rhys, (c) => db.all(c, "select * from client_tier_move where client_id = $1", [otherClient]))).toEqual([]);
    // the app never sets tier_since itself
    await db.asUser(rhys, (c) => c.query("update client set tier_since = now() - interval '400 days' where id = $1", [ids.cal]));
    expect(Date.now() - (await tierOf(ids.cal!)).tier_since.getTime()).toBeLessThan(3_600_000);
    // and nobody rewrites a move: Rhys can stamp his "seen" and nothing else
    await expect(db.asUser(rhys, (c) => c.query("update client_tier_move set reasons = '[]', to_tier_name = 'x'"))).rejects.toThrow(/permission denied/);
    await expect(db.asUser(rhys, (c) => c.query("delete from client_tier_move"))).rejects.toThrow(/permission denied/);
    await expect(db.asUser(rhys, (c) => c.query("update client_tier_move set client_seen_at = now()"))).rejects.toThrow(/only the client/);
  });
});
