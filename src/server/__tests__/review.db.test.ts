/**
 * Check-in review against a real Postgres: Rhys's saved replies (coach_snippet) are his alone, so a
 * client can't read or write them and another coach can't touch his; and the review page's own
 * reads (last week's form and photos beside each check-in, the week's numbers strip) only reach
 * Rhys's own clients. Needs TEST_DATABASE_URL (see live.db.test.ts). Synthetic data only.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import pg from "pg";

const ADMIN = process.env.TEST_DATABASE_URL;
const DB = `${process.env.TEST_DB_NAME ?? "rdh_live_test"}_rev`;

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

describe.skipIf(!ADMIN)("Check-in review against Postgres", () => {
  let auth: typeof import("../auth");
  let coach: typeof import("../live/coach");
  let snippets: typeof import("../live/snippets");
  let review: typeof import("../live/review");
  let focus: typeof import("../live/focus");
  let client: typeof import("../live/client");
  let crypto: typeof import("../crypto");
  let seed: typeof import("../seed");
  let db: typeof import("../db");
  let su: pg.Client;
  const rhysJar: Jar = new Map();
  let rhys: { userId: string; role: "coach" };
  let other: { userId: string; role: "coach" };
  let ash: { userId: string; role: "client"; clientId: string };
  const ids: Record<string, string> = {};
  const london = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
  const plusDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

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
    snippets = await import("../live/snippets");
    review = await import("../live/review");
    focus = await import("../live/focus");
    client = await import("../live/client");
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

  it("sets up Rhys with a client who's joined, and a second coach with nothing to do with Rhys", async () => {
    jar = rhysJar;
    const r = await auth.setupStart({ token: process.env.SETUP_TOKEN!, name: "Rhys", email: "rhys@example.test", password: "a-long-test-password" });
    if (!r.ok) throw new Error(r.error);
    expect(await auth.setupFinish(process.env.SETUP_TOKEN!, crypto.totpAt(r.secret, crypto.stepOf(Date.now())), seed.seedCoach)).toEqual({ ok: true });
    const s = await auth.getSession();
    rhys = { userId: s!.userId, role: "coach" };
    const { setup } = await coach.loadSetup(rhys);
    ids.tier = setup.tiers[0]!.id;
    const c = await coach.createClient(rhys, { name: "Ash", email: "ash@example.test", tierId: ids.tier! });
    if (!c.ok) throw new Error(c.error);
    ids.ash = c.id;
    const inv = await auth.makeInvite(rhys, c.id);
    if (!inv.ok) throw new Error(inv.error);
    jar = new Map();
    expect((await auth.acceptInvite(inv.token)).ok).toBe(true);
    const sc = await auth.getSession();
    ash = { userId: sc!.userId, role: "client", clientId: sc!.clientId! };
    jar = rhysJar;

    const otherId = crypto.uuid();
    await su.query("insert into app_user (id, email, name, role) values ($1, 'other.coach@example.test', 'Other', 'coach')", [otherId]);
    await su.query("insert into coach (user_id) values ($1)", [otherId]);
    other = { userId: otherId, role: "coach" };
  });

  it("saves, lists, renames and deletes Rhys's saved replies", async () => {
    expect(await snippets.saveSnippet(rhys, { title: " ", body: "Nothing" })).toMatchObject({ ok: false });
    expect(await snippets.saveSnippet(rhys, { title: "Deload", body: " " })).toMatchObject({ ok: false });
    const a = await snippets.saveSnippet(rhys, { title: "Deload week", body: "Easy week this week. Same weights, one set fewer." });
    const b = await snippets.saveSnippet(rhys, { title: "Steps", body: "Let's get the steps back up this week." });
    if (!a.ok || !b.ok) throw new Error("didn't save");
    ids.snip = a.id;
    expect((await snippets.listSnippets(rhys)).map((x) => x.title)).toEqual(["Deload week", "Steps"]);
    expect(await snippets.saveSnippet(rhys, { id: a.id, title: "Deload", body: "Easy week." })).toEqual({ ok: true, id: a.id });
    expect((await snippets.listSnippets(rhys))[0]).toEqual({ id: a.id, title: "Deload", body: "Easy week." });
    expect(await snippets.deleteSnippet(rhys, b.id)).toEqual({ ok: true });
    expect((await snippets.listSnippets(rhys)).map((x) => x.id)).toEqual([a.id]);
    // Postgres holds the line on length too
    await expect(db.asUser(rhys, (c) => c.query("insert into coach_snippet (id, coach_id, title, body) values ($1, $2, '', 'x')", [crypto.uuid(), rhys.userId]))).rejects.toThrow();
  });

  it("a client can't read, add, change or delete a saved reply", async () => {
    expect((await db.asUser(ash, (c) => c.query("select * from coach_snippet"))).rowCount).toBe(0);
    expect(await snippets.listSnippets(ash)).toEqual([]);
    expect(await snippets.saveSnippet(ash, { title: "Mine", body: "Mine" })).toMatchObject({ ok: false });
    await expect(db.asUser(ash, (c) => c.query("insert into coach_snippet (id, coach_id, title, body) values ($1, $2, 'x', 'y')", [crypto.uuid(), rhys.userId]))).rejects.toThrow();
    expect((await db.asUser(ash, (c) => c.query("update coach_snippet set body = 'changed'"))).rowCount).toBe(0);
    expect((await db.asUser(ash, (c) => c.query("delete from coach_snippet"))).rowCount).toBe(0);
    expect((await su.query("select body from coach_snippet where id = $1", [ids.snip])).rows[0].body).toBe("Easy week.");
  });

  it("another coach can't read, change or delete Rhys's, or put one in his name", async () => {
    expect((await db.asUser(other, (c) => c.query("select * from coach_snippet"))).rowCount).toBe(0);
    expect(await snippets.listSnippets(other)).toEqual([]);
    expect(await snippets.saveSnippet(other, { id: ids.snip!, title: "Taken", body: "Taken" })).toMatchObject({ ok: false });
    expect(await snippets.deleteSnippet(other, ids.snip!)).toEqual({ ok: false });
    expect((await db.asUser(other, (c) => c.query("update coach_snippet set body = 'changed'"))).rowCount).toBe(0);
    expect((await db.asUser(other, (c) => c.query("delete from coach_snippet"))).rowCount).toBe(0);
    await expect(db.asUser(other, (c) => c.query("insert into coach_snippet (id, coach_id, title, body) values ($1, $2, 'x', 'y')", [crypto.uuid(), rhys.userId]))).rejects.toThrow();
    // their own are theirs, and Rhys doesn't see them
    expect(await snippets.saveSnippet(other, { title: "Theirs", body: "Their words" })).toMatchObject({ ok: true });
    expect((await snippets.listSnippets(rhys)).map((x) => x.title)).toEqual(["Deload"]);
    expect((await su.query("select count(*)::int n from coach_snippet")).rows[0].n).toBe(2);
  });

  it("shows each check-in beside last week's form and photos, and the week's numbers, to Rhys only", async () => {
    const v = (await su.query("select id, body from checkin_template_version where tier_id = $1 and status = 'published'", [ids.tier])).rows[0];
    expect(v).toBeTruthy();
    const qid = (v.body.sections as { questions: { id: string }[] }[]).flatMap((s) => s.questions)[0]!.id;
    const today = london();
    ids.prev = crypto.uuid(); ids.now = crypto.uuid();
    await su.query(`insert into checkin (id, client_id, template_version_id, due_on, submitted_at, answers, status) values
      ($1, $3, $4, $5, now() - interval '7 days', $6, 'submitted'), ($2, $3, $4, $7, now(), $8, 'submitted')`,
    [ids.prev, ids.now, ids.ash, v.id, plusDays(today, -7), JSON.stringify({ [qid]: "last" }), today, JSON.stringify({ [qid]: "this" })]);

    const rows = await coach.listCheckins(rhys, { waitingOnly: true });
    const now = rows.find((r) => r.id === ids.now)!;
    expect(now.answers[qid]).toBe("this");
    expect(now.prevAnswers?.[qid]).toBe("last");
    expect(now.prevTemplate?.sections.flatMap((s) => s.questions).some((q) => q.id === qid)).toBe(true);
    expect(now.prevPhotos).toEqual([]);
    const first = rows.find((r) => r.id === ids.prev)!;
    expect(first.prevTemplate).toBeNull();
    expect(first.prevPhotos).toEqual([]);

    const strips = await review.weekStrips(rhys, [ids.now!, ids.prev!]);
    expect(strips.get(ids.now!)).toMatchObject({ from: plusDays(today, -6), to: today });
    expect(strips.get(ids.prev!)?.to).toBe(plusDays(today, -7));
    // nobody else gets them: not the client, not another coach
    expect((await review.weekStrips(other, [ids.now!])).size).toBe(0);
    expect((await review.weekStrips(ash as never, [ids.now!])).size).toBe(0);
    expect(await coach.listCheckins(other, { waitingOnly: true })).toEqual([]);
  });

  /* ------------------------------ the focus that goes out with a reply ------------------------------ */

  const LOOM = `https://www.loom.com/share/${"ab12".repeat(8)}`;
  const mine = async () => (await client.myCheckins(ash)).find((x) => x.id === ids.prev)!;

  it("a private note never reaches the client, and nothing goes out unless it's asked for", async () => {
    expect(await review.saveFocus(rhys, ids.prev!, "Seems flat. Check sleep.", "manual", null)).toBe(true);
    expect(await coach.replyToCheckin(rhys, ids.prev!, "Good week.", undefined, LOOM, undefined, { body: "Hit protein", kind: "habit", ref: "made_up", target: 5, loomAt: null })).toEqual({ ok: false, error: "That habit isn't on their plan. Pick another." });
    // the reply waited with it: nothing was saved
    expect((await su.query("select coach_reply from checkin where id = $1", [ids.prev])).rows[0].coach_reply).toBeNull();
    expect(await coach.replyToCheckin(rhys, ids.prev!, "Good week.", undefined, LOOM)).toEqual({ ok: true });
    expect(await mine()).toMatchObject({ reply: "Good week.", focus: null });
    expect((await db.asUser(ash, (c) => c.query("select * from review_focus"))).rowCount).toBe(0);
    expect(JSON.stringify([await client.getToday(ash), await client.myCheckins(ash)])).not.toMatch(/Seems flat/);
  });

  it("publishes one focus, linked to the video, that only this client can read and only Rhys can write", async () => {
    const f = { body: "Protein with breakfast", kind: "habit" as const, ref: "h_protein", target: 5, loomAt: 80 };
    expect(await coach.replyToCheckin(rhys, ids.prev!, "Good week.", undefined, undefined, undefined, f)).toEqual({ ok: true });
    expect((await mine()).focus).toMatchObject({ ...f, from: london(), href: "/app#habits", action: "Open your habits" });
    expect((await client.getToday(ash)).reply?.focus).toMatchObject({ body: f.body });
    await expect(db.asUser(ash, (c) => c.query("insert into published_focus (checkin_id, client_id, body, kind, starts_on) values ($1, $2, 'x', 'other', current_date)", [ids.now, ids.ash]))).rejects.toThrow();
    expect((await db.asUser(ash, (c) => c.query("update published_focus set body = 'x'"))).rowCount).toBe(0);
    expect((await db.asUser(other, (c) => c.query("select * from published_focus"))).rowCount).toBe(0);
    expect((await coach.replyToCheckin(other, ids.prev!, "Mine now", undefined, undefined, undefined, f)).ok).toBe(false);
    // no video on that reply, no video time
    expect(await coach.replyToCheckin(rhys, ids.now!, "Hello", undefined, undefined, undefined, f)).toMatchObject({ ok: false });
    // editing the words alone leaves it, and changing it later keeps its seven days
    await su.query("update published_focus set starts_on = starts_on - 3");
    expect(await coach.replyToCheckin(rhys, ids.prev!, "Good week, Ash.")).toEqual({ ok: true });
    expect(await coach.replyToCheckin(rhys, ids.prev!, "Good week, Ash.", undefined, undefined, undefined, { ...f, target: 4 })).toEqual({ ok: true });
    expect((await mine()).focus).toMatchObject({ target: 4, from: plusDays(london(), -3) });
  });

  it("comes back at the next review with what was logged, and gaps kept apart from misses", async () => {
    const t = london(), from = plusDays(t, -6);
    await su.query("update published_focus set starts_on = $1", [from]);
    const pv = (await su.query("select id from habit_plan_version where status = 'published' limit 1")).rows[0].id;
    await su.query("alter table habit_log disable trigger all");
    for (const [d, key, done] of [[0, "h_protein", true], [1, "h_protein", true], [2, "h_steps", true]] as const) await su.query("insert into habit_log (client_id, day, habit_key, plan_version_id, done) values ($1,$2,$3,$4,$5)", [ids.ash, plusDays(from, d), key, pv, done]);
    await su.query("alter table habit_log enable trigger all");
    await su.query("insert into habit_day_done (client_id, day) values ($1, $2)", [ids.ash, plusDays(from, 2)]);
    const item = (await review.inboxIndex(rhys)).find((x) => x.id === ids.now)!;
    const r = await focus.focusForReview(rhys, item);
    // day 3 was finished with protein left unticked: an answer. Days 4 to 7: nothing at all
    expect(r.last!.days.map((d) => d.state)).toEqual(["hit", "hit", "short", "none", "none", "none", "none"]);
    expect(r.now).toBeNull();
    expect((await focus.focusForReview(other, item)).last).toBeNull();
    // the client's own view doesn't count today against them while it's still going
    expect((await mine()).focus!.days.at(-1)!.state).toBe("todo");
  });

  it("food: part of a day is neither a hit nor a miss", async () => {
    const from = plusDays(london(), -6), v = crypto.uuid();
    await su.query("insert into nutrition_target_version (id, client_id, version, status, created_by, effective_from) values ($1,$2,1,'published',$3,current_date - 30)", [v, ids.ash, rhys.userId]);
    for (const d of ["training", "rest"]) await su.query("insert into nutrition_day_target (version_id, client_id, day_type, protein_g, carbs_g, fat_g, days_per_week) values ($1,$2,$3,150,200,60,3)", [v, ids.ash, d]);
    expect(await coach.replyToCheckin(rhys, ids.prev!, "Good week, Ash.", undefined, undefined, undefined, { body: "Protein first", kind: "protein", ref: null, target: 5, loomAt: null })).toEqual({ ok: true });
    await su.query("alter table nutrition_entry disable trigger user"); await su.query("alter table nutrition_log disable trigger user"); await su.query("alter table food_day_done disable trigger user");
    for (const [d, g] of [[0, 152], [1, 80], [2, 60]]) await su.query("insert into nutrition_log (client_id, day, protein_g, carbs_g, fat_g) values ($1,$2,$3,100,30)", [ids.ash, plusDays(from, d!), g]);
    await su.query("insert into food_day_done (client_id, day) values ($1,$2)", [ids.ash, plusDays(from, 1)]);
    const item = (await review.inboxIndex(rhys)).find((x) => x.id === ids.now)!;
    expect((await focus.focusForReview(rhys, item)).last!.days.map((d) => d.state)).toEqual(["hit", "short", "part", "none", "none", "none", "none"]);
    // and it can be taken down again
    expect(await coach.replyToCheckin(rhys, ids.prev!, "Good week, Ash.", undefined, undefined, undefined, null)).toEqual({ ok: true });
    expect((await mine()).focus).toBeNull();
  });
});
