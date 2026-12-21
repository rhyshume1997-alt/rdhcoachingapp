import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import pg from "pg";

/**
 * Database access. Two doors, nothing else:
 *
 * - `asUser(who, fn)`: everything a person does. Runs in a transaction as `app_rw` with
 *   app.user_id and app.role set, so Postgres RLS decides what they can see and change,
 *   whatever the code above it gets wrong.
 * - `asLogin(fn)`: only for signing in (sessions, codes, invites, rate limits). Runs as the
 *   login role. It never reads health data. Lint rule: only src/server/auth.ts may import it.
 *
 * `together(who, fn)` runs several reads for one person on one connection, in one transaction:
 * every `asUser` for the same person inside it joins that transaction instead of taking another
 * connection from the pool. Pages that load several things at once wrap their Promise.all in it.
 * Only for reads: a write inside it commits or rolls back with everything else.
 */

export interface Who { userId: string; role: "coach" | "client" }

declare global { var __rdhPool: pg.Pool | undefined }

export function pool(): pg.Pool {
  if (!globalThis.__rdhPool) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL isn't set");
    globalThis.__rdhPool = new pg.Pool({
      connectionString: url,
      // Postgres allows 100; the app takes 30, leaving room for migrations, backups and psql
      max: Number(process.env.DB_POOL_MAX ?? 30),
      idleTimeoutMillis: 30_000,
      // at peak a request waits its turn for a connection rather than failing straight away
      connectionTimeoutMillis: Number(process.env.DB_CONNECT_TIMEOUT_MS ?? 15_000),
      statement_timeout: 10_000,
      application_name: "rdh-app",
    });
    // An idle connection that dies (Postgres restarted, the network dropped) is taken out of the
    // pool by pg; without a listener the error would crash the server. New connections are made as
    // requests need them, so the app carries on once Postgres is back.
    globalThis.__rdhPool.on("error", (e) => console.error("db: idle connection lost:", e.message));
  }
  return globalThis.__rdhPool;
}

export type Tx = pg.PoolClient;

async function inTx<T>(setup: (c: Tx) => Promise<void>, fn: (c: Tx) => Promise<T>): Promise<T> {
  const c = await pool().connect();
  // a connection that dies while it's checked out: note it (no crash), and don't give it back to the pool
  let broken: Error | undefined;
  const onError = (e: Error) => { broken = e; };
  c.on("error", onError);
  try {
    await c.query("begin");
    await setup(c);
    const out = await fn(c);
    await c.query("commit");
    return out;
  } catch (e) {
    await c.query("rollback").catch((re: Error) => { broken ??= re; });
    throw e;
  } finally {
    c.removeListener("error", onError);
    c.release(broken);
  }
}

const shared = new AsyncLocalStorage<{ who: Who; c: Tx }>();
const sameWho = (a: Who, b: Who) => a.userId === b.userId && a.role === b.role;
const asUserSetup = (who: Who) => async (c: Tx) => {
  await c.query("set local role app_rw");
  await c.query("select set_config('app.user_id', $1, true), set_config('app.role', $2, true)", [who.userId, who.role]);
};

export function asUser<T>(who: Who, fn: (c: Tx) => Promise<T>): Promise<T> {
  const s = shared.getStore();
  if (s && sameWho(s.who, who)) return fn(s.c);
  return inTx(asUserSetup(who), fn);
}

/**
 * Several reads for one person in one transaction on one connection (see the note at the top).
 * Queries from reads running side by side queue on the connection, so a page with ten reads
 * takes one connection from the pool, not ten.
 */
export function together<T>(who: Who, fn: () => Promise<T>, readOnly = false): Promise<T> {
  const s = shared.getStore();
  if (s && sameWho(s.who, who) && !readOnly) return fn();
  return inTx(async c => {
    if (readOnly) await c.query("set transaction read only");
    await asUserSetup(who)(c);
  }, (c) => shared.run({ who, c: oneAtATime(c) }, fn));
}

/**
 * The reads in together() share a connection, and a connection runs one query at a time. pg would
 * queue them itself, but that's deprecated: this queues them in order instead (an error still
 * reaches the caller that sent that query).
 */
function oneAtATime(c: Tx): Tx {
  let last: Promise<unknown> = Promise.resolve();
  const query = (...args: unknown[]) => {
    const p = last.then(() => (c.query as (...a: unknown[]) => Promise<unknown>)(...args));
    last = p.catch(() => undefined);
    return p;
  };
  return new Proxy(c, {
    get(t, k) {
      if (k === "query") return query;
      const v = Reflect.get(t, k, t);
      return typeof v === "function" ? v.bind(t) : v;
    },
  });
}

export function asLogin<T>(fn: (c: Tx) => Promise<T>): Promise<T> {
  return inTx(async () => {}, fn);
}

/** First row or null. */
export async function one<T = Record<string, unknown>>(c: Tx, sql: string, params: unknown[] = []): Promise<T | null> {
  const r = await c.query(sql, params);
  return (r.rows[0] as T) ?? null;
}
export async function all<T = Record<string, unknown>>(c: Tx, sql: string, params: unknown[] = []): Promise<T[]> {
  return (await c.query(sql, params)).rows as T[];
}
