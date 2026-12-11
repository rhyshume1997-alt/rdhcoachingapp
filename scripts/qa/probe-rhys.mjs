#!/usr/bin/env node
// QA only: Rhys's URL validators and a few of his actions, through the real server actions. Test DB only.
import { createHash, randomBytes } from "node:crypto";
import pg from "pg";
import { callAction } from "./action.mjs";

const BASE = process.env.BASE ?? "http://localhost:3209";
const db = new pg.Client({ connectionString: process.env.QA_DB ?? "postgresql://rdh_app:local-only-app@127.0.0.1:5434/rdh_e2e_s" });
await db.connect();
const one = async (q, a = []) => (await db.query(q, a)).rows[0];
const coach = await one("select user_id from coach limit 1");
const token = randomBytes(32).toString("base64url");
await db.query("insert into auth_session (token_hash, user_id, role, expires_at, user_agent) values ($1,$2,'coach', now()+interval '1 hour','qa-rhys')", [createHash("sha256").update(token).digest(), coach.user_id]);
const R = `rdh_s=${token}`;
const act = async (page, name, args, file) => {
  const r = await callAction(BASE, page, name, args, R, file);
  const err = /"digest":"([^"]+)"/.exec(r.raw)?.[1];
  return `${r.status} ${JSON.stringify(r.value)?.slice(0, 120)}${err ? ` digest=${err}` : ""}`;
};
const saved = await one("select review_url, lifting_lab_url from proof_setting where coach_id = $1", [coach.user_id]);
for (const u of ["https://G.PAGE/r/abc", "https://g.page?x=1", "https://g.page:443/r/abc", "https://g.page#r", "https://www.google.com/url?q=https://evil.example", "https://sites.google.com/view/anything", "javascript:alert(1)", "http://g.page/r/abc", "https://g.page.evil.example/r", "https://evil.example@g.page/r", "https://xn--gpage-9ua.example/", "https://g.page/r/abc"]) {
  const r = await act("/rhys/proof", "reviewLinkAction", [u]);
  const now = await one("select review_url from proof_setting where coach_id = $1", [coach.user_id]);
  console.log(`review link ${u.padEnd(52)} -> ${r} stored=${now?.review_url}`);
}
for (const u of ["https://chat.whatsapp.com/AbCdEfGhIj12", "https://chat.whatsapp.com.evil.example/AbCdEfGhIj12", "https://CHAT.whatsapp.com/AbCdEfGhIj12"]) {
  console.log(`lifting lab ${u.padEnd(52)} -> ${await act("/rhys/proof", "liftingLabLinkAction", [u])}`);
}
await db.query("update proof_setting set review_url = $2, lifting_lab_url = $3 where coach_id = $1", [coach.user_id, saved?.review_url ?? null, saved?.lifting_lab_url ?? null]);
await db.query("delete from auth_session where user_agent='qa-rhys'");
await db.end();
