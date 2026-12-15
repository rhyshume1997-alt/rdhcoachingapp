/**
 * Rhys's photos against a real Postgres: re-encoded with no metadata, people need the tick, clients
 * only read the screens' photos of their own coach, and taking one down deletes the file. Needs TEST_DATABASE_URL (see live.db.test.ts). Synthetic data only.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const ADMIN = process.env.TEST_DATABASE_URL;
const DB = `${process.env.TEST_DB_NAME ?? "rdh_live_test"}_bph`;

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

describe.skipIf(!ADMIN)("Brand photos against Postgres", () => {
  let auth: typeof import("../auth");
  let coach: typeof import("../live/coach");
  let photos: typeof import("../live/brand-photos");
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
    photos = await import("../live/brand-photos");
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

  it("saves a photo, strips it, and refuses bad ones", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "bph-"));
    process.env.MEDIA_DIR = dir;
    const png = path.join(dir, "x.png");
    execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "color=c=red:s=64x48", "-frames:v", "1", png]);
    const bytes = new Uint8Array(readFileSync(png));
    const base = { bytes, slot: "group", alt: "A rack", hasPeople: false, peopleOk: false };
    expect(await photos.savePhoto(ash, base)).toMatchObject({ ok: false, status: 403 });
    expect(await photos.savePhoto(rhys, { ...base, slot: "nope" })).toMatchObject({ ok: false });
    expect(await photos.savePhoto(rhys, { ...base, hasPeople: true })).toMatchObject({ ok: false });
    expect(await photos.savePhoto(rhys, { ...base, bytes: new Uint8Array([1, 2, 3, 4]) })).toMatchObject({ ok: false, status: 415 });
    const r = await photos.savePhoto(rhys, base);
    if (!r.ok) throw new Error(r.error);
    ids.photo = r.id;
    const found = await photos.findPhoto(rhys, r.id);
    expect(found).not.toBeNull();
    expect(readFileSync(found!.file).subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
    expect(await photos.savePhoto(rhys, { ...base, hasPeople: true, peopleOk: true })).toMatchObject({ ok: true });
  }, 60_000);

  it("shows a client only their own coach's live screen photos, and the spare ones never", async () => {
    expect((await photos.photoFor(ash, "group"))?.id).toBeTruthy();
    expect(await photos.findPhoto(ash, ids.photo!)).not.toBeNull();
    expect(await photos.listPhotos(ash)).toEqual([]);
    expect(await photos.findPhoto(other, ids.photo!)).toBeNull();
    expect(await photos.photoFor(other, "group")).toBeNull();
    expect((await photos.movePhoto(rhys, ids.photo!, "spare"))).toEqual({ ok: true });
    expect(await photos.findPhoto(ash, ids.photo!)).toBeNull();
  });

  it("takes a photo down: gone for everyone and the file deleted", async () => {
    const f = await photos.findPhoto(rhys, ids.photo!);
    expect(await photos.removePhoto(ash, ids.photo!)).toEqual({ ok: false });
    expect(await photos.removePhoto(rhys, ids.photo!)).toEqual({ ok: true });
    expect(existsSync(f!.file)).toBe(false);
    expect(await photos.findPhoto(rhys, ids.photo!)).toBeNull();
  });
});
