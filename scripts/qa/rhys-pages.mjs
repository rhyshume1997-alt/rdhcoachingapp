#!/usr/bin/env node
// QA only: times Rhys's pages with nothing else running, and counts what they hold. Test DB only.
import { createHash, randomBytes } from "node:crypto";
import pg from "pg";

const BASE = process.env.BASE ?? "http://localhost:3209";
const db = new pg.Client({ connectionString: process.env.QA_DB ?? "postgresql://rdh_app:local-only-app@127.0.0.1:5434/rdh_e2e_s" });
await db.connect();
const one = async (q, a = []) => (await db.query(q, a)).rows[0];
const coach = await one("select user_id from coach limit 1");
const c = await one("select id from client where status='active' and preferred_name like 'Load %' limit 1") ?? await one("select id from client where preferred_name='Sam'");
const counts = await one("select count(*) filter (where status='active')::int active, count(*) filter (where status='archived')::int archived, (select count(*)::int from checkin where reviewed_at is null and status='submitted') waiting, (select count(*)::int from logged_set) sets from client");
const token = randomBytes(32).toString("base64url");
await db.query("insert into auth_session (token_hash, user_id, role, expires_at, user_agent) values ($1,$2,'coach', now()+interval '1 hour','qa-pages')", [createHash("sha256").update(token).digest(), coach.user_id]);
console.log("data:", JSON.stringify(counts));
for (const p of ["/rhys", "/rhys/check-ins", `/rhys/clients/${c.id}`, "/rhys/clients", "/rhys/exercises", "/rhys/bookings"]) {
  const ms = [];
  for (let i = 0; i < 3; i++) {
    const t0 = performance.now();
    const r = await fetch(BASE + p, { headers: { cookie: `rdh_s=${token}` } });
    await r.text();
    ms.push(Math.round(performance.now() - t0));
    if (r.status !== 200) ms.push(`HTTP ${r.status}`);
  }
  console.log(p.padEnd(56), ms.join(" "));
}
await db.query("delete from auth_session where user_agent='qa-pages'");
await db.end();
