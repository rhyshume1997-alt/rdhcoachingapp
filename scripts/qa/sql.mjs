#!/usr/bin/env node
// QA only: run SQL against the TEST database and print rows. Usage: node scripts/qa/sql.mjs "select ..." ["select ..."]
import pg from "pg";
const url = process.env.QA_DB ?? "postgresql://rdh_app:local-only-app@127.0.0.1:5434/rdh_e2e_s";
if (!/test|e2e|dev/i.test(new URL(url).pathname)) { console.error("refusing: not a test database"); process.exit(2); }
const c = new pg.Client({ connectionString: url });
await c.connect();
for (const q of process.argv.slice(2)) {
  try {
    const r = await c.query(q);
    for (const row of (Array.isArray(r) ? r.at(-1).rows : r.rows)) console.log(Object.values(row).map((v) => (v && typeof v === "object" && !(v instanceof Date) ? JSON.stringify(v) : String(v))).join(" | "));
    console.log("--");
  } catch (e) { console.log("ERR", e.code, e.message); }
}
await c.end();
