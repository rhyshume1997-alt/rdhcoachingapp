import "server-only";
import pg from "pg";

/**
 * Database access. Two doors, nothing else:
 *
 * - `asUser(who, fn)`: everything a person does. Runs in a transaction as `app_rw` with
 *   app.user_id and app.role set, so Postgres RLS decides what they can see and change,
 *   whatever the code above it gets wrong.
 * - `asLogin(fn)`: only for signing in (sessions, codes, invites, rate limits). Runs as the
 *   login role. It never reads health data. Lint rule: only src/server/auth.ts may import it.
 */

export interface Who { userId: string; role: "coach" | "client" }

declare global { var __rdhPool: pg.Pool | undefined }

export function pool(): pg.Pool {
  if (!globalThis.__rdhPool) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL isn't set");
    globalThis.__rdhPool = new pg.Pool({
      connectionString: url,
      max: Number(process.env.DB_POOL_MAX ?? 10),
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      statement_timeout: 10_000,
      application_name: "rdh-app",
    });
  }
  return globalThis.__rdhPool;
}

export type Tx = pg.PoolClient;

async function inTx<T>(setup: (c: Tx) => Promise<void>, fn: (c: Tx) => Promise<T>): Promise<T> {
  const c = await pool().connect();
  try {
    await c.query("begin");
    await setup(c);
    const out = await fn(c);
    await c.query("commit");
    return out;
  } catch (e) {
    await c.query("rollback").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

export function asUser<T>(who: Who, fn: (c: Tx) => Promise<T>): Promise<T> {
  return inTx(async (c) => {
    await c.query("set local role app_rw");
    await c.query("select set_config('app.user_id', $1, true), set_config('app.role', $2, true)", [who.userId, who.role]);
  }, fn);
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
