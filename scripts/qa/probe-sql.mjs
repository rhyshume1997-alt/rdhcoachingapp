#!/usr/bin/env node
// QA only: calls every security definer function as app_rw, as Bo (client) and as a stranger coach, on Sam's rows.
// Each call is in its own transaction that is rolled back, so nothing sticks. Test DB only.
import pg from "pg";
const db = new pg.Client({ connectionString: process.env.QA_DB ?? "postgresql://rdh_app:local-only-app@127.0.0.1:5434/rdh_e2e_s" });
await db.connect();
const one = async (q, a = []) => (await db.query(q, a)).rows[0];
const sam = await one("select id, user_id, coach_id from client where preferred_name='Sam'");
const bo = await one("select id, user_id from client where preferred_name='Bo'");
const invited = await one("select id from client where user_id is null limit 1");
const samBooking = (await one("select id from booking where client_id=$1 and status='booked' limit 1", [sam.id]))?.id ?? "00000000-0000-4000-8000-000000000000";
const stranger = "11111111-1111-4111-8111-111111111111";

async function as(user, role, sql, args = []) {
  try {
    await db.query("begin");
    await db.query("set local role app_rw");
    await db.query("select set_config('app.user_id', $1, true), set_config('app.role', $2, true)", [user, role]);
    const r = await db.query(sql, args);
    return JSON.stringify(r.rows).slice(0, 160);
  } catch (e) { return `ERR ${e.code} ${e.message.slice(0, 90)}`; }
  finally { await db.query("rollback"); }
}
const cases = [
  ["bo", bo.user_id, "client", "select import_weight($1, current_date - 1, 80) r", [invited?.id ?? sam.id]],
  ["stranger coach", stranger, "coach", "select import_weight($1, current_date - 1, 80) r", [invited?.id ?? sam.id]],
  ["bo", bo.user_id, "client", "select record_notification($1, 'x', 'qa-x', 't', 'b', 'inbox') r", [sam.id]],
  ["stranger coach", stranger, "coach", "select record_notification($1, 'x', 'qa-y', 't', 'b', 'inbox') r", [sam.id]],
  ["bo", bo.user_id, "client", "select * from push_targets($1)", [sam.id]],
  ["bo", bo.user_id, "client", "select client_has_push($1) r", [sam.id]],
  ["bo", bo.user_id, "client", "select move_booking($1, now() + interval '20 days') r", [samBooking]],
  ["bo", bo.user_id, "client", "select cancel_booking($1) r", [samBooking]],
  ["bo", bo.user_id, "client", "select * from coach_block_ranges($1, now(), now() + interval '30 days')", [sam.coach_id]],
  ["bo", bo.user_id, "client", "select * from busy_times(now(), now() + interval '30 days') limit 3", []],
  ["bo", bo.user_id, "client", "select id, kind, title, numbers, mine from team_feed()", []],
  ["coach", sam.coach_id, "coach", "select count(*) from team_feed()", []],
  ["bo", bo.user_id, "client", "select my_lifting_lab() r", []],
  ["bo", bo.user_id, "client", "select coach_user_ids()", []],
  ["bo", bo.user_id, "client", "select shows_weight($1) r", [sam.id]],
  ["bo", bo.user_id, "client", "select count(*) from team_win", []],
  ["bo", bo.user_id, "client", "select count(*) from proof_usable", []],
  ["bo", bo.user_id, "client", "select count(*) from nutrition_entry where client_id = $1", [sam.id]],
  ["bo", bo.user_id, "client", "insert into nutrition_entry (id, client_id, day, kind, kcal) values (gen_random_uuid(), $1, current_date, 'kcal', 5) returning id", [sam.id]],
  ["bo", bo.user_id, "client", "select count(*) from client_habit_tweak where client_id = $1", [sam.id]],
  ["bo", bo.user_id, "client", "select count(*) from intake_answer where client_id = $1", [sam.id]],
  ["bo", bo.user_id, "client", "select count(*) from calendar_feed", []],
  ["bo", bo.user_id, "client", "insert into team_win (id, coach_id, client_id, source_key, kind, win, won_on, posted_by) values (gen_random_uuid(), $2, $1, 'x', 'pr', '{\"kind\":\"pr\",\"title\":\"Bench\",\"date\":\"2026-12-10\"}', current_date, 'client') returning id", [sam.id, sam.coach_id]],
  ["bo", bo.user_id, "client", "insert into team_win (id, coach_id, client_id, source_key, kind, win, won_on, posted_by) values (gen_random_uuid(), $2, $1, 'x2', 'pr', '{\"kind\":\"pr\",\"title\":\"Call 07700 900123 x\",\"big\":\"Sam Smith 92kg\",\"date\":\"2026-12-10\"}', current_date, 'client') returning id", [bo.id, sam.coach_id]],
  ["bo", bo.user_id, "client", "update checkin set coach_reply = 'forged' where client_id = $1 returning id", [bo.id]],
  ["stranger coach", stranger, "coach", "select count(*) from checkin", []],
  ["stranger coach", stranger, "coach", "select count(*) from client", []],
];
for (const [who, u, role, sql, args] of cases) console.log(`${who.padEnd(15)} ${sql.slice(0, 70).padEnd(70)} -> ${await as(u, role, sql, args)}`);
await db.end();
