#!/usr/bin/env node
/**
 * Applies the database migrations in order, once each, in a transaction each.
 *   DATABASE_URL=postgres://... node scripts/migrate.mjs
 * 0001 is db/schema.sql itself. Once it's applied anywhere, don't edit it: add a new file in
 * db/migrations instead. A changed file that's already applied stops the run (checksums).
 * The role running this must own the schema and have BYPASSRLS (the security definer
 * functions rely on it).
 */
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const files = [
  { id: "0001_schema", path: join(root, "db/schema.sql") },
  ...readdirSync(join(root, "db/migrations")).filter((f) => /^\d{4}_.+\.sql$/.test(f)).sort()
    .map((f) => ({ id: f.replace(/\.sql$/, ""), path: join(root, "db/migrations", f) })),
];

export async function migrate(url, log = console.log) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query("create table if not exists schema_migration (id text primary key, sha256 text not null, applied_at timestamptz not null default now())");
    await client.query("select pg_advisory_lock(727274)");
    const done = new Map((await client.query("select id, sha256 from schema_migration")).rows.map((r) => [r.id, r.sha256]));
    for (const f of files) {
      const sql = readFileSync(f.path, "utf8");
      const sum = createHash("sha256").update(sql).digest("hex");
      if (done.has(f.id)) {
        if (done.get(f.id) !== sum) throw new Error(`${f.id} has changed since it was applied. Put the change in a new migration.`);
        continue;
      }
      log(`applying ${f.id}`);
      await client.query("begin");
      try {
        await client.query(sql);
        await client.query("insert into schema_migration (id, sha256) values ($1, $2)", [f.id, sum]);
        await client.query("commit");
      } catch (e) {
        await client.query("rollback");
        throw new Error(`${f.id} failed: ${e.message}`);
      }
    }
    log("database is up to date");
  } finally {
    await client.query("select pg_advisory_unlock(727274)").catch(() => {});
    await client.end();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const url = process.env.DATABASE_URL;
  if (!url) { console.error("Set DATABASE_URL"); process.exit(1); }
  migrate(url).catch((e) => { console.error(e.message); process.exit(1); });
}
