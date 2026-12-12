/**
 * Payments against a real Postgres: each client's own price and Stripe link (or paying another
 * way), what a client can read, a
 * month's notice through give_notice() and withdraw_notice() (with and without a billing date),
 * that nobody writes notice or Stripe's mirrors any other way, and the signed Stripe webhook.
 * Needs TEST_DATABASE_URL (see live.db.test.ts). Synthetic data only.
 */
import { createHmac } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import pg from "pg";

const ADMIN = process.env.TEST_DATABASE_URL;
const DB = `${process.env.TEST_DB_NAME ?? "rdh_live_test"}_pay`;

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

const SECRET = "whsec_test_not_a_real_secret";

describe.skipIf(!ADMIN)("Payments against Postgres", () => {
  let auth: typeof import("../auth");
  let coach: typeof import("../live/coach");
  let pay: typeof import("../live/payments");
  let today: typeof import("../live/today");
  let rem: typeof import("../live/reminders");
  let crypto: typeof import("../crypto");
  let seed: typeof import("../seed");
  let db: typeof import("../db");
  let su: pg.Client;
  const rhysJar: Jar = new Map();
  let rhys: { userId: string; role: "coach" };
  const who: Record<string, { userId: string; role: "client"; clientId: string }> = {};
  const ids: Record<string, string> = {};
  const london = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
  const plusMonths = (iso: string, n: number) => {
    const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
    const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
    return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10);
  };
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
    delete process.env.STRIPE_SECRET_KEY;
    // @ts-expect-error plain .mjs script
    const { migrate } = await import("../../../scripts/migrate.mjs");
    await migrate(process.env.DATABASE_URL);
    auth = await import("../auth");
    coach = await import("../live/coach");
    pay = await import("../live/payments");
    today = await import("../live/today");
    rem = await import("../live/reminders");
    crypto = await import("../crypto");
    seed = await import("../seed");
    db = await import("../db");
    su = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await su.connect();
  }, 60_000);

  afterAll(async () => {
    delete process.env.STRIPE_WEBHOOK_SECRET;
    await su?.end();
    await db?.pool().end();
  });

  it("sets Rhys up with three clients who've joined", async () => {
    jar = rhysJar;
    const r = await auth.setupStart({ token: process.env.SETUP_TOKEN!, name: "Rhys", email: "rhys@example.test", password: "a-long-test-password" });
    if (!r.ok) throw new Error(r.error);
    expect(await auth.setupFinish(process.env.SETUP_TOKEN!, crypto.totpAt(r.secret, crypto.stepOf(Date.now())), seed.seedCoach)).toEqual({ ok: true });
    const s = await auth.getSession();
    rhys = { userId: s!.userId, role: "coach" };
    const { setup } = await coach.loadSetup(rhys);
    ids.tier = setup.tiers[0]!.id;
    ids.tier2 = setup.tiers[1]!.id;
    for (const [k, name, tier] of [["a", "Ash", ids.tier], ["b", "Bea", ids.tier2], ["c", "Cal", ids.tier]] as const) {
      const c = await coach.createClient(rhys, { name, email: `${k}@example.test`, tierId: tier! });
      if (!c.ok) throw new Error(c.error);
      ids[k] = c.id;
      const inv = await auth.makeInvite(rhys, c.id);
      if (!inv.ok) throw new Error(inv.error);
      jar = new Map();
      expect((await auth.acceptInvite(inv.token)).ok).toBe(true);
      const sc = await auth.getSession();
      who[k] = { userId: sc!.userId, role: "client", clientId: sc!.clientId! };
      jar = rhysJar;
    }
  });

  it("saves each client's own price and Stripe payment link, and the portal link; anything else is turned away, by the app and by Postgres", async () => {
    expect(await pay.saveClientPrice(rhys, ids.a!, 12000, "https://example.test/pay", false)).toMatchObject({ ok: false });
    expect(await pay.saveClientPrice(rhys, ids.a!, 12000, "https://buy.stripe.com/test_ash", false)).toEqual({ ok: true });
    expect(await pay.saveClientPrice(rhys, ids.b!, 20000, "https://buy.stripe.com/test_bea", false)).toEqual({ ok: true });
    expect(await pay.savePortal(rhys, "https://buy.stripe.com/nope")).toMatchObject({ ok: false });
    expect(await pay.savePortal(rhys, "https://billing.stripe.com/p/login/test_portal")).toEqual({ ok: true });
    await expect(db.asUser(rhys, (c) => c.query("update billing_setting set portal_url = 'https://evil.test/p' where coach_id = $1", [rhys.userId]))).rejects.toThrow();
    await expect(db.asUser(rhys, (c) => c.query("update client_price set pay_url = 'https://evil.test/p' where client_id = $1", [ids.a]))).rejects.toThrow();
    // a client can't set prices or links, their own or anyone's
    expect(await pay.saveClientPrice(who.a! as never, ids.a!, 1, "", false)).toMatchObject({ ok: false });
    expect((await db.asUser(who.a!, (c) => c.query("update client_price set monthly_pence = 1"))).rowCount).toBe(0);
    await expect(db.asUser(who.a!, (c) => c.query("insert into client_price (client_id, coach_id, monthly_pence) values ($1, $2, 1)", [ids.c, rhys.userId]))).rejects.toThrow();
    expect((await db.asUser(who.a!, (c) => c.query("delete from client_price"))).rowCount).toBe(0);
    await expect(db.asUser(who.a!, (c) => c.query("insert into billing_setting (coach_id, portal_url) values ($1, 'https://billing.stripe.com/p/x')", [rhys.userId]))).rejects.toThrow();
    expect((await su.query("select monthly_pence from client_price where client_id = $1", [ids.a])).rows[0].monthly_pence).toBe(12000);
    // the list has everyone on the books, priced or not
    const b = await pay.paymentsBoard(rhys);
    expect(b.clients.map((x) => x.clientId).sort()).toEqual([ids.a, ids.b, ids.c].sort());
    expect(b.clients.find((x) => x.clientId === ids.a)).toMatchObject({ pence: 12000, url: "https://buy.stripe.com/test_ash", other: false });
    expect(b.clients.find((x) => x.clientId === ids.c)).toMatchObject({ pence: null, url: null, other: false });
    expect(b.portalUrl).toBe("https://billing.stripe.com/p/login/test_portal");
    expect((await su.query("select count(*)::int n from audit_log where action = 'payments.price'")).rows[0].n).toBe(2);
  });

  it("shows a client only their own price and link, with their id on the link; nobody else's", async () => {
    const p = await pay.myPayments(who.a!);
    expect(p).toMatchObject({ pence: 12000, other: false, portalUrl: "https://billing.stripe.com/p/login/test_portal", subscription: null, notice: null });
    expect(p.payUrl).toBe(`https://buy.stripe.com/test_ash?client_reference_id=${ids.a}`);
    expect(p.preview).toEqual({ endsOn: plusMonths(london(), 1), fromBillingDate: false });
    expect((await pay.myPayments(who.b!)).pence).toBe(20000);
    // a client reads their own row and no one else's
    const rows = (await db.asUser(who.a!, (c) => c.query("select client_id, monthly_pence from client_price"))).rows;
    expect(rows).toEqual([{ client_id: ids.a, monthly_pence: 12000 }]);
    for (const t of ["tier_price", "payment_link", "billing_setting"]) {
      expect((await db.asUser(who.a!, (c) => c.query(`select * from ${t}`))).rowCount).toBe(0);
    }
    // and Rhys gets nothing from my_payments()
    expect((await db.asUser(rhys, (c) => c.query("select * from my_payments()"))).rowCount).toBe(0);
  });

  it("with no price set, a client gets no price and no Pay button; paying another way shows the price with no link and no portal", async () => {
    // a tier price doesn't count: prices are each client's own now
    await su.query("insert into tier_price (tier_id, coach_id, monthly_pence) values ($1, $2, 9900)", [ids.tier, rhys.userId]);
    expect(await pay.myPayments(who.c!)).toMatchObject({ pence: null, payUrl: null, other: false });
    // a link with no price still gives no Pay button
    expect(await pay.saveClientPrice(rhys, ids.c!, null, "https://buy.stripe.com/test_cal", false)).toEqual({ ok: true });
    expect((await pay.myPayments(who.c!)).payUrl).toBeNull();
    expect(await pay.saveClientPrice(rhys, ids.c!, 9000, "https://buy.stripe.com/test_cal", true)).toEqual({ ok: true });
    expect(await pay.myPayments(who.c!)).toMatchObject({ pence: 9000, other: true, payUrl: null, portalUrl: null });
    // Postgres hands them no link either
    expect((await db.asUser(who.c!, (c) => c.query("select pay_url, portal_url, pays_another_way from my_payments()"))).rows[0])
      .toEqual({ pay_url: null, portal_url: null, pays_another_way: true });
    // notice works the same, and Rhys reads that there's nothing to stop in Stripe
    const r = await pay.giveMyNotice(who.c!, null);
    expect(r).toMatchObject({ ok: true, endsOn: plusMonths(london(), 1), rule: "month" });
    const n = (await pay.paymentsBoard(rhys)).notices.find((x) => x.clientId === ids.c);
    expect(n).toMatchObject({ other: true, stripe: { subscription: false } });
    expect(await pay.withdrawMyNotice(who.c!)).toMatchObject({ ok: true });
    await su.query("delete from tier_price");
    // clearing everything removes the row
    expect(await pay.saveClientPrice(rhys, ids.c!, null, "", false)).toEqual({ ok: true });
    expect((await su.query("select count(*)::int n from client_price where client_id = $1", [ids.c])).rows[0].n).toBe(0);
  });

  it("with no billing date, notice ends a calendar month on; it's one tap, twice changes nothing, and Rhys is told", async () => {
    const r = await pay.giveMyNotice(who.a!, "Life's too busy");
    const ends = plusMonths(london(), 1);
    expect(r).toMatchObject({ ok: true, endsOn: ends, rule: "month", subscriptionId: null });
    const again = await pay.giveMyNotice(who.a!, null);
    expect(again).toMatchObject({ ok: true, endsOn: ends });
    expect((await su.query("select count(*)::int n from client_notice where client_id = $1", [ids.a])).rows[0].n).toBe(1);
    const mine = await pay.myPayments(who.a!);
    expect(mine.notice).toEqual({ givenOn: london(), endsOn: ends, rule: "month", ended: false });
    // Bea can't see it
    expect((await db.asUser(who.b!, (c) => c.query("select * from client_notice"))).rowCount).toBe(0);
    // Rhys sees it on Today and on Payments, without the reason on Today's line
    const board = await today.todayBoard(rhys);
    expect(board.notices).toHaveLength(1);
    expect(board.notices[0]).toMatchObject({ clientId: ids.a, endsOn: ends, rule: "month", stripe: { subscription: false, cancelAt: null } });
    expect((await pay.paymentsBoard(rhys)).notices[0]).toMatchObject({ reason: "Life's too busy" });
    // the note to Rhys: name and end date, never the reason
    expect(await rem.notifyCoach(rhys.userId, ids.a!, { kind: "notice_given", name: "Ash", ends: "Sunday 14 February" }, `${(r as { noticeId: string }).noticeId}:given`)).toBe(true);
    const n = (await su.query("select kind, title, body from notification where kind = 'coach_notice'")).rows[0];
    expect(n).toEqual({ kind: "coach_notice", title: "Ash has given notice", body: "Their coaching ends on Sunday 14 February." });
    expect(JSON.stringify(n)).not.toMatch(/busy/i);
    // logged
    expect((await su.query("select target from audit_log where client_id = $1 and action = 'notice.give'", [ids.a])).rows[0].target).toBe(ends);
  });

  it("nobody writes notice or Stripe's rows except through the functions", async () => {
    await expect(db.asUser(who.a!, (c) => c.query("update client_notice set ends_on = ends_on + 40 where client_id = $1", [ids.a]))).rejects.toThrow();
    await expect(db.asUser(who.a!, (c) => c.query("insert into client_notice (client_id, coach_id, given_on, ends_on, rule) values ($1, $2, current_date, current_date + 1, 'month')", [ids.a, rhys.userId]))).rejects.toThrow();
    await expect(db.asUser(rhys, (c) => c.query("delete from client_notice"))).rejects.toThrow();
    await expect(db.asUser(rhys, (c) => c.query("insert into subscription_mirror (client_id, stripe_subscription_id, amount_pence, status, current_period_end) values ($1, 'sub_X', 1, 'active', current_date)", [ids.b]))).rejects.toThrow();
    await expect(db.asUser(who.a!, (c) => c.query("insert into invoice_mirror (id, client_id, issued_on, amount_pence, status) values ('in_X', $1, current_date, 1, 'paid')", [ids.a]))).rejects.toThrow();
    // Rhys can't give notice for anyone, and the sync functions do nothing for a client
    await expect(db.asUser(rhys, (c) => c.query("select give_notice(null)"))).rejects.toThrow(/only a client/);
    expect((await db.asUser(who.a!, (c) => c.query("select stripe_sync_customer('cus_A1', 'a@example.test') id"))).rows[0].id).toBeNull();
    // no card or bank numbers, even from the owner
    await expect(su.query("insert into subscription_mirror (client_id, stripe_subscription_id, amount_pence, status, current_period_end, method_last4) values ($1, 'sub_L4', 1, 'active', current_date, '4242')", [ids.b])).rejects.toThrow();
  });

  it("withdraws it before the end, once; Rhys's Today stops showing it", async () => {
    expect(await pay.withdrawMyNotice(who.a!)).toMatchObject({ ok: true });
    expect(await pay.withdrawMyNotice(who.a!)).toMatchObject({ ok: false });
    expect((await pay.myPayments(who.a!)).notice).toBeNull();
    expect((await today.todayBoard(rhys)).notices).toHaveLength(0);
    const all = await pay.clientPayments(rhys, ids.a!);
    expect(all!.notices).toHaveLength(1);
    expect(all!.notices[0]!.withdrawnAt).not.toBeNull();
  });

  it("with a billing date, ends at the first period end a month or more on, even the day before a payment", async () => {
    const t = london();
    // paid up to tomorrow: tomorrow is too soon, and so is a month from tomorrow minus... the first end a month or more on
    await su.query("insert into billing_customer (client_id, stripe_customer_id) values ($1, 'cus_Bea1')", [ids.b]);
    await su.query("insert into subscription_mirror (client_id, stripe_subscription_id, amount_pence, status, current_period_end) values ($1, 'sub_Bea1', 20000, 'active', $2::date)", [ids.b, plusDays(t, 1)]);
    expect((await pay.myPayments(who.b!)).preview.fromBillingDate).toBe(true);
    const r = await pay.giveMyNotice(who.b!, null);
    const want = [0, 1, 2].map((k) => plusMonths(plusDays(t, 1), k)).find((d) => d >= plusMonths(t, 1));
    expect(r).toMatchObject({ ok: true, endsOn: want, rule: "period", subscriptionId: "sub_Bea1" });
    expect(want! > plusDays(t, 1)).toBe(true);
    const s = (await su.query("select status, to_char(ends_on, 'YYYY-MM-DD') e from subscription_mirror where client_id = $1", [ids.b])).rows[0];
    expect(s).toEqual({ status: "ending", e: want });
    // Ash and Bea's own pages: Bea sees hers, Ash sees nothing of it
    expect((await pay.myPayments(who.b!)).notice).toMatchObject({ endsOn: want, rule: "period" });
    expect((await db.asUser(who.a!, (c) => c.query("select * from subscription_mirror"))).rowCount).toBe(0);
  });

  it("can't be withdrawn on the last day", async () => {
    await su.query("update client_notice set ends_on = (now() at time zone 'Europe/London')::date, given_on = (now() at time zone 'Europe/London')::date - 31 where client_id = $1 and withdrawn_at is null", [ids.b]);
    expect(await pay.withdrawMyNotice(who.b!)).toMatchObject({ ok: false });
    expect((await today.todayBoard(rhys)).notices.map((n) => n.clientId)).toEqual([ids.b]);
    // back as it was for the webhook test
    await su.query("update client_notice set withdrawn_at = now() where client_id = $1", [ids.b]);
    await su.query("update subscription_mirror set status = 'active', ends_on = null where client_id = $1", [ids.b]);
  });

  it("takes Stripe's signed events into the mirrors, matching by email, and turns away unsigned ones", async () => {
    process.env.STRIPE_WEBHOOK_SECRET = SECRET;
    const { POST } = await import("../../app/api/stripe/webhook/route");
    const send = async (event: unknown, signed = true) => {
      const body = JSON.stringify(event);
      const t = Math.floor(Date.now() / 1000);
      const sig = `t=${t},v1=${createHmac("sha256", SECRET).update(`${t}.${body}`).digest("hex")}`;
      return POST(new Request("http://localhost:3000/api/stripe/webhook", { method: "POST", body, headers: signed ? { "stripe-signature": sig } : {} }));
    };
    const cus = { id: "evt_1", type: "customer.created", data: { object: { id: "cus_Ash1", email: "A@Example.test" } } };
    expect((await send(cus, false)).status).toBe(400);
    expect((await su.query("select count(*)::int n from billing_customer where client_id = $1", [ids.a])).rows[0].n).toBe(0);
    const ok = await send(cus);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ result: "synced" });
    expect((await su.query("select stripe_customer_id c from billing_customer where client_id = $1", [ids.a])).rows[0].c).toBe("cus_Ash1");
    // nobody with that email
    expect(await (await send({ id: "evt_2", type: "customer.created", data: { object: { id: "cus_Who1", email: "nobody@example.test" } } })).json()).toMatchObject({ result: "no match" });

    const pe = Math.floor(Date.parse(`${plusDays(london(), 10)}T10:00:00Z`) / 1000);
    const sub = { id: "sub_Ash1", customer: "cus_Ash1", status: "active", cancel_at: null, items: { data: [{ current_period_end: pe, price: { unit_amount: 12000 }, quantity: 1 }] } };
    expect((await send({ id: "evt_3", type: "customer.subscription.created", data: { object: sub } })).status).toBe(200);
    const m = (await su.query("select status, amount_pence, to_char(current_period_end, 'YYYY-MM-DD') pe from subscription_mirror where client_id = $1", [ids.a])).rows[0];
    expect(m).toEqual({ status: "active", amount_pence: 12000, pe: plusDays(london(), 10) });
    // Ash now has a billing date: notice runs to a period end, and a later Stripe update keeps it 'ending'
    const r = await pay.giveMyNotice(who.a!, null);
    expect(r).toMatchObject({ ok: true, rule: "period", subscriptionId: "sub_Ash1" });
    const ends = (r as { endsOn: string }).endsOn;
    const cancelAt = Math.floor(Date.parse(`${ends}T10:00:00Z`) / 1000);
    await send({ id: "evt_4", type: "customer.subscription.updated", data: { object: { ...sub, cancel_at: cancelAt } } });
    const m2 = (await su.query("select status, to_char(ends_on, 'YYYY-MM-DD') e, to_char(cancel_at, 'YYYY-MM-DD') c from subscription_mirror where client_id = $1", [ids.a])).rows[0];
    expect(m2).toEqual({ status: "ending", e: ends, c: ends });
    expect((await today.todayBoard(rhys)).notices.find((n) => n.clientId === ids.a)!.stripe).toEqual({ subscription: true, cancelAt: ends });
    // invoices
    await send({ id: "evt_5", type: "invoice.paid", data: { object: { id: "in_Ash1", customer: "cus_Ash1", created: pe - 86_400 * 30, amount_paid: 12000 } } });
    expect((await db.asUser(who.a!, (c) => c.query("select id, status, amount_pence from invoice_mirror"))).rows).toEqual([{ id: "in_Ash1", status: "paid", amount_pence: 12000 }]);
    expect((await db.asUser(who.b!, (c) => c.query("select id from invoice_mirror"))).rowCount).toBe(0);
    // off without the secret
    delete process.env.STRIPE_WEBHOOK_SECRET;
    expect((await send(cus)).status).toBe(404);
  });

  it("once a notice given in the app has ended, Past clients counts them as gone, with no Stripe needed", async () => {
    const win = await import("../live/winback");
    expect((await win.pastClients(rhys)).map((r) => r.clientId)).not.toContain(ids.b);
    await su.query("insert into client_notice (client_id, coach_id, given_on, ends_on, rule) values ($1, $2, current_date - 40, current_date - 2, 'month')", [ids.b, rhys.userId]);
    expect((await win.pastClients(rhys)).map((r) => r.clientId)).toContain(ids.b);
  });

  it("lets Rhys's reminder settings carry the notice note", async () => {
    const def = (await su.query("select pg_get_constraintdef(oid) d from pg_constraint where conname = 'automation_kind_check'")).rows[0].d;
    expect(def).toContain("coach_notice");
  });
});
