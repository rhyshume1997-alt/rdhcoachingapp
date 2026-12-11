#!/usr/bin/env node
// QA only: Bo taps Book on four different slots in one week at once. The session type allows per_week. Test DB only.
import { createHash, randomBytes } from "node:crypto";
import pg from "pg";
import { callAction } from "./action.mjs";

const BASE = process.env.BASE ?? "http://localhost:3209";
const db = new pg.Client({ connectionString: process.env.QA_DB ?? "postgresql://rdh_app:local-only-app@127.0.0.1:5434/rdh_e2e_s" });
await db.connect();
const one = async (q, a = []) => (await db.query(q, a)).rows[0];
const bo = await one("select id, user_id from client where preferred_name='Bo'");
const type = await one("select id, per_week from session_type where enabled limit 1");
const token = randomBytes(32).toString("base64url");
await db.query("insert into auth_session (token_hash, user_id, role, expires_at, user_agent) values ($1,$2,'client', now()+interval '1 hour','qa-week')", [createHash("sha256").update(token).digest(), bo.user_id]);
// a Monday three weeks out, then Tue..Fri 07:00
const mon = (await one("select to_char(date_trunc('week', (now() at time zone 'Europe/London')::date + 21), 'YYYY-MM-DD') d")).d;
const days = [1, 2, 3, 4].map((i) => new Date(Date.parse(`${mon}T12:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10));
const out = await Promise.all(days.map((d) => callAction(BASE, "/app/book", "bookAction", [type.id, d, "07:00"], `rdh_s=${token}`)));
console.log("per_week", type.per_week, "results", out.map((r) => `${r.status}:${JSON.stringify(r.value)}`).join("  "));
const n = await one("select count(*)::int n from booking where client_id=$1 and status='booked' and starts_at >= ($2::date) at time zone 'Europe/London' and starts_at < ($2::date + 7) at time zone 'Europe/London'", [bo.id, mon]);
console.log(`Bo now has ${n.n} bookings that week (limit ${type.per_week})`);
await db.query("delete from booking where client_id=$1 and starts_at >= ($2::date) at time zone 'Europe/London' and starts_at < ($2::date + 7) at time zone 'Europe/London'", [bo.id, mon]);
await db.query("delete from auth_session where user_agent='qa-week'");
await db.end();
