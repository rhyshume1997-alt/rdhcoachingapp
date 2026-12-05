#!/usr/bin/env node
/**
 * Load and abuse test for the live app. Run it against a TEST server and database only: it makes
 * synthetic clients ("Stress 1"...), each with a copy of an existing client's published programme,
 * then hits the real HTTP API hard and checks the database agrees afterwards.
 *
 *   DATABASE_URL=postgres://rdh_app:...@host/db BASE=http://localhost:3000 \
 *     node scripts/stress-live.mjs [clients=40] [sessionsEach=3]
 *
 * Needs one client with a published programme already (the live e2e makes one). Never point this
 * at the real database: it refuses unless the database name contains "test", "e2e" or "dev", or
 * STRESS_I_MEAN_IT=1 is set.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import pg from "pg";

const BASE = process.env.BASE ?? "http://localhost:3000";
const N = Number(process.argv[2] ?? 40);
const SESSIONS = Number(process.argv[3] ?? 3);
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is required");
const dbName = new URL(url).pathname.slice(1);
if (!/test|e2e|dev/i.test(dbName) && process.env.STRESS_I_MEAN_IT !== "1") {
  console.error(`refusing: "${dbName}" doesn't look like a test database`);
  process.exit(2);
}

const db = new pg.Pool({ connectionString: url, max: 4 });
const sha = (s) => createHash("sha256").update(s).digest();
const uuidFrom = (s) => { const h = createHash("md5").update(s).digest("hex"); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`; };
const secure = BASE.startsWith("https");
const cookieName = secure ? "__Host-rdh_s" : "rdh_s";

/* ------------------------------ setup ------------------------------ */

async function setup() {
  const src = (await db.query(`
    select c.id, c.coach_id, c.tier_id from client c
      join programme p on p.client_id = c.id and p.active
      join programme_version v on v.programme_id = p.id and v.status = 'published'
     where c.archived_at is null and c.preferred_name not like 'Stress %' limit 1`)).rows[0];
  if (!src) throw new Error("no client with a published programme to copy: run the live e2e first");
  const tables = ["programme", "programme_version", "workout_template", "workout_exercise", "set_prescription"];
  const parent = { programme_version: ["programme_id"], workout_template: ["programme_version_id"], workout_exercise: ["workout_template_id"], set_prescription: ["workout_exercise_id"] };
  const clients = [];
  const run = Date.now().toString(36);
  for (let i = 0; i < N; i++) {
    const userId = randomUUID(), clientId = randomUUID(), token = randomBytes(32).toString("base64url");
    await db.query("begin");
    await db.query("insert into app_user (id, email, name, role, email_verified) values ($1, $2, $3, 'client', true)", [userId, `stress-${run}-${i}@example.invalid`, `Stress ${i + 1}`]);
    await db.query("insert into client (id, user_id, coach_id, status, preferred_name, tier_id, started_on) values ($1, $2, $3, 'active', $4, $5, current_date)", [clientId, userId, src.coach_id, `Stress ${i + 1}`, src.tier_id]);
    for (const t of tables) {
      const fk = parent[t] ?? [];
      // copy every row of the source client's table with new ids, keeping the links between them
      await db.query(`
        insert into ${t} select (jsonb_populate_record(null::${t}, to_jsonb(x) || jsonb_build_object(
          'id', md5(x.id::text || $2)::uuid, 'client_id', $2::uuid
          ${fk.map((f) => `, '${f}', md5(x.${f}::text || $2)::uuid`).join("")}
        ))).* from ${t} x where x.client_id = $1`, [src.id, clientId]);
    }
    await db.query("insert into auth_session (token_hash, user_id, role, expires_at, user_agent) values ($1, $2, 'client', now() + interval '1 day', 'stress')", [sha(Buffer.from(token)), userId]);
    await db.query("commit");
    const templates = (await db.query(`
      select t.id, t.programme_version_id from workout_template t join programme_version v on v.id = t.programme_version_id
       where t.client_id = $1 and v.status = 'published' order by t.position`, [clientId])).rows;
    const exercises = (await db.query(`
      select w.workout_template_id, w.exercise_id from workout_exercise w where w.client_id = $1 order by w.position`, [clientId])).rows;
    clients.push({ i, userId, clientId, token, templates, exercises });
  }
  return { clients, run };
}

/* ------------------------------ load ------------------------------ */

const lat = [];
const codes = new Map();
async function post(c, path, body, cookie = true) {
  const t0 = performance.now();
  const r = await fetch(BASE + path, {
    method: "POST",
    headers: { "content-type": "application/json", origin: BASE, ...(cookie ? { cookie: `${cookieName}=${c.token}` } : {}) },
    body: JSON.stringify(body),
  });
  const ms = performance.now() - t0;
  lat.push(ms);
  codes.set(r.status, (codes.get(r.status) ?? 0) + 1);
  return { status: r.status, body: await r.json().catch(() => null) };
}

function snapshot(c, sid, tpl, n, rev, status) {
  const exs = c.exercises.filter((e) => e.workout_template_id === tpl.id);
  const sets = [];
  for (let k = 0; k < n; k++) {
    const ex = exs[k % exs.length].exercise_id;
    sets.push({ id: `${ex}#${k}`, exerciseId: ex, setIndex: k, type: k === 0 ? "warmup" : "straight", loadKg: 40 + k * 2.5, reps: 8, rir: 2, completedAt: new Date().toISOString() });
  }
  return { id: sid, workoutId: tpl.id, prescriptionVersion: 1, title: "Stress", status, startedAt: new Date(Date.now() - 3600_000).toISOString(), finishedAt: status === "finished" ? new Date().toISOString() : null, sets, notes: "", rev };
}

/** One client's phone: starts a session, logs sets one by one (each op twice, like a retry after a dropped reply), finishes. */
async function phone(c) {
  const problems = [];
  const expect = [];
  for (let s = 0; s < SESSIONS; s++) {
    const tpl = c.templates[s % c.templates.length];
    const sid = randomUUID();
    const total = 12;
    let rev = 0;
    const send = async (kind, n, status) => {
      rev++;
      const op = { opId: randomUUID(), kind, sessionId: sid, payload: {} };
      const snap = snapshot(c, sid, tpl, n, rev, status);
      const [a, b] = await Promise.all([post(c, "/api/sync", { op, session: snap }), post(c, "/api/sync", { op, session: snap })]);
      const results = [a.body?.result, b.body?.result].sort().join(",");
      if (a.status !== 200 || b.status !== 200) problems.push(`${kind}: ${a.status}/${b.status} ${JSON.stringify(a.body)}`);
      else if (results !== "applied,duplicate") problems.push(`${kind}: dedupe gave ${results}`);
    };
    await send("session.start", 0, "active");
    for (let k = 1; k <= total; k++) await send("set.upsert", k, "active");
    // a stale snapshot arriving late (rev lower than what's stored) must change nothing
    const stale = { op: { opId: randomUUID(), kind: "set.upsert", sessionId: sid, payload: {} }, session: snapshot(c, sid, tpl, 2, 1, "active") };
    const st = await post(c, "/api/sync", stale);
    if (st.status !== 200) problems.push(`stale: ${st.status}`);
    await send("session.finish", total, "finished");
    expect.push({ sid, sets: total });
  }
  return { problems, expect };
}

/** Things that must fail, sent at the same time as the real load. */
async function attacker(clients) {
  const problems = [];
  const [a, b] = clients;
  const tplA = a.templates[0];
  // Bo writes into Alex's workout
  let r = await post(b, "/api/sync", { op: { opId: randomUUID(), kind: "session.start", sessionId: randomUUID(), payload: {} }, session: snapshot(a, randomUUID(), tplA, 1, 1, "active") });
  if (r.status !== 422) problems.push(`cross-client template write got ${r.status}`);
  // no cookie, bad cookie, wrong origin, junk, too big
  r = await post(a, "/api/sync", { op: { opId: randomUUID(), kind: "session.start" } }, false);
  if (r.status !== 401) problems.push(`no cookie got ${r.status}`);
  r = await post({ token: "x".repeat(43) }, "/api/sync", { op: { opId: randomUUID(), kind: "session.start" } });
  if (r.status !== 401) problems.push(`bad cookie got ${r.status}`);
  const evil = await fetch(BASE + "/api/sync", { method: "POST", headers: { origin: "https://evil.example", cookie: `${cookieName}=${a.token}`, "content-type": "application/json" }, body: "{}" });
  if (evil.status !== 403) problems.push(`foreign origin got ${evil.status}`);
  const junk = await fetch(BASE + "/api/sync", { method: "POST", headers: { origin: BASE, cookie: `${cookieName}=${a.token}`, "content-type": "application/json" }, body: "{not json" });
  if (junk.status !== 400) problems.push(`junk json got ${junk.status}`);
  const big = await fetch(BASE + "/api/sync", { method: "POST", headers: { origin: BASE, cookie: `${cookieName}=${a.token}`, "content-type": "application/json" }, body: JSON.stringify({ pad: "x".repeat(600_000) }) });
  if (big.status !== 413) problems.push(`600KB body got ${big.status}`);
  // a session id that belongs to someone else, with your own template
  const theirs = (await db.query("select id from workout_session where client_id = $1 limit 1", [a.clientId])).rows[0];
  if (theirs) {
    r = await post(b, "/api/sync", { op: { opId: randomUUID(), kind: "set.upsert", sessionId: theirs.id, payload: {} }, session: snapshot(b, theirs.id, b.templates[0], 1, 999, "active") });
    if (r.status !== 422) problems.push(`hijack session got ${r.status}`);
  }
  // SQL-ish strings and silly numbers are data, never code
  r = await post(a, "/api/sync", { op: { opId: randomUUID(), kind: "note.upsert", sessionId: randomUUID(), payload: { exerciseId: a.exercises[0].exercise_id, text: "'); drop table logged_set; --" } } });
  if (r.status !== 200) problems.push(`note with quotes got ${r.status}`);
  const s = snapshot(a, randomUUID(), tplA, 1, 1, "active");
  s.sets[0].loadKg = 1e9;
  r = await post(a, "/api/sync", { op: { opId: randomUUID(), kind: "set.upsert", sessionId: s.id, payload: {} }, session: s });
  if (r.status !== 422) problems.push(`absurd load got ${r.status}`);
  // media: someone else's photo id, and a non-image upload
  const photo = (await db.query("select id from media limit 1")).rows[0];
  if (photo) {
    const m = await fetch(`${BASE}/api/media/${photo.id}`, { headers: { cookie: `${cookieName}=${b.token}` } });
    if (m.status !== 404) problems.push(`someone else's photo got ${m.status}`);
  }
  const fd = new FormData();
  fd.set("file", new Blob([Buffer.from("%PDF-1.7 not an image")], { type: "image/jpeg" }), "x.jpg");
  fd.set("mediaId", randomUUID());
  const up = await fetch(`${BASE}/api/media`, { method: "POST", headers: { origin: BASE, cookie: `${cookieName}=${a.token}` }, body: fd });
  if (up.status < 400 || up.status >= 500) problems.push(`fake image upload got ${up.status}`);
  return problems;
}

/** Pages under load: each client opens Today, Train and Progress. */
async function pages(c) {
  const problems = [];
  for (const p of ["/app", "/app/train", "/app/progress", "/app/food"]) {
    const t0 = performance.now();
    const r = await fetch(BASE + p, { headers: { cookie: `${cookieName}=${c.token}` }, redirect: "manual" });
    lat.push(performance.now() - t0);
    codes.set(r.status, (codes.get(r.status) ?? 0) + 1);
    if (r.status !== 200) problems.push(`${p} got ${r.status}`);
    const html = await r.text();
    for (const other of ["Stress " + (c.i === 0 ? 2 : 1)]) if (html.includes(`>${other}<`)) problems.push(`${p} shows another client's name`);
  }
  return problems;
}

/* ------------------------------ run ------------------------------ */

const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] ?? 0; };

const t0 = performance.now();
console.log(`setting up ${N} synthetic clients...`);
const { clients, run } = await setup();
console.log(`load: ${N} phones x ${SESSIONS} sessions x 14 ops, each sent twice at once, plus page loads and attacks`);
const tl = performance.now();
const [phoneResults, attack, pageResults] = await Promise.all([
  Promise.all(clients.map(phone)),
  attacker(clients),
  Promise.all(clients.map(pages)),
]);
const loadMs = performance.now() - tl;

// the database must agree with what the phones sent
const problems = [...attack, ...pageResults.flat(), ...phoneResults.flatMap((r) => r.problems)];
for (const [k, c] of clients.entries()) {
  for (const e of phoneResults[k].expect) {
    const row = (await db.query("select status::text, (select count(*)::int from logged_set where session_id = $1) n, (select count(*)::int from logged_set where session_id = $1 and client_id <> $2) wrong from workout_session where id = $1", [e.sid, c.clientId])).rows[0];
    if (!row) problems.push(`${c.i}: session ${e.sid} missing`);
    else if (row.status !== "finished" || row.n !== e.sets || row.wrong) problems.push(`${c.i}: session ${row.status} with ${row.n}/${e.sets} sets (${row.wrong} under another client)`);
  }
}
const intact = (await db.query("select to_regclass('public.logged_set') is not null ok")).rows[0].ok;
if (!intact) problems.push("logged_set is gone");

console.log(`\nrequests: ${lat.length} in ${(loadMs / 1000).toFixed(1)}s (${Math.round(lat.length / (loadMs / 1000))}/s)`);
console.log(`status codes: ${[...codes.entries()].sort().map(([k, v]) => `${k}x${v}`).join("  ")}`);
console.log(`latency ms: p50 ${pct(lat, 50).toFixed(0)}  p95 ${pct(lat, 95).toFixed(0)}  p99 ${pct(lat, 99).toFixed(0)}  max ${Math.max(...lat).toFixed(0)}`);

// tidy up the synthetic clients unless asked to keep them
if (process.env.STRESS_KEEP !== "1") {
  const ids = clients.map((c) => c.clientId);
  const users = clients.map((c) => c.userId);
  await db.query("begin");
  for (const t of ["logged_set", "workout_session", "processed_op", "client_exercise_note", "set_prescription", "workout_exercise", "workout_template", "programme_version", "programme"]) {
    await db.query(`delete from ${t} where client_id = any($1::uuid[])`, [ids]).catch(async (e) => { throw new Error(`${t}: ${e.message}`); });
  }
  await db.query("delete from auth_session where user_id = any($1::uuid[])", [users]);
  await db.query("delete from client where id = any($1::uuid[])", [ids]);
  await db.query("delete from app_user where id = any($1::uuid[])", [users]);
  await db.query("commit");
}
await db.end();

console.log(`total ${((performance.now() - t0) / 1000).toFixed(1)}s, run ${run}`);
if (problems.length) {
  console.log(`\nFAILED (${problems.length}):\n  ` + [...new Set(problems)].slice(0, 30).join("\n  "));
  process.exit(1);
}
console.log("\nall checks passed");
