#!/usr/bin/env node
// QA only: make (or drop) an empty test database owned by the app's login, like the homelab's initdb.
//   ADMIN_URL=postgresql://postgres:...@127.0.0.1:5434/postgres node scripts/qa/fresh-db.mjs rdh_e2e_x [drop]
// Refuses any name that does not contain test, e2e or dev, or end in _sim.
import pg from "pg";

const name = process.argv[2] ?? "";
const admin = process.env.ADMIN_URL ?? "postgresql://postgres:local-only-postgres@127.0.0.1:5434/postgres";
if (!/^[a-z0-9_]+$/.test(name) || !/test|e2e|dev|_sim$/.test(name)) { console.error("refusing: not a test database name"); process.exit(2); }
const c = new pg.Client({ connectionString: admin });
await c.connect();
await c.query(`drop database if exists ${name} with (force)`);
if (process.argv[3] !== "drop") {
  await c.query(`create database ${name} owner rdh_app`);
  const u = new URL(admin);
  u.pathname = `/${name}`;
  const d = new pg.Client({ connectionString: u.toString() });
  await d.connect();
  await d.query("revoke create on schema public from public; alter schema public owner to rdh_app;");
  await d.end();
}
await c.end();
console.log(process.argv[3] === "drop" ? `dropped ${name}` : `made ${name}`);
