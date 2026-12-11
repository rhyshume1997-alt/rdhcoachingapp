#!/usr/bin/env node
/**
 * QA only: a realistic peak hour for the live app, against a TEST server and database.
 *
 *   DATABASE_URL=postgresql://rdh_app:...@127.0.0.1:5434/rdh_e2e_s BASE=http://localhost:3209 \
 *     node scripts/qa/load-day.mjs [clients=40] [sessionsEach=2]
 *
 * Makes synthetic clients ("Load 1"...) on the tier and programme of an existing client (run the
 * live e2e first), then, all at once: phones sync sets through /api/sync (every op sent twice at
 * once, some re-sent later, plus stale snapshots), food is added through the real server action
 * (some adds two at once), habits are ticked (the same habit twice at once), check-ins go in with
 * small generated JPEGs (the same photo uploaded twice at once), everyone races for one booking
 * slot and then to move into another, off-plan sessions are logged, and Rhys keeps loading Today,
 * Check-ins and a client page. Afterwards the database is checked against what was sent.
 * Refuses any database whose name doesn't contain test, e2e or dev.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import pg from "pg";
import { callAction } from "./action.mjs";

const BASE = process.env.BASE ?? "http://localhost:3209";
const N = Number(process.argv[2] ?? 40);
const SESSIONS = Number(process.argv[3] ?? 2);
const ONLY = process.env.ONLY ?? ""; // "booking": just the booking races
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is required");
if (!/test|e2e|dev/i.test(new URL(url).pathname)) { console.error("refusing: not a test database"); process.exit(2); }
const db = new pg.Pool({ connectionString: url, max: 4 });
const sha = (s) => createHash("sha256").update(s).digest();
const cookieOf = (token) => `rdh_s=${token}`;
// a real 1x1 JPEG (nothing in it but a grey pixel)
const JPEG = Buffer.from("/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=", "base64");

/* ------------------------------ metrics ------------------------------ */
const stats = new Map(); // route -> { ms: [], codes: Map }
const problems = [];
function rec(route, status, ms) {
  const s = stats.get(route) ?? { ms: [], codes: new Map() };
  s.ms.push(ms); s.codes.set(status, (s.codes.get(status) ?? 0) + 1);
  stats.set(route, s);
}
async function http(route, path, init = {}) {
  const t0 = performance.now();
  let r;
  try { r = await fetch(BASE + path, { redirect: "manual", ...init }); } catch (e) { rec(route, "neterr", performance.now() - t0); return { status: 0, body: null, text: String(e) }; }
  const text = await r.text();
  rec(route, r.status, performance.now() - t0);
  let body = null; try { body = JSON.parse(text); } catch { /* html */ }
  return { status: r.status, body, text };
}
async function action(route, c, page, name, args, file) {
  const r = await callAction(BASE, page, name, args, cookieOf(c.token), file).catch((e) => ({ status: 0, value: undefined, ms: 0, raw: `${String(e)}${e?.cause ? ` (${e.cause.code ?? e.cause.message ?? e.cause})` : ""}` }));
  rec(`action ${route}`, r.status, r.ms);
  if (r.status !== 200) problems.push(`${route}: HTTP ${r.status} ${r.raw.slice(0, 120)}`);
  return r.value;
}
const sync = (c, body) => http("POST /api/sync", "/api/sync", { method: "POST", headers: { "content-type": "application/json", origin: BASE, cookie: cookieOf(c.token) }, body: JSON.stringify(body) });

/* ------------------------------ setup ------------------------------ */
const londonDate = (d = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(d);
const addDays = (date, n) => new Date(Date.parse(`${date}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const isoDow = (date) => { const d = new Date(`${date}T12:00:00Z`).getUTCDay(); return d === 0 ? 7 : d; };

async function setup() {
  const src = (await db.query(`
    select c.id, c.coach_id, c.tier_id from client c
      join programme p on p.client_id = c.id and p.active
      join programme_version v on v.programme_id = p.id and v.status = 'published'
     where c.status = 'active' and c.user_id is not null and c.preferred_name not like 'Load %' limit 1`)).rows[0];
  if (!src) throw new Error("no client with a published programme to copy: run the live e2e first");
  const tables = ["programme", "programme_version", "workout_template", "workout_exercise", "set_prescription"];
  const parent = { programme_version: ["programme_id"], workout_template: ["programme_version_id"], workout_exercise: ["workout_template_id"], set_prescription: ["workout_exercise_id"] };
  const run = Date.now().toString(36);
  const clients = [];
  for (let i = 0; i < N; i++) {
    const userId = randomUUID(), clientId = randomUUID(), token = randomBytes(32).toString("base64url");
    await db.query("begin");
    await db.query("insert into app_user (id, email, name, role, email_verified) values ($1, $2, $3, 'client', true)", [userId, `load-${run}-${i}@example.invalid`, `Load ${i + 1}`]);
    await db.query("insert into client (id, user_id, coach_id, status, preferred_name, tier_id, started_on) values ($1, $2, $3, 'active', $4, $5, current_date - 30)", [clientId, userId, src.coach_id, `Load ${i + 1}`, src.tier_id]);
    for (const t of tables) {
      const fk = parent[t] ?? [];
      await db.query(`
        insert into ${t} select (jsonb_populate_record(null::${t}, to_jsonb(x) || jsonb_build_object(
          'id', md5(x.id::text || $2)::uuid, 'client_id', $2::uuid
          ${fk.map((f) => `, '${f}', md5(x.${f}::text || $2)::uuid`).join("")}
        ))).* from ${t} x where x.client_id = $1`, [src.id, clientId]);
    }
    await db.query("insert into auth_session (token_hash, user_id, role, expires_at, user_agent) values ($1, $2, 'client', now() + interval '2 hours', 'qa-load')", [sha(Buffer.from(token)), userId]);
    await db.query("commit");
    const templates = (await db.query(`select t.id from workout_template t join programme_version v on v.id = t.programme_version_id where t.client_id = $1 and v.status = 'published' order by t.position`, [clientId])).rows;
    const exercises = (await db.query("select workout_template_id, exercise_id from workout_exercise where client_id = $1 order by position", [clientId])).rows;
    clients.push({ i, userId, clientId, token, templates, exercises });
  }
  const rhysToken = randomBytes(32).toString("base64url");
  await db.query("insert into auth_session (token_hash, user_id, role, expires_at, user_agent) values ($1, $2, 'coach', now() + interval '2 hours', 'qa-load')", [sha(Buffer.from(rhysToken)), src.coach_id]);
  const form = (await db.query("select v.id, v.body from checkin_template_version v where v.tier_id = $1 and v.status = 'published'", [src.tier_id])).rows[0];
  const habits = (await db.query("select body from habit_plan_version where tier_id = $1 and status = 'published'", [src.tier_id])).rows[0]?.body ?? [];
  const type = (await db.query("select id, notice_hours, per_week from session_type where coach_id = $1 and enabled order by name limit 1", [src.coach_id])).rows[0];
  return { clients, run, src, rhys: { token: rhysToken }, form, habits, type };
}

/* ------------------------------ the phone: sets ------------------------------ */
function snapshot(c, sid, tpl, n, rev, status) {
  const exs = c.exercises.filter((e) => e.workout_template_id === tpl.id);
  const sets = [];
  for (let k = 0; k < n; k++) {
    const ex = exs[k % exs.length].exercise_id;
    sets.push({ id: `${ex}#${k}`, exerciseId: ex, setIndex: k, type: k === 0 ? "warmup" : "straight", loadKg: 40 + k * 2.5, reps: 8, rir: 2, completedAt: new Date().toISOString() });
  }
  return { id: sid, workoutId: tpl.id, prescriptionVersion: 1, title: "Load", status, startedAt: new Date(Date.now() - 3600_000).toISOString(), finishedAt: status === "finished" ? new Date().toISOString() : null, sets, notes: "", rev };
}
async function sets(c) {
  const expect = [];
  const resend = [];
  for (let s = 0; s < SESSIONS; s++) {
    const tpl = c.templates[s % c.templates.length];
    const sid = randomUUID();
    const total = 10;
    let rev = 0;
    const send = async (kind, n, status) => {
      rev++;
      const body = { op: { opId: randomUUID(), kind, sessionId: sid, payload: {} }, session: snapshot(c, sid, tpl, n, rev, status) };
      const [a, b] = await Promise.all([sync(c, body), sync(c, body)]);
      const res = [a.body?.result, b.body?.result].sort().join(",");
      if (a.status !== 200 || b.status !== 200) problems.push(`sync ${kind}: ${a.status}/${b.status} ${JSON.stringify(a.body)}`);
      else if (res !== "applied,duplicate") problems.push(`sync ${kind}: twice at once gave ${res}`);
      if (Math.random() < 0.3) resend.push(body); // the reply was lost: the phone sends it again later
    };
    await send("session.start", 0, "active");
    for (let k = 1; k <= total; k++) await send("set.upsert", k, "active");
    const stale = await sync(c, { op: { opId: randomUUID(), kind: "set.upsert", sessionId: sid, payload: {} }, session: snapshot(c, sid, tpl, 2, 1, "active") });
    if (stale.status !== 200) problems.push(`stale snapshot: ${stale.status}`);
    await send("session.finish", total, "finished");
    expect.push({ sid, sets: total });
  }
  for (const body of resend) {
    const r = await sync(c, body);
    if (r.status !== 200 || r.body?.result !== "duplicate") problems.push(`late retry: ${r.status} ${JSON.stringify(r.body)}`);
  }
  return expect;
}

/* ------------------------------ food, habits, off-plan ------------------------------ */
async function food(c) {
  const sent = [];
  const add = async (v) => {
    const r = await action("addFoodAction", c, "/app/food", "addFoodAction", [v]);
    if (r?.ok) sent.push(r.entry.kcal); else problems.push(`food add refused: ${JSON.stringify(r)}`);
  };
  await add({ kind: "macros", proteinG: 30, carbsG: 50, fatG: 10 });
  await Promise.all([add({ kind: "kcal", kcal: 250 }), add({ kind: "macros", proteinG: 20, carbsG: 0, fatG: 5 })]); // two tabs, or a double tap
  await Promise.all([add({ kind: "kcal", kcal: 100 }), add({ kind: "kcal", kcal: 75 }), add({ kind: "macros", proteinG: 10, carbsG: 10, fatG: 10 })]);
  return sent;
}
async function habitTicks(c, habits) {
  const last = {};
  for (const h of habits) {
    const value = h.kind === "target" ? h.target : null;
    const [a, b] = await Promise.all([
      action("setHabitAction", c, "/app", "setHabitAction", [h.id, true, value]),
      action("setHabitAction", c, "/app", "setHabitAction", [h.id, true, value]),
    ]);
    if (!a?.ok || !b?.ok) problems.push(`habit ${h.id}: ${JSON.stringify(a)} / ${JSON.stringify(b)}`);
    last[h.id] = value;
  }
  return last;
}
async function offPlan(c) {
  const r = await action("logOffPlanAction", c, "/app/train", "logOffPlanAction", [{ type: "class", minutes: 45, rpe: 7, label: "Spin", date: londonDate() }]);
  if (!r?.ok) problems.push(`off-plan: ${JSON.stringify(r)}`);
  return r?.ok ? 1 : 0;
}

/* ------------------------------ check-in with photos ------------------------------ */
async function checkin(c, form) {
  const today = londonDate();
  const monday = addDays(today, 1 - isoDow(today));
  const dueOn = addDays(monday, form.body.dueDay - 1);
  const media = [];
  for (const slot of ["front", "side"]) {
    const id = randomUUID();
    const up = () => { const fd = new FormData(); fd.set("file", new Blob([JPEG], { type: "image/jpeg" }), "p.jpg"); fd.set("mediaId", id); fd.set("slot", slot); return http("POST /api/media", "/api/media", { method: "POST", headers: { origin: BASE, cookie: cookieOf(c.token) }, body: fd }); };
    // the same photo twice at once: a retry racing the first try
    const [a, b] = await Promise.all([up(), up()]);
    if (a.status !== 200 || b.status !== 200) problems.push(`photo twice at once: ${a.status}/${b.status} ${a.text.slice(0, 80)} | ${b.text.slice(0, 80)}`);
    media.push({ id, slot, caption: slot === "front" ? "<img src=x onerror=alert(1)> caption" : null });
  }
  const answers = { avg_weight: 80.4, energy: 7, sleep: 6, hunger: 5, adherence: "Close most days", win: `<script>alert("xss ${c.i}")</script> Hit my steps` };
  const id = randomUUID();
  const op = { opId: randomUUID(), kind: "checkin.submit", sessionId: id, payload: { id, formId: form.id, dueOn, answers, media } };
  const [a, b] = await Promise.all([sync(c, { op }), sync(c, { op })]);
  if (a.status !== 200 || b.status !== 200) problems.push(`check-in: ${a.status}/${b.status} ${JSON.stringify(a.body)} ${JSON.stringify(b.body)}`);
  // the phone thinks it failed and sends the same check-in again with a new op id
  const again = await sync(c, { op: { ...op, opId: randomUUID() } });
  if (again.status !== 200) problems.push(`check-in resend: ${again.status} ${JSON.stringify(again.body)}`);
  return { id, media: media.map((m) => m.id) };
}

/* ------------------------------ bookings ------------------------------ */
function slotFor(k, base) {
  // 16 one-hour slots a day from 06:00, starting `base` days ahead
  const day = addDays(londonDate(), base + Math.floor(k / 16));
  return { date: day, start: `${String(6 + (k % 16)).padStart(2, "0")}:00` };
}
async function bookingRace(clients, type) {
  // everyone at once for one slot, 9 days out (well past the notice)
  const race = slotFor(4, 9);
  const out = await Promise.all(clients.map((c) => action("bookAction", c, "/app/book", "bookAction", [type.id, race.date, race.start])));
  const won = out.filter((r) => r?.ok).length;
  if (won !== 1) problems.push(`booking race: ${won} clients got the same slot`);
  // each then books a slot of their own, later the same week-ish
  const own = await Promise.all(clients.map((c, k) => action("bookAction", c, "/app/book", "bookAction", [type.id, slotFor(k + 20, 9).date, slotFor(k + 20, 9).start]).then((r) => ({ c, r }))));
  const mine = own.filter((x) => x.r?.ok);
  if (mine.length !== clients.length) problems.push(`own bookings: ${clients.length - mine.length} refused (${[...new Set(own.filter((x) => !x.r?.ok).map((x) => x.r?.error))].join("; ")})`);
  // everyone moves into the same free slot at once
  const target = slotFor(13, 9);
  const moved = await Promise.all(mine.map(({ c, r }) => action("moveBookingAction", c, "/app/book", "moveBookingAction", [r.id, target.date, target.start])));
  const mv = moved.filter((r) => r?.ok).length;
  if (mv !== 1) problems.push(`move race: ${mv} bookings moved into the same slot (${[...new Set(moved.filter((r) => !r?.ok).map((r) => r?.error))].join('; ')})`);
  // and the same client double-tapping Book on a fresh slot
  const c0 = clients[1];
  const dbl = await Promise.all([0, 1].map(() => action("bookAction", c0, "/app/book", "bookAction", [type.id, slotFor(1, 16).date, slotFor(1, 16).start])));
  if (dbl.filter((r) => r?.ok).length > 1) problems.push("double tap booked twice");
  return { race, target, won, moved: mv };
}

/* ------------------------------ Rhys ------------------------------ */
async function rhysPages(rhys, clients, until) {
  let n = 0;
  const cookie = cookieOf(rhys.token);
  while (Date.now() < until()) {
    const c = clients[n % clients.length];
    for (const [route, path] of [["GET /rhys", "/rhys"], ["GET /rhys/check-ins", "/rhys/check-ins"], ["GET /rhys/clients/[id]", `/rhys/clients/${c.clientId}`], ["GET /rhys/clients", "/rhys/clients"]]) {
      const r = await http(route, path, { headers: { cookie } });
      if (r.status !== 200) problems.push(`${route}: ${r.status}`);
      if (/<script>alert\("xss/.test(r.text) || /<img src=x onerror/.test(r.text)) problems.push(`${route}: unescaped client text in HTML`);
    }
    n++;
  }
  return n;
}
async function clientPages(c) {
  for (const p of ["/app", "/app/food", "/app/train", "/app/book", "/app/team", "/app/progress"]) {
    const r = await http(`GET ${p}`, p, { headers: { cookie: cookieOf(c.token) } });
    if (r.status !== 200) problems.push(`${p}: ${r.status}`);
  }
}

/* ------------------------------ run ------------------------------ */
const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] ?? 0; };
const T0 = performance.now();
console.log(`setting up ${N} synthetic clients...`);
const S = await setup();
const notesBefore = Number((await db.query("select count(*) n from notification")).rows[0].n);
console.log(`load: ${N} clients, ${SESSIONS} sessions each, food, habits, check-ins with photos, booking races, off-plan, Rhys browsing`);
let done = false;
const tl = performance.now();
const [perClient, booking, rhysLoops] = await Promise.all([
  Promise.all(S.clients.map(async (c) => {
    if (ONLY === "booking") return null;
    const [ex, fd, hb, ci, op] = await Promise.all([sets(c), food(c), habitTicks(c, S.habits), checkin(c, S.form), offPlan(c), clientPages(c)]);
    return { ex, fd, hb, ci, op };
  })),
  S.type ? bookingRace(S.clients, S.type) : Promise.resolve(null),
  rhysPages(S.rhys, S.clients, () => (done ? 0 : Infinity)),
].map((p, i) => (i < 2 ? p.finally(() => { if (i === 0) done = true; }) : p)));
const loadMs = performance.now() - tl;

/* ------------------------------ the database must agree ------------------------------ */
const ids = S.clients.map((c) => c.clientId);
const q = async (sql, args = []) => (await db.query(sql, args)).rows;
for (const [k, c] of S.clients.entries()) {
  const r = perClient[k];
  if (!r) continue;
  for (const e of r.ex) {
    const row = (await q("select status::text, (select count(*)::int from logged_set where session_id = $1) n, (select count(*)::int from (select device_key from logged_set where session_id = $1 group by device_key having count(*) > 1) d) dup from workout_session where id = $1", [e.sid]))[0];
    if (!row) problems.push(`${c.i}: session missing`);
    else if (row.status !== "finished" || row.n !== e.sets || row.dup) problems.push(`${c.i}: session ${row.status} with ${row.n}/${e.sets} sets, ${row.dup} duplicated`);
  }
  const fe = await q("select kcal from nutrition_entry where client_id = $1", [c.clientId]);
  if (fe.length !== r.fd.length) problems.push(`${c.i}: ${fe.length} food entries for ${r.fd.length} adds`);
  const sumE = fe.reduce((s, x) => s + x.kcal, 0);
  const log = (await q("select kcal, protein_g, carbs_g, fat_g from nutrition_log where client_id = $1 and day = $2", [c.clientId, londonDate()]))[0];
  const sumP = (await q("select coalesce(sum(protein_g),0)::int p from nutrition_entry where client_id = $1", [c.clientId]))[0].p;
  if (!log || log.kcal !== sumE || log.protein_g !== sumP) problems.push(`${c.i}: day total drifted: nutrition_log kcal ${log?.kcal} protein ${log?.protein_g}, entries add up to ${sumE} kcal ${sumP} protein`);
  const hl = await q("select habit_key, done, value::float v from habit_log where client_id = $1 and day = $2", [c.clientId, londonDate()]);
  if (hl.length !== Object.keys(r.hb).length) problems.push(`${c.i}: ${hl.length} habit rows for ${Object.keys(r.hb).length} habits`);
  const ck = await q("select id, (select count(*)::int from media m where m.checkin_id = k.id) photos from checkin k where client_id = $1", [c.clientId]);
  if (ck.length !== 1 || ck[0].photos !== 2) problems.push(`${c.i}: ${ck.length} check-ins, photos ${ck.map((x) => x.photos)}`);
  const ce = await q("select count(*)::int n from cardio_entry where client_id = $1", [c.clientId]);
  if (ce[0].n !== r.op) problems.push(`${c.i}: ${ce[0].n} off-plan rows for ${r.op}`);
}
const overlaps = await q(`select count(*)::int n from booking a join booking b on a.coach_id = b.coach_id and a.id < b.id
  and a.status = 'booked' and b.status = 'booked' and tstzrange(a.starts_at, a.ends_at) && tstzrange(b.starts_at, b.ends_at)`);
if (overlaps[0].n) problems.push(`${overlaps[0].n} overlapping bookings`);
const dupNotes = await q("select dedupe_key, count(*)::int n from notification group by dedupe_key having count(*) > 1");
if (dupNotes.length) problems.push(`${dupNotes.length} duplicated notification keys`);
const notes = await q("select kind, count(*)::int n from notification where sent_at > now() - interval '1 hour' group by kind order by kind");
const notesAfter = Number((await db.query("select count(*) n from notification")).rows[0].n);
const leak = await q("select title, body from notification where sent_at > now() - interval '1 hour' and (body ~* '(kcal|weight|kg|photo|protein)' or title ~* '(kcal|weight|kg|photo|protein)')");
if (leak.length) problems.push(`notifications mention health data: ${JSON.stringify(leak.slice(0, 3))}`);

/* ------------------------------ report ------------------------------ */
let all = [], total = 0, errs = 0, fivexx = 0;
console.log(`\n${"route".padEnd(34)} ${"n".padStart(5)} ${"p50".padStart(6)} ${"p95".padStart(6)} ${"max".padStart(6)}  codes`);
for (const [route, s] of [...stats.entries()].sort()) {
  all = all.concat(s.ms); total += s.ms.length;
  for (const [code, n] of s.codes) { if (code === 0 || code === "neterr" || code >= 400) errs += n; if (code >= 500) fivexx += n; }
  console.log(`${route.padEnd(34)} ${String(s.ms.length).padStart(5)} ${pct(s.ms, 50).toFixed(0).padStart(6)} ${pct(s.ms, 95).toFixed(0).padStart(6)} ${Math.max(...s.ms).toFixed(0).padStart(6)}  ${[...s.codes.entries()].map(([k, v]) => `${k}x${v}`).join(" ")}`);
}
console.log(`\nrequests ${total} in ${(loadMs / 1000).toFixed(1)}s (${Math.round(total / (loadMs / 1000))}/s), errors ${errs} (${((errs / total) * 100).toFixed(2)}%), 5xx ${fivexx}`);
console.log(`all routes: p50 ${pct(all, 50).toFixed(0)}ms p95 ${pct(all, 95).toFixed(0)}ms`);
console.log(`booking: race ${booking?.won} winner(s), move race ${booking?.moved} moved; Rhys loops ${rhysLoops}`);
console.log(`notifications: ${notesAfter - notesBefore} new (${notes.map((x) => `${x.kind}x${x.n}`).join(" ")})`);

if (process.env.LOAD_KEEP !== "1") {
  await db.query("begin");
  for (const t of ["logged_set", "workout_session", "processed_op", "nutrition_entry", "nutrition_log", "habit_log", "cardio_entry", "notification"]) await db.query(`delete from ${t} where client_id = any($1::uuid[])`, [ids]);
  await db.query("delete from booking where client_id = any($1::uuid[])", [ids]);
  await db.query("update media set checkin_id = null where owner_client_id = any($1::uuid[])", [ids]);
  await db.query("delete from checkin where client_id = any($1::uuid[])", [ids]);
  await db.query("delete from media where owner_client_id = any($1::uuid[])", [ids]);
  for (const t of ["set_prescription", "workout_exercise", "workout_template", "programme_version", "programme"]) await db.query(`delete from ${t} where client_id = any($1::uuid[])`, [ids]);
  await db.query("delete from auth_session where user_agent = 'qa-load'");
  await db.query("commit").catch(async (e) => { console.log("cleanup failed (kept rows):", e.message); await db.query("rollback"); });
}
await db.end();
console.log(`total ${((performance.now() - T0) / 1000).toFixed(1)}s, run ${S.run}`);
if (problems.length) {
  const counts = new Map();
  for (const p of problems) { const k = p.replace(/^\d+: /, "N: ").replace(/[0-9a-f-]{36}/g, "<id>").slice(0, 200); counts.set(k, (counts.get(k) ?? 0) + 1); }
  console.log(`\nPROBLEMS (${problems.length}):\n  ` + [...counts.entries()].map(([k, n]) => `${n}x ${k}`).slice(0, 40).join("\n  "));
  process.exit(1);
}
console.log("\nall checks passed");
