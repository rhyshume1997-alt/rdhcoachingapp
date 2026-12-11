#!/usr/bin/env node
/**
 * QA only: fills a throwaway database with a big made-up coaching business, to time Numbers
 * (/rhys/insights) with 200 clients on the books and 2 years of history. Synthetic data only.
 *
 *   ADMIN_URL=postgresql://postgres:...@127.0.0.1:5434/rdh_insights_sim node scripts/qa/insights-load.mjs
 *
 * The database must already be migrated (scripts/migrate.mjs). Uses the coach that's there, or makes
 * one. Prints a signed-in session token for Rhys (cookie rdh_s) so the page can be timed over HTTP.
 * Refuses any database whose name doesn't end in _sim or contain test.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import pg from "pg";

const url = process.env.ADMIN_URL ?? "";
const name = new URL(url).pathname.slice(1);
if (!/_sim$|test/.test(name)) { console.error("refusing: not a test database name"); process.exit(2); }
const ACTIVE = Number(process.env.LOAD_ACTIVE ?? 200);
const PAST = Number(process.env.LOAD_PAST ?? 90);
const DAYS = Number(process.env.LOAD_DAYS ?? 730);

const db = new pg.Client({ connectionString: url });
await db.connect();
const q = async (sql, p = []) => (await db.query(sql, p)).rows;
const t0 = Date.now();

/* coach, tiers, forms, habits, lifts */
let coach = (await q("select user_id from coach limit 1"))[0]?.user_id;
if (!coach) {
  coach = randomUUID();
  await q("insert into app_user (id, email, name, role, mfa_enabled) values ($1, 'load-rhys@example.test', 'Rhys', 'coach', true)", [coach]);
  await q("insert into coach (user_id) values ($1)", [coach]);
}
const form = (dueDay) => ({
  title: "Weekly check-in", dueDay, photos: { slots: [], extras: 0 },
  sections: [{ id: "week", title: "Your week", questions: [
    { id: "energy", kind: "scale", label: "Energy", required: true },
    { id: "motivation", kind: "scale", label: "Motivation", required: true },
    { id: "notes", kind: "text", label: "Anything else?", required: false },
  ] }],
});
const habitsBody = [
  { id: "water", label: "Water", kind: "tick", days: [] },
  { id: "steps", label: "Steps", kind: "tick", days: [] },
  { id: "sleep", label: "Bed on time", kind: "tick", days: [] },
  { id: "protein", label: "Protein at every meal", kind: "tick", days: [] },
  { id: "mobility", label: "Mobility", kind: "tick", days: [1, 3, 5] },
];
const tiers = [];
for (const [i, n] of ["Load Foundation", "Load Standard", "Load Performer"].entries()) {
  const id = randomUUID();
  await q("insert into coaching_tier (id, coach_id, name, sort) values ($1, $2, $3, $4)", [id, coach, n, 10 + i]);
  const form1 = randomUUID(), hab = randomUUID();
  await q("insert into checkin_template_version (id, tier_id, version, status, body, published_at) values ($1, $2, 1, 'published', $3, now())", [form1, id, JSON.stringify(form([6, 7, 1][i]))]);
  await q("insert into habit_plan_version (id, tier_id, version, status, body, published_at) values ($1, $2, 1, 'published', $3, now())", [hab, id, JSON.stringify(habitsBody)]);
  await q("insert into tier_price (tier_id, coach_id, monthly_pence) values ($1, $2, $3)", [id, coach, [9900, 14900, 19900][i]]);
  tiers.push({ id, form: form1, hab });
}
const lifts = [];
for (const [i, n] of ["Squat", "Bench press", "Deadlift", "Overhead press", "Row", "Leg press", "Pulldown", "Romanian deadlift"].entries()) {
  const id = randomUUID();
  await q("insert into exercise (id, coach_id, name, loading, source) values ($1, $2, $3, 'bilateral_total', 'load test')", [id, coach, `${n} (load ${i})`]);
  lifts.push(id);
}

/* clients: ACTIVE on the books now, PAST who left, starts spread over the last DAYS days */
const today = (await q("select (now() at time zone 'Europe/London')::date::text d"))[0].d;
const addDays = (d, n) => { const t = new Date(`${d}T12:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const people = [];
for (let i = 0; i < ACTIVE + PAST; i++) {
  const past = i >= ACTIVE;
  const start = addDays(today, -Math.floor(14 + Math.random() * (DAYS - 14)));
  const span = Math.floor((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${start}T12:00:00Z`)) / 86_400_000);
  const end = past ? addDays(start, Math.max(21, Math.floor(span * (0.2 + Math.random() * 0.7)))) : null;
  const status = past ? "archived" : i % 25 === 3 ? "paused" : "active";
  people.push({ id: randomUUID(), user: randomUUID(), tier: tiers[i % 3], start, end: end && end < today ? end : past ? addDays(today, -1) : null, status, planned: 3 + (i % 2) });
}
for (const p of people) {
  await q("insert into app_user (id, email, name, role, created_at) values ($1, $2, 'Load client', 'client', $3::date)", [p.user, `load-${p.id.slice(0, 8)}@example.test`, p.start]);
  await q(`insert into client (id, user_id, coach_id, status, preferred_name, started_on, tier_id, created_at, archived_at, ended_on, paused_at)
           values ($1, $2, $3, $4::client_status, $5, $6::date, $7, $6::date - 3, $8::date, $8::date, case when $4 = 'paused' then now() - interval '20 days' end)`,
    [p.id, p.user, coach, p.status, `Load ${p.id.slice(0, 4)}`, p.start, p.tier.id, p.end]);
  await q("insert into client_invite (id, client_id, coach_id, email, token_hash, created_at, expires_at, used_at) values ($1, $2, $3, 'x@example.test', $4, $5::date - 3, $5::date + 3, $5::date)",
    [randomUUID(), p.id, coach, createHash("sha256").update(randomBytes(16)).digest(), p.start]);
  const v = randomUUID();
  await q("insert into nutrition_target_version (id, client_id, version, status, effective_from, created_by) values ($1, $2, 1, 'published', $3::date, $4)", [v, p.id, p.start, coach]);
  await q("insert into nutrition_day_target (version_id, client_id, day_type, days_per_week, protein_g, carbs_g, fat_g) values ($1, $2, 'training', $3, 160, 200, 60)", [v, p.id, p.planned]);
}
// the status log as if each archive happened on its day
await q("update client_status_change x set at = (cl.ended_on + time '12:00') at time zone 'Europe/London' from client cl where cl.id = x.client_id and x.to_status = 'archived'");
console.log(`clients in ${Date.now() - t0}ms`);

/* history, set-based: sessions with 18 sets, habits, food days, weekly check-ins with replies */
await q("create temp table lp (id uuid, tier uuid, form uuid, hab uuid, start date, stop date, planned int)");
for (const p of people) await q("insert into lp values ($1, $2, $3, $4, $5::date, coalesce($6::date, $7::date), $8)", [p.id, p.tier.id, p.tier.form, p.tier.hab, p.start, p.end, today, p.planned]);
await q(`
  insert into workout_session (id, client_id, title_snapshot, status, started_at, finished_at)
  select gen_random_uuid(), lp.id, 'Session', 'finished', (d + time '07:00') at time zone 'Europe/London', (d + time '08:00') at time zone 'Europe/London'
    from lp, generate_series(lp.start, lp.stop - 1, interval '1 day') d
   where extract(isodow from d) = any(case when lp.planned = 3 then array[1,3,5] else array[1,2,4,5] end) and random() < 0.85`);
await q("create temp table lx as select row_number() over () - 1 n, id from exercise where source = 'load test'");
await q(`
  insert into logged_set (id, session_id, client_id, exercise_id, position, type, load_kg, reps, completed_at)
  select gen_random_uuid(), s.id, s.client_id, lx.id, g, (case when g % 6 = 0 then 'warmup' when g % 6 = 1 then 'top' else 'working' end)::set_type,
         round((40 + (extract(epoch from s.started_at - lp.start::timestamptz) / 86400 / 14) + lx.n * 5 + random() * 4)::numeric, 1),
         6 + (g % 5), s.started_at + g * interval '3 minutes'
    from workout_session s join lp on lp.id = s.client_id
    cross join generate_series(0, 17) g join lx on lx.n = (g / 3 + extract(dow from s.started_at)::int) % 8`);
console.log(`sessions and sets in ${Date.now() - t0}ms`);
await q(`
  insert into habit_log (client_id, day, habit_key, plan_version_id, done)
  select lp.id, d::date, h, lp.hab, true from lp, generate_series(lp.start, lp.stop - 1, interval '1 day') d,
         unnest(array['water','steps','sleep','protein','mobility']) h where random() < 0.7`);
await q(`
  insert into nutrition_log (client_id, day, protein_g, carbs_g, fat_g, kcal)
  select lp.id, d::date, 150, 200, 60, 1940 from lp, generate_series(lp.start, lp.stop - 1, interval '1 day') d where random() < 0.55`);
await q(`
  insert into checkin (id, client_id, template_version_id, due_on, submitted_at, answers, status, reviewed_at, coach_reply, reply_extras)
  select gen_random_uuid(), lp.id, lp.form, d::date, sent, jsonb_build_object('energy', 4 + floor(random() * 6)::int, 'motivation', 4 + floor(random() * 6)::int),
         'submitted', case when d::date < $1::date - 2 or random() < 0.5 then sent + (2 + random() * 40) * interval '1 hour' end,
         case when d::date < $1::date - 2 or random() < 0.5 then 'Good week. Keep going.' end,
         case when random() < 0.3 then '{"loom":"https://www.loom.com/embed/0123456789abcdef0123456789abcdef"}'::jsonb end
    from lp cross join generate_series(lp.start + 7, lp.stop - 1, interval '1 day') d
    cross join lateral (select ((d::date + (floor(random() * 3) - 1)::int) + time '19:00') at time zone 'Europe/London' sent) x
   where extract(isodow from d) = (select (v.body->>'dueDay')::int from checkin_template_version v where v.id = lp.form) and random() < 0.85 and sent < now()`, [today]);
console.log(`habits, food, check-ins in ${Date.now() - t0}ms`);
await q("analyze");

const counts = (await q(`select (select count(*) from client) clients, (select count(*) from workout_session) sessions, (select count(*) from logged_set) sets,
  (select count(*) from habit_log) habits, (select count(*) from checkin) checkins`))[0];
console.log(counts);
const token = randomBytes(32).toString("base64url");
await q("insert into auth_session (token_hash, user_id, role, expires_at, user_agent) values ($1, $2, 'coach', now() + interval '1 day', 'insights-load')",
  [createHash("sha256").update(Buffer.from(token, "utf8")).digest(), coach]);
console.log(`rhys session (cookie rdh_s): ${token}`);
await db.end();
