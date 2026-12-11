#!/usr/bin/env node
// QA only: Bo (a client) and nobody (no cookie) try Sam's rows and Rhys's actions. Test DB only.
import { createHash, randomBytes } from "node:crypto";
import pg from "pg";
import { callAction } from "./action.mjs";

const BASE = process.env.BASE ?? "http://localhost:3209";
const db = new pg.Client({ connectionString: process.env.QA_DB ?? "postgresql://rdh_app:local-only-app@127.0.0.1:5434/rdh_e2e_s" });
await db.connect();
const one = async (q, a = []) => (await db.query(q, a)).rows[0];
const sam = await one("select id, user_id, coach_id from client where preferred_name='Sam'");
const bo = await one("select id, user_id from client where preferred_name='Bo'");
const token = randomBytes(32).toString("base64url");
await db.query("insert into auth_session (token_hash, user_id, role, expires_at, user_agent) values ($1,$2,'client', now()+interval '1 hour','qa-probe')", [createHash("sha256").update(token).digest(), bo.user_id]);
const BO = `rdh_s=${token}`;

const ids = {
  entry: (await one("select id from nutrition_entry where client_id=$1 limit 1", [sam.id]))?.id,
  teamwin: (await one("select id from team_win where client_id=$1 limit 1", [sam.id]))?.id,
  ask: (await one("select id from proof_ask where client_id=$1 limit 1", [sam.id]))?.id,
  booking: (await one("select id from booking where client_id=$1 and status='booked' limit 1", [sam.id]))?.id,
  goal: (await one("select id from client_goal where client_id=$1 limit 1", [sam.id]))?.id,
  cardio: (await one("select id from cardio_entry where client_id=$1 limit 1", [sam.id]))?.id,
  media: (await one("select id from media where owner_client_id=$1 limit 1", [sam.id]))?.id,
  clip: (await one("select id from media where kind='exercise_demo' limit 1"))?.id,
  file: (await one("select id from coach_file limit 1"))?.id,
  meal: (await one("select id from meal where client_id=$1 limit 1", [sam.id]))?.id,
};
console.log("targets", ids);
const before = async () => ({
  entry: (await one("select count(*)::int n from nutrition_entry where client_id=$1", [sam.id])).n,
  teamwin: (await one("select withdrawn_at, show_numbers from team_win where id=$1", [ids.teamwin ?? null])) ?? null,
  ask: (await one("select use, answered_at from proof_ask where id=$1", [ids.ask ?? null])) ?? null,
  booking: (await one("select status, starts_at from booking where id=$1", [ids.booking ?? null])) ?? null,
  goal: (await one("select status, archived_at from client_goal where id=$1", [ids.goal ?? null])) ?? null,
  cardio: (await one("select count(*)::int n from cardio_entry where client_id=$1", [sam.id])).n,
  rev: (await one("select review_url from proof_setting where coach_id=$1", [sam.coach_id])) ?? null,
  targets: (await one("select count(*)::int n from nutrition_target where client_id=$1", [sam.id]).catch(() => ({ n: -1 })))?.n,
});
const b0 = await before();

const out = [];
const tryAct = async (who, cookie, page, name, args, file) => {
  const r = await callAction(BASE, page, name, args, cookie, file).catch((e) => ({ status: 0, value: String(e), raw: "" }));
  out.push(`${who.padEnd(6)} ${name.padEnd(26)} -> ${r.status} ${JSON.stringify(r.value)?.slice(0, 110)}`);
};
// Bo, a client, on Sam's rows
await tryAct("bo", BO, "/app/food", "removeFoodAction", [ids.entry]);
await tryAct("bo", BO, "/app/team", "changeTeamWinAction", [ids.teamwin, { on: false, numbers: true }]);
await tryAct("bo", BO, "/app/proof", "answerAskAction", [ids.ask, { use: "first_name", quote: "Bo wrote this" }]);
await tryAct("bo", BO, "/app/proof", "changeUseAction", [ids.ask, "no"]);
await tryAct("bo", BO, "/app/book", "cancelMyBookingAction", [ids.booking]);
await tryAct("bo", BO, "/app/book", "moveBookingAction", [ids.booking, "2027-01-20", "10:00"]);
await tryAct("bo", BO, "/app/goals", "withdrawGoalAction", [ids.goal]);
await tryAct("bo", BO, "/app/cardio", "removeCardioAction", [ids.cardio]);
await tryAct("bo", BO, "/app/team", "addTeamWinAction", [`pr:${sam.id}:x`, true]);
// Bo calling Rhys's actions
await tryAct("bo", BO, "/rhys/proof", "reviewLinkAction", ["https://g.page/evil"]);
await tryAct("bo", BO, "/rhys/proof", "hideTeamWinAction", [ids.teamwin, true]);
await tryAct("bo", BO, "/rhys/clients/x", "saveTargetsAction", [sam.id, {}]);
await tryAct("bo", BO, "/rhys/bookings", "coachMoveBookingAction", [ids.booking, "2027-01-21", "10:00"]);
await tryAct("bo", BO, "/rhys/bookings", "newCalendarFeedAction", []);
await tryAct("bo", BO, "/rhys", "snoozeRiskAction", [sam.id]);
await tryAct("bo", BO, "/rhys/clients/x", "saveHabitTweakAction", [sam.id, { hide: [], add: [] }]);
await tryAct("bo", BO, "/rhys/templates", "applyTemplateAction", ["programme", ids.goal, 1, [sam.id], "draft", {}]);
// nobody
await tryAct("anon", "", "/app/food", "addFoodAction", [{ kind: "kcal", kcal: 1 }]);
await tryAct("anon", "", "/rhys/proof", "reviewLinkAction", ["https://g.page/evil"]);
await tryAct("anon", "", "/rhys/bookings", "newCalendarFeedAction", []);
console.log(out.join("\n"));

// HTTP routes
const get = async (label, path, cookie) => { const r = await fetch(BASE + path, { headers: cookie ? { cookie } : {}, redirect: "manual" }); console.log(`${label.padEnd(40)} ${r.status} ${r.headers.get("content-type") ?? ""}`); };
await get("bo GET Sam's photo", `/api/media/${ids.media}`, BO);
await get("anon GET Sam's photo", `/api/media/${ids.media}`);
await get("bo GET clip", `/api/clips/${ids.clip}`, BO);
await get("anon GET clip", `/api/clips/${ids.clip}`);
await get("bo GET file", `/api/files/${ids.file}`, BO);
await get("anon GET file", `/api/files/${ids.file}`);
await get("anon calendar random token", `/api/calendar/${randomBytes(32).toString("base64url")}.ics`);
await get("anon calendar traversal", `/api/calendar/..%2f..%2fetc%2fpasswd`);
await get("anon cron tick GET", "/api/cron/tick");
const cron = await fetch(BASE + "/api/cron/tick", { method: "POST", headers: { authorization: "Bearer wrong" } }); console.log("cron wrong secret".padEnd(40), cron.status);
const cron2 = await fetch(BASE + "/api/cron/tick", { method: "POST" }); console.log("cron no secret".padEnd(40), cron2.status);
for (const [label, path] of [["bo POST /api/rhys/files", "/api/rhys/files"], ["bo POST /api/rhys/clips", "/api/rhys/clips?exercise=" + ids.goal]]) {
  const r = await fetch(BASE + path, { method: "POST", headers: { cookie: BO, origin: BASE }, body: "%PDF-1.7" }); console.log(label.padEnd(40), r.status, (await r.text()).slice(0, 80));
}
const anonFile = await fetch(BASE + "/api/rhys/files", { method: "POST", headers: { origin: BASE }, body: "x" }); console.log("anon POST /api/rhys/files".padEnd(40), anonFile.status);
for (const p of ["/rhys", "/rhys/check-ins", `/rhys/clients/${sam.id}`, "/rhys/proof", "/rhys/templates"]) await get(`bo GET ${p}`, p, BO);
for (const p of [`/app`, `/app/team`, `/app/proof`]) await get(`anon GET ${p}`, p);

const b1 = await before();
console.log("\nSam's rows changed by the probes?", JSON.stringify(b0) === JSON.stringify(b1) ? "no" : `YES\n before ${JSON.stringify(b0)}\n after  ${JSON.stringify(b1)}`);
await db.query("delete from auth_session where user_agent='qa-probe'");
await db.end();
