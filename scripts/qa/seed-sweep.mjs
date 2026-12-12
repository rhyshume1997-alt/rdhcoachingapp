#!/usr/bin/env node
/**
 * Seeds a TEST database for the button sweep (e2e/sweep.spec.ts) and writes sign-in cookies for it.
 * Run the live e2e first on an empty database (it makes Rhys, Sam and Bo), then:
 *
 *   DATABASE_URL=postgresql://rdh_app:...@127.0.0.1:5434/rdh_e2e_b BASE=http://localhost:3211 \
 *     node scripts/qa/seed-sweep.mjs [out=$TMPDIR/rdh-sweep-auth.json]
 *
 * Adds a third synthetic client ("Ash Test") with a copy of Sam's programme and a few finished
 * sessions over the last three weeks, then makes sessions for Rhys, Sam, Bo and Ash. Synthetic
 * data only. Refuses any database whose name doesn't contain "test", "e2e" or "dev".
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import pg from "pg";

const BASE = process.env.BASE ?? "http://localhost:3211";
const OUT = process.argv[2] ?? join(tmpdir(), "rdh-sweep-auth.json");
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is required");
const dbName = new URL(url).pathname.slice(1);
if (!/test|e2e|dev/i.test(dbName)) {
  console.error(`refusing: "${dbName}" doesn't look like a test database`);
  process.exit(2);
}

const db = new pg.Pool({ connectionString: url, max: 2 });
const sha = (s) => createHash("sha256").update(s).digest();
const one = async (q, p) => (await db.query(q, p)).rows[0];

async function session(userId, role) {
  const token = randomBytes(32).toString("base64url");
  await db.query("insert into auth_session (token_hash, user_id, role, expires_at, user_agent) values ($1, $2, $3, now() + interval '2 days', 'sweep')", [sha(Buffer.from(token)), userId, role]);
  return token;
}

const rhys = await one("select u.id from app_user u join coach c on c.user_id = u.id limit 1");
const sam = await one("select c.id, c.user_id, c.coach_id, c.tier_id from client c where c.preferred_name = 'Sam' and c.status = 'active'");
const bo = await one("select c.id, c.user_id from client c where c.preferred_name = 'Bo' and c.status = 'active'");
if (!rhys || !sam || !bo) throw new Error("run the live e2e on this database first (it makes Rhys, Sam and Bo)");

// Ash: a third client with Sam's programme
let ash = await one("select c.id, c.user_id from client c where c.preferred_name = 'Ash Test'");
if (!ash) {
  const userId = randomUUID(), clientId = randomUUID();
  await db.query("begin");
  await db.query("insert into app_user (id, email, name, role, email_verified) values ($1, 'ash@example.test', 'Ash Test', 'client', true)", [userId]);
  await db.query("insert into client (id, user_id, coach_id, status, preferred_name, tier_id, started_on) values ($1, $2, $3, 'active', 'Ash Test', $4, current_date - 30)", [clientId, userId, sam.coach_id, sam.tier_id]);
  const parent = { programme_version: ["programme_id"], workout_template: ["programme_version_id"], workout_exercise: ["workout_template_id"], set_prescription: ["workout_exercise_id"] };
  for (const t of ["programme", "programme_version", "workout_template", "workout_exercise", "set_prescription"]) {
    const fk = parent[t] ?? [];
    await db.query(`
      insert into ${t} select (jsonb_populate_record(null::${t}, to_jsonb(x) || jsonb_build_object(
        'id', md5(x.id::text || $2)::uuid, 'client_id', $2::uuid
        ${fk.map((f) => `, '${f}', md5(x.${f}::text || $2)::uuid`).join("")}
      ))).* from ${t} x where x.client_id = $1`, [sam.id, clientId]);
  }
  await db.query("commit");
  ash = { id: clientId, user_id: userId };
}

const tokens = {
  rhys: await session(rhys.id, "coach"),
  sam: await session(sam.user_id, "client"),
  bo: await session(bo.user_id, "client"),
  ash: await session(ash.user_id, "client"),
};

// the sweep isn't about the first-login walkthrough (the live e2e checks it): everyone's is done,
// so it doesn't open over the pages being swept
await db.query(`
  insert into walkthrough (user_id, shows, ended, ended_at) select u, 2, 'done', now() from unnest($1::uuid[]) u
  on conflict (user_id) do update set ended = 'done', ended_at = now()`, [[rhys.id, sam.user_id, bo.user_id, ash.user_id]]);

// a few finished sessions for Ash, through the real sync API
const secure = BASE.startsWith("https");
const cookieName = secure ? "__Host-rdh_s" : "rdh_s";
const have = await one("select count(*)::int n from workout_session where client_id = $1", [ash.id]);
if (have.n === 0) {
  const tpl = (await db.query(`
    select t.id from workout_template t join programme_version v on v.id = t.programme_version_id
     where t.client_id = $1 and v.status = 'published' order by t.position limit 1`, [ash.id])).rows[0];
  const exs = (await db.query("select exercise_id from workout_exercise where workout_template_id = $1 order by position", [tpl.id])).rows;
  for (const [n, daysAgo] of [[0, 15], [1, 8], [2, 2]].entries()) {
    const sid = randomUUID();
    const at = (h) => new Date(Date.now() - daysAgo[1] * 86_400_000 + h * 60_000).toISOString();
    const sets = [];
    for (let k = 0; k < 6; k++) {
      const ex = exs[k % exs.length].exercise_id;
      sets.push({ id: `${ex}#${k}`, exerciseId: ex, setIndex: Math.floor(k / exs.length), type: "straight", loadKg: 40 + n * 2.5, reps: 8, rir: 2, completedAt: at(5 + k * 3) });
    }
    let rev = 0;
    for (const [kind, status, upto] of [["session.start", "active", 0], ["set.upsert", "active", sets.length], ["session.finish", "finished", sets.length]]) {
      rev++;
      const snap = { id: sid, workoutId: tpl.id, prescriptionVersion: 1, title: "Session", status, startedAt: at(0), finishedAt: status === "finished" ? at(40) : null, sets: sets.slice(0, upto), notes: "", rev };
      const r = await fetch(`${BASE}/api/sync`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: BASE, cookie: `${cookieName}=${tokens.ash}` },
        body: JSON.stringify({ op: { opId: randomUUID(), kind, sessionId: sid, payload: {} }, session: snap }),
      });
      if (r.status !== 200) console.warn(`sync ${kind}: ${r.status} ${await r.text()}`);
    }
  }
}

// a food targets template, so /rhys/templates/food/[id] is linked from somewhere (synthetic)
if (!(await one("select id from target_template limit 1").catch(() => null))) {
  const tid = randomUUID();
  const body = { training: { proteinG: 160, carbsG: 250, fatG: 70, daysPerWeek: 4 }, rest: { proteinG: 160, carbsG: 180, fatG: 70, daysPerWeek: 3 } };
  await db.query("insert into target_template (id, coach_id, name, note) values ($1,$2,'Sweep targets','synthetic')", [tid, rhys.id]);
  await db.query("insert into target_template_version (id, template_id, coach_id, version, body) values ($1,$2,$3,1,$4)", [randomUUID(), tid, rhys.id, JSON.stringify(body)]);
}

// ids for the dynamic routes
const programmeTemplate = await one("select id from programme_template order by created_at limit 1").catch(() => null);
const out = { base: BASE, cookieName, tokens, ids: { sam: sam.id, bo: bo.id, ash: ash.id, programmeTemplate: programmeTemplate?.id ?? null } };
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(out, null, 2));
console.log(`seeded; sign-ins written to ${OUT}`);
await db.end();
