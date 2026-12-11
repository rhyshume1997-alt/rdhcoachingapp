#!/usr/bin/env node
/**
 * QA only: repeats the live e2e "Sam adds food twice" steps N times against a TEST server, to see
 * how often the second (calories-only) add fails to reach the bars, and why.
 *
 *   DATABASE_URL=postgresql://rdh_app:...@127.0.0.1:5434/rdh_e2e_s BASE=http://localhost:3209 \
 *     node scripts/qa/food-flake.mjs [runs=20] [cpuThrottle=1]
 *
 * Signs in as the first active client by writing an auth_session row (test DB only), clears today's
 * food entries before each run, and records the meter, the entries list and the action responses.
 */
import { createHash, randomBytes } from "node:crypto";
import pg from "pg";
import { chromium } from "@playwright/test";

const BASE = process.env.BASE ?? "http://localhost:3209";
const RUNS = Number(process.argv[2] ?? 20);
const THROTTLE = Number(process.argv[3] ?? 1);
const url = process.env.DATABASE_URL;
if (!url || !/test|e2e|dev/i.test(new URL(url).pathname)) { console.error("refusing: not a test database"); process.exit(2); }
const db = new pg.Pool({ connectionString: url, max: 2 });

const sam = (await db.query("select c.id, c.user_id from client c where c.status = 'active' and c.user_id is not null and c.preferred_name = 'Sam'")).rows[0];
const token = randomBytes(32).toString("base64url");
await db.query("insert into auth_session (token_hash, user_id, role, expires_at, user_agent) values ($1, $2, 'client', now() + interval '1 hour', 'qa-food')",
  [createHash("sha256").update(token).digest(), sam.user_id]);

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });
await ctx.addCookies([{ name: "rdh_s", value: token, url: BASE }]);
const page = await ctx.newPage();
if (THROTTLE > 1) { const cdp = await ctx.newCDPSession(page); await cdp.send("Emulation.setCPUThrottlingRate", { rate: THROTTLE }); }

const trace = [];
page.on("request", (r) => { if (r.method() === "POST" && r.headers()["next-action"]) trace.push(`${Date.now()} POST action`); });
page.on("response", (r) => { if (r.request().method() === "POST" && r.request().headers()["next-action"]) trace.push(`${Date.now()} action ${r.status()}`); });

const meter = (n) => page.locator(`.fb-row[data-nutrient=${n}] .fb-track`);
const left = async (n) => Number(await meter(n).getAttribute("aria-valuenow"));
let fails = 0;
const results = [];
for (let i = 0; i < RUNS; i++) {
  trace.length = 0;
  await db.query("delete from nutrition_entry where client_id = $1", [sam.id]);
  await db.query("delete from nutrition_log where client_id = $1", [sam.id]);
  await page.goto(`${BASE}/app/food`, { timeout: 90_000 });
  const kcal0 = await left("kcal");
  const sheet = page.getByRole("dialog", { name: "Add food" });
  await page.getByRole("button", { name: "Add food" }).click();
  await sheet.getByLabel("Protein (g)").fill("30");
  await sheet.getByLabel("Carbs (g)").fill("50");
  await sheet.getByLabel("Fat (g)").fill("10");
  await sheet.getByRole("button", { name: "Add it" }).click();
  let ok1 = true;
  try { await page.waitForFunction(([k]) => document.querySelector(".fb-row[data-nutrient=kcal] .fb-track")?.getAttribute("aria-valuenow") === String(k), [kcal0 - 410], { timeout: 8000 }); } catch { ok1 = false; }
  const t1 = Date.now();
  const lap = []; const mark = (k) => lap.push(`${k}+${Date.now() - t1}`);
  await page.getByRole("button", { name: "Add food" }).click();
  mark("openClicked");
  // what the sheet shows the moment it opens (stale macros from the first add?)
  const opened = await sheet.evaluate((el) => [...el.querySelectorAll("input")].map((x) => `${x.name}=${x.value}`).join(" ")).catch(() => "?");
  await sheet.getByRole("radio", { name: "Calories only" }).click();
  mark("radio");
  await sheet.getByLabel("Calories").fill("250");
  mark("filled");
  const beforeSubmit = await sheet.getByLabel("Calories").inputValue();
  await sheet.getByRole("button", { name: "Add it" }).click();
  mark("submitted");
  let ok2 = true;
  try { await page.waitForFunction(([k]) => document.querySelector(".fb-row[data-nutrient=kcal] .fb-track")?.getAttribute("aria-valuenow") === String(k), [kcal0 - 660], { timeout: 8000 }); } catch { ok2 = false; }
  const now = await left("kcal");
  const items = await page.getByRole("list", { name: "Logged today" }).getByRole("listitem").count().catch(() => 0);
  const sheetOpen = await sheet.isVisible().catch(() => false);
  const err = sheetOpen ? await sheet.locator(".lv-err").allTextContents().then((x) => x.join(" ")).catch(() => null) : null;
  const dbRows = (await db.query("select kind, kcal from nutrition_entry where client_id = $1 order by created_at", [sam.id])).rows.map((r) => `${r.kind}:${r.kcal}`).join(",");
  const r = { i, ok1, ok2, kcal0, now, expected: kcal0 - 660, items, sheetOpen, err, opened, beforeSubmit, dbRows, ms: Date.now() - t1, trace: trace.join(" | "), lap: lap.join(" ") };
  results.push(r);
  if (!ok1 || !ok2) { fails++; console.log("FAIL", JSON.stringify(r)); } else console.log(`ok ${i} (${r.ms}ms) opened[${opened}] before[${beforeSubmit}] lap[${r.lap}] db[${dbRows}]`);
}
console.log(`\n${fails}/${RUNS} runs failed (cpu throttle x${THROTTLE})`);
await db.query("delete from auth_session where user_agent = 'qa-food'");
await db.query("delete from nutrition_entry where client_id = $1", [sam.id]);
await db.query("delete from nutrition_log where client_id = $1", [sam.id]);
await browser.close();
await db.end();
