#!/usr/bin/env node
/**
 * QA only: fictional history for walking the check-in, recording and alert flows by hand or with
 * Playwright. Needs a TEST database where Rhys is set up (the first step of e2e/live.spec.ts).
 *
 *   ADMIN_DATABASE_URL=postgresql://postgres@127.0.0.1:5447/rdh_e2e_x BASE=http://localhost:3232 \
 *     node scripts/qa/seed-walk.mjs out.json
 *
 * Five made-up clients (Sam, Alex, Jamie, Morgan, Lee) with a programme, three weeks of workouts,
 * habits, food and check-ins, and a sign-in cookie for each. Refuses any database whose name
 * doesn't contain "test", "e2e" or "dev".
 */
import { createHash, randomBytes, randomUUID as id } from "node:crypto";
import { writeFileSync } from "node:fs";
import pg from "pg";

const url = process.env.ADMIN_DATABASE_URL;
if (!url) throw new Error("ADMIN_DATABASE_URL is required");
if (!/test|e2e|dev/i.test(new URL(url).pathname)) { console.error("refusing: not a test database"); process.exit(2); }
const BASE = process.env.BASE ?? "http://localhost:3232";
const OUT = process.argv[2] ?? "walk-auth.json";
const db = new pg.Client({ connectionString: url });
await db.connect();
const q = (s, p) => db.query(s, p);
const one = async (s, p) => (await q(s, p)).rows[0];

const today = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
const plus = (iso, n) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const weekday = (iso) => ((new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;

const coach = (await one("select user_id id from coach limit 1")).id;
const tier = (await one("select id from coaching_tier order by sort limit 1")).id;
const form = await one("select id, body from checkin_template_version where tier_id = $1 and status = 'published'", [tier]);
const habits = await one("select id, body from habit_plan_version where tier_id = $1 and status = 'published'", [tier]);
const ex = async (like) => (await one("select id from exercise where coach_id = $1 and name ilike $2 order by length(name) limit 1", [coach, like])).id;
const lifts = [await ex("hack squat"), await ex("lat pulldown"), await ex("incline db press"), await ex("%leg press")];

async function login(user, role) {
  const t = randomBytes(32).toString("base64url");
  await q("insert into auth_session (token_hash, user_id, role, expires_at, user_agent) values ($1,$2,$3,now() + interval '2 days','walk')", [createHash("sha256").update(Buffer.from(t)).digest(), user, role]);
  await q("insert into walkthrough (user_id, shows, ended, ended_at) values ($1,2,'done',now()) on conflict (user_id) do update set ended = 'done', ended_at = now()", [user]);
  return t;
}

// the last due day that has passed, so this week's check-in is in
const due = (() => { let d = today; while (weekday(d) !== form.body.dueDay) d = plus(d, -1); return d; })();
const tokens = { rhys: await login(coach, "coach") }, ids = {};

// anyone the live e2e left behind steps out of the way
await q("update client set status = 'archived', preferred_name = 'Old ' || preferred_name, full_name = null where preferred_name in ('Sam','Alex','Jamie','Morgan','Lee')");
const people = [
  { name: "Sam", full: "Sam Taylor", kg: 70, weeks: 3 }, { name: "Alex", full: "Alex Reed", kg: 60, weeks: 3 },
  { name: "Jamie", full: "Jamie Cole", kg: 80, weeks: 2 }, { name: "Morgan", full: "Morgan Blake", kg: 50, weeks: 1 }, { name: "Lee", full: "Lee Hart", kg: 90, weeks: 0 },
];
for (const [n, p] of people.entries()) {
  const user = id(), cid = id(); ids[p.name] = cid;
  await q("insert into app_user (id, email, name, role, email_verified) values ($1,$2,$3,'client',true)", [user, `${p.name.toLowerCase()}@example.test`, p.name]);
  await q("insert into client (id, user_id, coach_id, status, preferred_name, full_name, tier_id, started_on) values ($1,$2,$3,'active',$4,$5,$6,$7)", [cid, user, coach, p.name, p.full, tier, plus(today, -40)]);
  tokens[p.name] = await login(user, "client");
  const prog = id(), ver = id();
  await q("insert into programme (id, client_id, name) values ($1,$2,'Strength base')", [prog, cid]);
  await q("insert into programme_version (id, programme_id, client_id, version, status, created_by, published_at) values ($1,$2,$3,1,'published',$4,now() - interval '30 days')", [ver, prog, cid, coach]);
  const workouts = [];
  for (const [i, title] of ["Lower A", "Upper A", "Full body"].entries()) {
    const w = id(); workouts.push({ id: w, title });
    await q("insert into workout_template (id, programme_version_id, client_id, position, title) values ($1,$2,$3,$4,$5)", [w, ver, cid, i, title]);
    for (const [j, e] of [lifts[i], lifts[(i + 1) % 4]].entries()) {
      const we = id();
      await q("insert into workout_exercise (id, workout_template_id, client_id, position, exercise_id) values ($1,$2,$3,$4,$5)", [we, w, cid, j, e]);
      for (let k = 0; k < 2; k++) await q("insert into set_prescription (id, workout_exercise_id, client_id, position, type, reps_min, reps_max, rir, rest_seconds) values ($1,$2,$3,$4,'working',6,8,2,120)", [id(), we, cid, k]);
    }
  }
  const tv = id();
  await q("insert into nutrition_target_version (id, client_id, version, status, created_by, effective_from) values ($1,$2,1,'published',$3,current_date - 30)", [tv, cid, coach]);
  for (const [t, d, carbs] of [["training", 3, 250], ["rest", 4, 200]]) await q("insert into nutrition_day_target (version_id, client_id, day_type, protein_g, carbs_g, fat_g, days_per_week) values ($1,$2,$3,150,$4,65,$5)", [tv, cid, t, carbs, d]);

  await q("set session_replication_role = replica"); // history: the date guards are for the app
  for (let w = 0; w < p.weeks; w++) {
    const end = plus(due, -7 * w), older = p.weeks - 1 - w;
    const days = w === 0 ? [1, 3, 5] : [1, 3];
    for (const [i, off] of days.entries()) {
      const s = id(), day = plus(end, -7 + off);
      await q("insert into workout_session (id, client_id, workout_template_id, programme_version_id, title_snapshot, status, started_at, finished_at) values ($1,$2,$3,$4,$5,'finished',$6,$7)", [s, cid, workouts[i].id, ver, workouts[i].title, `${day}T18:00:00Z`, `${day}T18:50:00Z`]);
      for (const [j, e] of [lifts[i], lifts[(i + 1) % 4]].entries()) for (let k = 0; k < 2; k++)
        await q("insert into logged_set (id, session_id, client_id, exercise_id, position, type, load_kg, reps, rir, completed_at, device_key) values ($1,$2,$3,$4,$5,'working',$6,8,2,$7,$8)", [id(), s, cid, e, j * 2 + k, p.kg + older * 2.5 + j * 10, `${day}T18:${10 + j * 10 + k * 4}:00Z`, `${j}#${k}`]);
    }
    for (let i = 0; i < 7; i++) {
      const day = plus(end, -i);
      for (const h of habits.body) if ((i + n) % 3 !== 2 && (!h.days.length || h.days.includes(weekday(day))))
        await q("insert into habit_log (client_id, day, habit_key, plan_version_id, done, value) values ($1,$2,$3,$4,true,$5)", [cid, day, h.id, habits.id, h.kind === "tick" ? null : h.kind === "log" ? 78.4 - older * 0.2 : h.target]);
    }
    const answers = {};
    for (const x of form.body.sections.flatMap((s) => s.questions)) answers[x.id] = x.kind === "number" ? (x.unit === "kg" ? 78.4 : 8200) : x.kind === "scale" ? 7 - w : x.kind === "choice" ? x.options[0] : x.id === "win" ? "Felt strong on Lower A." : "Work was busy on Thursday, so I ate late.";
    await q("insert into checkin (id, client_id, template_version_id, due_on, submitted_at, answers, status, coach_reply, reviewed_at) values ($1,$2,$3,$4,$5,$6,'submitted',$7,$8)",
      [id(), cid, form.id, end, `${end}T19:${10 + n}:00Z`, JSON.stringify(answers), w ? "Good week. Keep the Thursday meal simple." : null, w ? `${plus(end, 1)}T09:00:00Z` : null]);
  }
  await q("set session_replication_role = origin");
  if (p.weeks) { // four days marked finished (one short on protein), two only part logged
    await q("set session_replication_role = replica");
    for (const i of [0, 1, 3, 4]) await q("insert into food_day_done (client_id, day) values ($1,$2)", [cid, plus(due, -i)]);
    await q("set session_replication_role = origin");
  }
  if (p.weeks) for (let i = 0; i < 6; i++) for (const [g, at] of [[45, "07:30"], [50, "12:40"], [i === 4 ? 10 : 55, "19:10"]].slice(0, i % 3 === 2 ? 1 : 3)) {
    const day = plus(due, -i);
    await q("insert into nutrition_entry (id, client_id, day, kind, protein_g, carbs_g, fat_g, kcal, created_at) values ($1,$2,$3,'macros',$4,50,15,$5,$6)", [id(), cid, day, g, g * 4 + 335, `${day}T${at}:00Z`]);
  }
}
if ((await q("select to_regclass('published_focus') t")).rows[0].t) {
  await q("update checkin set reply_extras = jsonb_build_object('loom', 'https://www.loom.com/embed/' || repeat('0', 32)) where client_id = $1 and coach_reply is not null", [ids.Sam]);
  await q(`insert into published_focus (checkin_id, client_id, body, kind, target, loom_at, starts_on)
    select id, client_id, 'Protein in every meal, starting with breakfast', 'protein', 5, 80, due_on + 1 from checkin where client_id = $1 and coach_reply is not null order by due_on desc limit 1`, [ids.Sam]);
}
writeFileSync(OUT, JSON.stringify({ base: BASE, cookieName: BASE.startsWith("https") ? "__Host-rdh_s" : "rdh_s", tokens, ids, coach, due, today }, null, 2));
console.log(`seeded ${people.length} fictional clients; sign-ins in ${OUT}`);
await db.end();
