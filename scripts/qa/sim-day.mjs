#!/usr/bin/env node
/**
 * QA: a full simulated day of the live app, against a throwaway database. Synthetic data only.
 *
 *   node scripts/qa/sim-day.mjs [phase ...]      phases: setup seed backfill day checks (default: all)
 *
 * Needs a live build running with the fake clock preload (scripts/qa/fake-clock.cjs), e.g.
 *   FAKE_CLOCK_FILE=... RDH_MODE=live SETUP_TOKEN=... CRON_SECRET=... node -r ./scripts/qa/fake-clock.cjs .next-e2e/standalone/server.js
 *
 * Env: SIM_BASE (http://localhost:3210), SIM_ADMIN_DB (postgres superuser URL to rdh_sim, used only for
 * back-dating history and for the end-of-day checks), FAKE_CLOCK_FILE, SETUP_TOKEN, CRON_SECRET,
 * SIM_OUT (folder for state, screenshots and the findings log).
 * Refuses to run unless the database name ends in _sim.
 */
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, existsSync, appendFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { chromium } from "@playwright/test";

const BASE = process.env.SIM_BASE ?? "http://localhost:3210";
const ADMIN = process.env.SIM_ADMIN_DB ?? "postgresql://postgres:local-only-postgres@127.0.0.1:5434/rdh_sim";
const CLOCK = process.env.FAKE_CLOCK_FILE ?? "";
const SETUP_TOKEN = process.env.SETUP_TOKEN ?? "local-e2e-setup-token-0123456789";
const CRON = process.env.CRON_SECRET ?? "cron-secret-0123456789abcdef";
const OUT = process.env.SIM_OUT ?? path.resolve("test-results/sim-day");
const DAY = process.env.SIM_DAY ?? "2026-12-11"; // a Friday; must be the database's current_date (London)
mkdirSync(OUT, { recursive: true });
if (!/_sim$/.test(new URL(ADMIN).pathname)) throw new Error("refusing: SIM_ADMIN_DB must point at a *_sim database");

const STATE = path.join(OUT, "state.json");
const state = existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : {};
const save = () => writeFileSync(STATE, JSON.stringify(state, null, 2));
const db = new pg.Pool({ connectionString: ADMIN, max: 4 });
const q = async (sql, p = []) => (await db.query(sql, p)).rows;

/* ------------------------------ findings ------------------------------ */
const findings = [];
const passes = [];
function finding(sev, when, title, detail = "") {
  findings.push({ sev, when, title, detail });
  appendFileSync(path.join(OUT, "findings.log"), `[${sev}] ${when} :: ${title}\n    ${String(detail).replace(/\n/g, "\n    ")}\n`);
  console.log(`  ✗ [${sev}] ${when}: ${title}${detail ? `\n      ${String(detail).slice(0, 400)}` : ""}`);
}
function pass(when, what) { passes.push({ when, what }); appendFileSync(path.join(OUT, "passes.log"), `${when} :: ${what}\n`); console.log(`  ✓ ${when}: ${what}`); }
function check(cond, sev, when, title, detail) { if (cond) pass(when, title); else finding(sev, when, title, detail); return cond; }

/* ------------------------------ clock ------------------------------ */
const at = (hhmm) => `${DAY}T${hhmm}:00Z`; // December: London = UTC
function clock(hhmm) {
  if (!CLOCK) throw new Error("FAKE_CLOCK_FILE not set");
  writeFileSync(CLOCK, at(hhmm));
  return new Promise((r) => setTimeout(r, 300));
}
const addDays = (d, n) => { const t = new Date(`${d}T12:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const weekday = (d) => { const w = new Date(`${d}T12:00:00Z`).getUTCDay(); return w === 0 ? 7 : w; };
const mondayOf = (d) => addDays(d, 1 - weekday(d));

/* ------------------------------ auth helpers ------------------------------ */
function totp(base32, step = Math.floor(Date.now() / 30_000)) {
  const alpha = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const ch of base32.replace(/\s/g, "")) bits += alpha.indexOf(ch).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = createHmac("sha1", key).update(msg).digest();
  const o = h[19] & 15;
  return String(((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000)).padStart(6, "0");
}
const sha256 = (v) => createHash("sha256").update(v).digest();

/** A signed-in session for anyone, the way the app makes them: auth_session row, sha256(token), rdh_s cookie. */
async function sessionFor(userId, role) {
  const token = randomBytes(32).toString("base64url");
  await q("insert into auth_session (token_hash, user_id, role, expires_at, user_agent) values ($1,$2,$3, now() + interval '30 days', 'sim-day')", [sha256(Buffer.from(token, "utf8")), userId, role]);
  return token;
}

/* ------------------------------ browser ------------------------------ */
let browser;
const consoleErrors = [];
const serverErrors = [];
async function ctx(token, mobile = false, label = "") {
  if (!browser) browser = await chromium.launch();
  const c = await browser.newContext(mobile ? { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, baseURL: BASE } : { viewport: { width: 1360, height: 900 }, baseURL: BASE });
  if (token) await c.addCookies([{ name: "rdh_s", value: token, url: BASE }]);
  await c.route(/loom\.com|youtube|google|gstatic/, (r) => r.abort());
  const page = await c.newPage();
  page.on("console", (m) => { if (m.type() === "error" && !/status of 404/.test(m.text())) consoleErrors.push({ label, url: page.url(), text: m.text().slice(0, 300) }); });
  page.on("pageerror", (e) => consoleErrors.push({ label, url: page.url(), text: `pageerror: ${e.message.slice(0, 300)}` }));
  page.on("response", (r) => {
    if (r.status() >= 500) serverErrors.push({ label, url: r.url(), status: r.status() });
    else if (r.status() === 404 && !/\.(woff2?|otf|ttf)(\?|$)/.test(r.url())) consoleErrors.push({ label, url: r.url(), text: "404" });
  });
  page.setDefaultTimeout(30_000);
  page.setDefaultNavigationTimeout(60_000);
  return page;
}
async function shot(page, name) { try { await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: true }); } catch { /* ignore */ } }

/** fetch as a signed-in person, same origin (the app checks Origin on POSTs) */
async function api(token, method, url, body, headers = {}) {
  const r = await fetch(`${BASE}${url}`, {
    method, headers: { cookie: `rdh_s=${token}`, origin: BASE, ...(body && !(body instanceof Uint8Array) && !(body instanceof FormData) ? { "content-type": "application/json" } : {}), ...headers },
    body: body == null ? undefined : body instanceof Uint8Array || body instanceof FormData ? body : JSON.stringify(body), redirect: "manual",
  });
  if (r.status >= 500) serverErrors.push({ label: "api", url, status: r.status });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: r.status, json, text };
}
async function tick(label) {
  const r = await fetch(`${BASE}/api/cron/tick`, { method: "POST", headers: { authorization: `Bearer ${CRON}` } });
  const j = await r.json().catch(() => null);
  if (r.status >= 500) serverErrors.push({ label: `tick ${label}`, url: "/api/cron/tick", status: r.status });
  return { status: r.status, ...j };
}

/* ============================== roster (all made up) ============================== */
// group: joined | invited | paused | archived. weeks: how long ago they started. days: training days (1 Mon .. 7 Sun).
// tmpl: A = Upper/Lower 4 day, B = Full body 3 day. pattern: what their history shows.
const ROSTER = [
  ["Fiona", "Marsh", "Standard", "joined", 11, [1, 3, 5], "B", "missFridays"],
  ["Gareth", "Cole", "Performer", "joined", 12, [1, 2, 4, 5], "A", "energyDrop"],
  ["Hannah", "Price", "Standard", "joined", 10, [1, 3, 5], "B", "sleepBeforeMiss"],
  ["Ian", "Doyle", "Foundation", "joined", 12, [2, 4, 6], "B", "quiet"],
  ["Jade", "Okafor", "Standard", "joined", 9, [1, 3, 5], "B", "missCheckinsCancels"],
  ["Kai", "Brennan", "Foundation", "joined", 0.8, [1, 3, 5], "B", "new"],
  ["Leah", "Grant", "Standard", "joined", 8, [1, 3, 5], "B", "tweaked"],
  ["Mason", "Reid", "Performer", "joined", 12, [1, 2, 4, 5], "A", "steady"],
  ["Nadia", "Shah", "Performer", "joined", 10, [1, 2, 4, 5], "A", "steady"],
  ["Owen", "Hughes", "Standard", "joined", 9, [1, 3, 5], "B", "steady"],
  ["Priya", "Nair", "Foundation", "joined", 8, [2, 4, 6], "B", "steady"],
  ["Quinn", "Foster", "Standard", "joined", 12, [1, 3, 5], "B", "steady"],
  ["Rosa", "Diaz", "Performer", "joined", 11, [1, 2, 4, 5], "A", "steady"],
  ["Sami", "Haddad", "Foundation", "joined", 10, [1, 3, 5], "B", "steady"],
  ["Tara", "Byrne", "Standard", "joined", 12, [1, 3, 5], "B", "steady"],
  ["Umar", "Malik", "Performer", "joined", 9, [1, 2, 4, 5], "A", "steady"],
  ["Vicky", "Lowe", "Standard", "joined", 8, [1, 3, 5], "B", "steady"],
  ["Will", "Archer", "Foundation", "joined", 12, [2, 4, 6], "B", "steady"],
  ["Xena", "Pratt", "Performer", "joined", 10, [1, 2, 4, 5], "A", "steady"],
  ["Yusuf", "Kaya", "Standard", "joined", 11, [1, 3, 5], "B", "steady"],
  ["Zoe", "Hart", "Foundation", "joined", 12, [1, 3, 5], "B", "steady"],
  ["Abi", "Stone", "Standard", "joined", 9, [1, 3, 5], "B", "steady"],
  ["Ben", "Carter", "Standard", "paused", 10, [1, 3, 5], "B", "steady"],
  ["Cara", "Lynch", "Performer", "paused", 11, [1, 2, 4, 5], "A", "steady"],
  ["Dev", "Patel", "Standard", "archived", 12, [1, 3, 5], "B", "steady"],
  ["Ella", "Moss", "Foundation", "archived", 12, [2, 4, 6], "B", "steady"],
  ["Finn", "Walsh", "Standard", "invited", 0, [], "B", "none"],
  ["Gwen", "Ellis", "Foundation", "invited", 0, [], "B", "none"],
  ["Hugo", "Baines", "Performer", "invited", 0, [], "A", "none"],
  ["Isla", "Rowe", "Standard", "invited", 0, [], "B", "none"],
].map(([first, last, pkg, group, weeks, days, tmpl, pattern]) => ({ first, last, name: `${first} ${last}`, email: `${first.toLowerCase()}.${last.toLowerCase()}@example.test`, pkg, group, weeks, days, tmpl, pattern }));
const TIER_NAME = { Foundation: "The Foundation", Standard: "The Standard", Performer: "The Performer" };

/* ============================== phase: setup (Rhys, through the UI) ============================== */
async function phaseSetup() {
  console.log("\n== setup: Rhys through /setup ==");
  await clock("05:00");
  const p = await ctx(null, false, "rhys-setup");
  await p.goto("/signin");
  check(p.url().endsWith("/setup"), "high", "setup", "/signin sends a fresh install to /setup", p.url());
  await p.getByLabel("Setup token").fill(SETUP_TOKEN);
  await p.getByLabel("Email").fill("rhys@example.test");
  await p.getByLabel(/Password/).fill("sim-day correct horse battery");
  await p.getByRole("button", { name: "Next" }).click();
  await p.getByRole("img", { name: /QR code/ }).waitFor();
  const secret = (await p.locator("code").last().innerText()).trim();
  for (const [i, t] of ["05:01", "05:02", "05:03"].entries()) {
    await clock(t);
    await p.getByLabel("6-digit code").fill(totp(secret, Math.floor(Date.parse(at(t)) / 30_000)));
    await p.getByRole("button", { name: "Finish" }).click();
    if (await p.waitForURL(/\/rhys$/, { timeout: 8000 }).then(() => true, () => false)) break;
    console.log(`  setup code try ${i + 1} refused:`, await p.locator(".auth-err").allInnerTexts().catch(() => []));
  }
  await p.waitForURL(/\/rhys$/).catch(async (e) => {
    await shot(p, "fail-setup-finish");
    console.log("setup finish:", p.url(), await p.locator(".auth-err").allInnerTexts().catch(() => []));
    throw e;
  });
  pass("setup", "Rhys set up with password + authenticator through /setup");
  const rhysId = (await q("select user_id from coach"))[0].user_id;
  state.rhys = { id: rhysId, token: await sessionFor(rhysId, "coach") };
  save();
  await p.context().close();
}

async function rhysPage(label = "rhys") { return ctx(state.rhys.token, false, label); }

async function phaseTiers() {
  console.log("\n== setup: tiers (check-in scale questions, due days) ==");
  const p = await rhysPage("rhys-tiers");
  await p.goto("/rhys/setup");
  // The Foundation: add a Stress scale question and make it due on Saturday
  await p.getByRole("tab", { name: /The Foundation/ }).click();
  await p.getByLabel("Due every").selectOption({ label: "Saturday" });
  const week = p.locator(".cs-sec").filter({ hasText: "Energy" }).first();
  await week.getByRole("button", { name: "+ 1 to 10" }).click();
  await p.getByLabel("Question", { exact: true }).fill("Stress");
  await p.getByLabel("Word under 1", { exact: true }).fill("Chilled");
  await p.getByLabel("Word under 10").fill("Through the roof");
  await p.getByRole("button", { name: /^Publish to \d+ client/ }).click();
  await p.getByRole("dialog", { name: "Publish changes" }).getByRole("button", { name: "Publish" }).click();
  await p.getByRole("status").filter({ hasText: /published/ }).waitFor();
  // The Standard: due on Friday (today, in the sim)
  await p.getByRole("tab", { name: /The Standard/ }).click();
  await p.getByLabel("Due every").selectOption({ label: "Friday" });
  await p.getByRole("button", { name: /^Publish to \d+ client/ }).click();
  await p.getByRole("dialog", { name: "Publish changes" }).getByRole("button", { name: "Publish" }).click();
  await p.getByRole("status").filter({ hasText: /published/ }).waitFor();
  await p.waitForTimeout(2500); // the live store saves in the background
  const v = await q(`select t.name, (v.body->>'dueDay')::int due, v.version, v.body::text like '%"Stress"%' stress
                       from checkin_template_version v join coaching_tier t on t.id = v.tier_id where v.status = 'published' and t.name = any($1) order by t.sort`, [Object.values(TIER_NAME)]);
  check(v.length === 3 && v.find((x) => x.name === "The Foundation")?.due === 6 && v.find((x) => x.name === "The Foundation")?.stress && v.find((x) => x.name === "The Standard")?.due === 5,
    "high", "setup", "Tier check-ins published through /rhys/setup (Foundation +Stress due Sat, Standard due Fri)", JSON.stringify(v));
  await shot(p, "setup-tiers");
  await p.context().close();
}

/** one UI step; on failure: screenshot, note it, and carry on (or rethrow when `must`) */
async function step(page, when, name, fn, must = false) {
  try { return await fn(); } catch (e) {
    await shot(page, `fail-${when}-${name}`.replace(/[^\w-]+/g, "_"));
    finding("sim", when, `could not complete step: ${name}`, (e?.message ?? String(e)).split("\n").slice(0, 4).join(" | "));
    if (must) throw e;
    return null;
  }
}
const client = (first) => state.clients.find((c) => c.first === first);

/* ============================== phase: business (Rhys's UI) ============================== */
async function phaseBusiness() {
  console.log("\n== setup: exercises, Q&A, reminders, 30 clients, templates, booking ==");
  await clock("05:30");
  const p = await rhysPage("rhys-business");

  // a couple of exercises from a spreadsheet, on top of the starter library
  await step(p, "setup", "exercise csv", async () => {
    await p.goto("/rhys/exercises");
    const csv = "Name,Pattern,Weight counted as,Cues,Demo link\nSim cable fly,push,total,Squeeze | Slow back,\nSim hip thrust,legs,total,Chin down | Lock out,\n";
    await p.locator('input[type="file"][accept*="csv"]').setInputFiles({ name: "exercises.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
    await p.getByLabel("Spreadsheet preview").getByRole("button", { name: /^Save 2 exercises/ }).click();
    await p.getByText("Done. 2 added, 0 updated.").waitFor();
  }, true);

  // Initial Q&A
  await step(p, "setup", "initial Q&A", async () => {
    await p.goto("/rhys/setup");
    await p.getByRole("link", { name: "Initial Q&A" }).click();
    await p.waitForURL(/\/rhys\/setup\/intake/);
    await p.getByRole("heading", { name: "Initial Q&A" }).waitFor();
    await p.getByRole("button", { name: "+ Add a section" }).click();
    await p.getByLabel("Section title").fill("About you");
    await p.getByRole("button", { name: "+ Written" }).click();
    await p.getByLabel("Question", { exact: true }).fill("What do you want from coaching?");
    await p.getByLabel("They have to answer this").check();
    await p.getByRole("button", { name: "Publish" }).click();
    await p.getByText(/Live · v\d+/).waitFor();
  }, true);

  // reminders: Rhys switches the evening habits nudge on
  await step(p, "setup", "habits reminder on", async () => {
    await p.goto("/rhys/automations");
    await p.getByRole("status").filter({ hasText: /^Saved$/ }).waitFor();
    await p.getByLabel('Send "Habits"').check();
    await p.getByRole("button", { name: "Save", exact: true }).click();
    await p.getByRole("status").filter({ hasText: /^Saved\. / }).waitFor();
  }, true);
  const autos = await q("select kind, enabled, to_char(send_at,'HH24:MI') t from automation where kind = 'habits_evening'");
  check(autos[0]?.enabled === true, "medium", "setup", "Rhys's habits reminder saved as on", JSON.stringify(autos));

  // 30 clients from a spreadsheet
  await step(p, "setup", "client csv import", async () => {
    await p.goto("/rhys/clients");
    await p.getByRole("link", { name: "Bring clients across" }).click();
    const csv = ["First name,Last name,Email,Package,Client since,Start kg,Current kg",
      ...ROSTER.map((c, i) => `${c.first},${c.last},${c.email},${c.pkg},${addDays(DAY, -Math.round(c.weeks * 7))},${70 + (i % 9) * 3},${69 + (i % 9) * 3}`)].join("\n");
    await p.locator('input[type="file"][accept*="csv"]').setInputFiles({ name: "clients.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
    const panel = p.getByLabel("Clients to bring across");
    await panel.getByText("30 to add").waitFor();
    for (const k of Object.keys(TIER_NAME)) await panel.getByLabel(`Tier for ${k}`).selectOption({ label: TIER_NAME[k] });
    await panel.getByRole("button", { name: "Add 30 clients" }).click();
    await p.getByText(/Done\. 30 clients added/).waitFor({ timeout: 30_000 });
  }, true);
  const cls = await q("select c.id, c.preferred_name, c.email, c.status::text, t.name tier from client c left join coaching_tier t on t.id = c.tier_id");
  check(cls.length === 30 && cls.every((c) => c.status === "invited" && c.tier), "high", "setup", "30 clients imported, invited, each on a tier", JSON.stringify(cls.slice(0, 3)));
  state.clients = ROSTER.map((r) => { const row = cls.find((c) => c.email === r.email); return { ...r, id: row?.id, name: row?.preferred_name }; });
  save();

  // two programme templates and two food-target templates, applied by tier
  const mkProgramme = async (name, workouts) => {
    await p.goto("/rhys/templates?new");
    await p.getByLabel("Name").fill(name);
    await p.getByRole("button", { name: "Make template" }).click();
    await p.waitForURL(/\/rhys\/templates\/programme\//);
    for (const [wi, w] of workouts.entries()) {
      await p.getByRole("button", { name: "+ Add workout" }).click();
      await p.getByLabel("Workout name").nth(wi).fill(w.title);
      const card = p.locator(".pe-w, .lv-card").filter({ has: p.getByLabel("Workout name").nth(wi) }).last();
      for (const ex of w.ex) {
        await p.getByRole("button", { name: "+ Add exercise" }).nth(wi).click();
        const sel = p.getByLabel("Exercise", { exact: true }).last();
        const opts = await sel.locator("option").allInnerTexts();
        const pick = opts.find((o) => o.toLowerCase().startsWith(ex.toLowerCase()));
        if (!pick) throw new Error(`no exercise ${ex}`);
        await sel.selectOption({ label: pick });
      }
      void card;
    }
    await p.getByRole("button", { name: "Save as v1" }).click();
    await p.getByRole("status").filter({ hasText: "Saved as v1" }).waitFor();
    return p.url();
  };
  const applyTo = async (url, tierNames) => {
    for (const tn of tierNames) {
      await p.goto(`${url.split("?")[0]}?apply`);
      const apply = p.getByRole("region", { name: "Apply to clients" });
      await apply.getByLabel("Tier").selectOption({ label: tn });
      await apply.locator(".ap-all input").check();
      await apply.getByRole("radio", { name: /Publish to each now/ }).check();
      await apply.getByRole("button", { name: /^Publish to \d+ client/ }).click();
      // publishing to several clients asks first (qa/buttons)
      await p.getByRole("alertdialog").getByRole("button", { name: /^Publish to \d+ client/ }).click();
      await p.getByRole("status").filter({ hasText: /Published to \d+ client/ }).waitFor({ timeout: 30_000 });
    }
  };
  await step(p, "setup", "programme template A", async () => {
    state.tmplA = await mkProgramme("Upper Lower – 4 day", [
      { title: "Upper A", ex: ["Incline Barbell Press", "Seated Cable Row", "Cable Lateral Raise"] },
      { title: "Lower A", ex: ["Barbell Back Squat", "Leg Extension"] },
      { title: "Upper B", ex: ["Incline DB Press", "Lat Pulldown", "Rope Pushdown"] },
      { title: "Lower B", ex: ["Hack Squat", "Bulgarian Split Squat"] },
    ]);
    await applyTo(state.tmplA, ["The Performer"]);
  }, true);
  await step(p, "setup", "programme template B", async () => {
    state.tmplB = await mkProgramme("Full body – 3 day", [
      { title: "Full Body 1", ex: ["Barbell Back Squat", "Incline Smith Press", "Seated Cable Row"] },
      { title: "Full Body 2", ex: ["45° Leg Press", "Seated DB Shoulder Press", "Lat Pulldown"] },
      { title: "Full Body 3", ex: ["Hack Squat", "Incline DB Press", "Chest Supported T-Bar Row"] },
    ]);
    await applyTo(state.tmplB, ["The Foundation", "The Standard"]);
  }, true);
  const mkTargets = async (name, trainingDays) => {
    await p.goto("/rhys/templates?new");
    await p.getByLabel("Name").fill(name);
    await p.getByLabel("What it is").selectOption("targets");
    await p.getByRole("button", { name: "Make template" }).click();
    await p.waitForURL(/\/rhys\/templates\/food\//);
    await p.getByLabel("Training day: days a week").fill(String(trainingDays));
    await p.getByLabel("Rest day: days a week").fill(String(7 - trainingDays));
    // a new food template starts as v1 with the starter numbers
    await p.getByRole("button", { name: /^Save as v\d+/ }).click();
    await p.getByRole("status").filter({ hasText: /Saved as v|Still v/ }).waitFor();
    await p.reload();
    return p.url();
  };
  await step(p, "setup", "food target templates", async () => {
    await applyTo(await mkTargets("4 days a week", 4), ["The Performer"]);
    await applyTo(await mkTargets("3 days a week", 3), ["The Foundation", "The Standard"]);
  }, true);
  const prog = await q(`select count(distinct p.client_id)::int n from programme p join programme_version v on v.programme_id = p.id and v.status = 'published' where p.active`);
  const tg = await q(`select count(distinct client_id)::int n from nutrition_target_version where status = 'published'`);
  check(prog[0].n === 30 && tg[0].n === 30, "high", "setup", "Both templates applied: 30 programmes and 30 target sets published", `programmes ${prog[0].n}, targets ${tg[0].n}`);
  save();

  // bookings: a session type and Rhys's hours
  await step(p, "setup", "booking hours", async () => {
    await p.goto("/rhys/bookings");
    await p.getByRole("button", { name: "+ Add a session type" }).click();
    await p.getByLabel("PT session: where").fill("The gym");
    await p.getByRole("button", { name: "Save session types" }).click();
    await p.getByText("Saved. Clients see the change now.").waitFor();
    // Rhys tabs through the days at typing speed, the way anyone fills a form
    for (const d of ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]) {
      await p.getByLabel(`${d} hours`).fill("07:00-20:00");
      await p.getByLabel(`${d} hours`).press("Tab");
      await p.waitForTimeout(300);
    }
    const t0 = Date.now();
    await p.waitForTimeout(3000);
    const fast = (await q("select weekday from coach_hours order by 1")).map((r) => r.weekday);
    let all6 = fast.length;
    while (all6 < 6 && Date.now() - t0 < 30_000) { await p.waitForTimeout(500); all6 = (await q("select count(*)::int n from coach_hours"))[0].n; }
    const took = ((Date.now() - t0) / 1000).toFixed(1);
    check(fast.length === 6, all6 === 6 ? "low" : "medium", "setup", "Hours typed across Mon-Sat with Tab are all saved within 3s",
      `Only weekdays [${fast}] were saved 3s after tabbing through 6 days ~300ms apart; ${all6 === 6 ? `all 6 landed after ${took}s` : `only ${all6} after 30s`}`);
    await p.reload();
    const settings = p.locator("details.bkc-settings");
    if (!(await settings.getAttribute("open").catch(() => null))) await settings.locator("summary").click();
    for (const [i, d] of ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].entries()) {
      if ((await q("select 1 from coach_hours where weekday = $1", [i + 1])).length) continue;
      await p.getByLabel(`${d} hours`).fill("07:00-20:00");
      await p.getByLabel(`${d} hours`).press("Tab");
      for (let k = 0; k < 40 && !(await q("select 1 from coach_hours where weekday = $1", [i + 1])).length; k++) await p.waitForTimeout(250);
    }
  }, true);
  const hrs = await q("select count(*)::int n from coach_hours");
  check(hrs[0].n >= 6, "high", "setup", "Rhys's hours saved for Mon-Sat (one at a time)", `coach_hours rows ${hrs[0].n}`);
  await shot(p, "setup-bookings");
  await p.context().close();
}

/* ============================== phase: join (invites through Rhys's UI, joins through /invite) ============================== */
async function phaseJoin() {
  console.log("\n== setup: invites, joins, training days, paused, per-client tweaks ==");
  await clock("05:45");
  const rp = await rhysPage("rhys-join");
  const greetings = [];
  for (const c of state.clients.filter((x) => x.group !== "invited" && !x.token)) {
    // a run that stopped part-way: they've joined already, so just sign them in again
    const had = (await q("select user_id from client where id = $1", [c.id]))[0]?.user_id;
    if (had) { c.userId = had; c.token = await sessionFor(had, "client"); continue; }
    await step(rp, "setup", `invite+join ${c.first}`, async () => {
      await rp.goto(`/rhys/clients/${c.id}`);
      await rp.getByRole("button", { name: /Make (a new )?invite link/ }).click();
      const link = (await rp.locator(".lv-copy").innerText()).trim();
      const phone = await ctx(null, true, `join-${c.first}`);
      await phone.goto(new URL(link).pathname);
      await phone.getByRole("heading", { name: new RegExp(`^Hi ${c.first}\\b`) }).waitFor();
      greetings.push((await phone.getByRole("heading", { level: 1 }).innerText()).trim());
      await phone.getByRole("button", { name: "Join" }).click();
      await phone.waitForURL(/\/app\/welcome$/);
      const ck = (await phone.context().cookies()).find((k) => k.name === "rdh_s");
      c.token = ck?.value;
      c.userId = (await q("select user_id from client where id = $1", [c.id]))[0].user_id;
      // the days they train, on their own Reminders page
      await phone.goto("/app/reminders");
      const group = phone.getByRole("group", { name: "Training days" });
      for (const d of c.days) await group.getByRole("button", { name: DAYS[d - 1], exact: true }).click();
      for (let k = 0; k < 40; k++) {
        const r = await q("select training_days from notification_pref where client_id = $1", [c.id]);
        if (r[0] && JSON.stringify([...r[0].training_days].sort()) === JSON.stringify([...c.days].sort())) break;
        await phone.waitForTimeout(250);
      }
      await phone.context().close();
    }, true);
  }
  save();
  const full = greetings.filter((g) => / \S+\.$/.test(g.replace(/^Hi /i, "")));
  check(!full.length, "low", "setup", "Imported clients are greeted by first name",
    `Clients brought across by CSV (First name + Last name columns) get preferred_name = "First Last", so the invite says e.g. "${full[0]}" and Rhys's default win text says "Proper work Fiona Marsh. That's a PR." (${full.length} of ${greetings.length})`);
  const joined = await q("select count(*)::int n from client where user_id is not null and status in ('active', 'paused')");
  check(joined[0].n === 26, "high", "setup", "26 clients joined through their own invite links", `active+joined ${joined[0].n}`);
  const prefs = await q("select c.preferred_name, n.training_days from notification_pref n join client c on c.id = n.client_id");
  const wrongDays = state.clients.filter((c) => c.token && JSON.stringify(prefs.find((p) => p.preferred_name === c.name)?.training_days) !== JSON.stringify(c.days));
  check(!wrongDays.length, "medium", "setup", "Training days picked on the phone are saved as picked", wrongDays.map((c) => `${c.first}: ${JSON.stringify(prefs.find((p) => p.preferred_name === c.name)?.training_days)} vs ${JSON.stringify(c.days)}`).join("; "));

  // two clients paused by Rhys
  for (const c of state.clients.filter((x) => x.group === "paused")) {
    await step(rp, "setup", `pause ${c.first}`, async () => {
      await rp.goto(`/rhys/clients/${c.id}`);
      await rp.getByLabel("Status").selectOption("paused");
      await rp.getByText("Saved.").first().waitFor();
    }, true);
  }

  // Leah: her check-in and habits tweaked just for her
  const leah = client("Leah");
  await step(rp, "setup", "Leah's check-in tweak", async () => {
    await rp.goto(`/rhys/clients/${leah.id}`);
    const sec = rp.getByRole("region", { name: "Their check-in" });
    await sec.getByRole("button", { name: 'Hide "Hunger"' }).click();
    await sec.getByRole("button", { name: 'Edit wording of "Energy"' }).click();
    await sec.getByLabel("Question", { exact: true }).fill("Energy at work");
    await sec.getByRole("button", { name: "+ Written" }).click();
    await sec.getByPlaceholder("What do you want to ask?").last().fill("How's the new job going?");
    await sec.getByRole("button", { name: "Save Leah's check-in" }).click();
    await rp.getByText("Leah's check-in saved").waitFor();
  }, true);
  await step(rp, "setup", "Leah's habit tweak", async () => {
    const sec = rp.getByRole("region", { name: "Their habits" });
    await sec.getByRole("button", { name: 'Hide "Creatine"' }).click();
    await sec.getByRole("button", { name: "+ Add a habit" }).click();
    await sec.getByLabel(/^Habit \d+$/).last().fill("Knee rehab");
    await sec.getByRole("button", { name: "Save Leah's habits" }).click();
    await rp.getByText("Leah's habits saved").waitFor();
  }, true);
  await rp.context().close();
  save();
}
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/* ============================== phase: backfill (8-12 weeks of history) ============================== */
// Sessions go through the app's own sync endpoint (back-dated timestamps, as a phone that was offline
// would send them). Food, habits, check-ins, body numbers and past bookings have no back-dating path
// in the app, so they're written with SQL as the superuser.
let seedN = 7;
const rand = () => { seedN = (seedN * 1103515245 + 12345) % 2147483648; return seedN / 2147483648; };
const r5 = (n) => Math.round(n / 5) * 5;
const r25 = (n) => Math.round(n / 2.5) * 2.5;

async function programmeOf(clientId) {
  const ws = await q(`select t.id, t.title, t.position from workout_template t join programme_version v on v.id = t.programme_version_id and v.status = 'published'
                        join programme p on p.id = v.programme_id and p.active where p.client_id = $1 order by t.position`, [clientId]);
  for (const w of ws) {
    w.exercises = await q(`select e.exercise_id, x.name, (select count(*)::int from set_prescription s where s.workout_exercise_id = e.id) sets
                             from workout_exercise e join exercise x on x.id = e.exercise_id where e.workout_template_id = $1 order by e.position`, [w.id]);
  }
  return ws;
}

/** a finished session as the phone would sync it */
function sessionSnapshot(w, startedAt, minutes, loadFor, extra = {}) {
  const sets = [];
  let t = Date.parse(startedAt);
  for (const e of w.exercises) {
    const n = Math.max(2, e.sets || 3);
    for (let i = 0; i < n; i++) {
      t += 150_000;
      sets.push({ id: randomUUID(), exerciseId: e.exercise_id, setIndex: i, type: "straight", loadKg: loadFor(e), reps: 8, rir: 2, completedAt: new Date(t).toISOString() });
    }
  }
  return { id: randomUUID(), workoutId: w.id, prescriptionVersion: 1, title: w.title, status: "finished", startedAt, finishedAt: new Date(Date.parse(startedAt) + minutes * 60_000).toISOString(), sets, notes: "", rev: 2, ...extra };
}
async function syncSession(c, snap) {
  const r = await api(c.token, "POST", "/api/sync", { op: { opId: randomUUID(), kind: "session.finish", sessionId: snap.id, payload: {} }, session: snap });
  if (r.status !== 200) throw new Error(`sync ${r.status} ${r.text.slice(0, 200)}`);
  return r;
}
const BASE_LOAD = { "Barbell Back Squat": 80, "Hack Squat": 90, "45° Leg Press": 140, "Incline Barbell Press": 60, "Incline DB Press": 24, "Incline Smith Press": 60,
  "Seated Cable Row": 55, "Lat Pulldown": 55, "Chest Supported T-Bar Row": 50, "Seated DB Shoulder Press": 20, "Cable Lateral Raise": 7.5, "Leg Extension": 50,
  "Bulgarian Split Squat": 16, "Rope Pushdown": 25 };

async function phaseBackfill() {
  console.log("\n== backfill: 8-12 weeks of sessions, food, habits, check-ins, sleep, steps, bookings ==");
  await clock("05:50");
  const today = DAY;
  const tiers = await q(`select t.id, t.name, c.id cv, (c.body->>'dueDay')::int due, c.body ck, h.id hv, h.body hb
                           from coaching_tier t join checkin_template_version c on c.tier_id = t.id and c.status = 'published'
                           join habit_plan_version h on h.tier_id = t.id and h.status = 'published' where t.name = any($1)`, [Object.values(TIER_NAME)]);
  const stype = (await q("select id, minutes from session_type limit 1"))[0];
  let sessions = 0, refused = 0;
  const bookedSlots = new Set();
  for (const c of state.clients.filter((x) => x.token)) {
    const tier = tiers.find((t) => t.name === TIER_NAME[c.pkg]);
    const start = addDays(today, -Math.round(c.weeks * 7));
    const ws = await programmeOf(c.id);
    c.workouts = ws.map((w) => ({ id: w.id, title: w.title }));
    const lastActive = c.group === "paused" ? addDays(today, -20) : c.group === "archived" ? addDays(today, -30) : addDays(today, -1);
    const missed = new Set();
    let wi = 0, idx = 0;
    // sessions
    for (let d = start; d <= lastActive; d = addDays(d, 1)) {
      const wd = weekday(d);
      if (!c.days.includes(wd)) continue;
      const weeksIn = Math.floor((Date.parse(d) - Date.parse(start)) / (7 * 86_400_000));
      const daysAgo = Math.round((Date.parse(today) - Date.parse(d)) / 86_400_000);
      let skip = rand() < 0.08;
      if (c.pattern === "missFridays" && wd === 5 && weeksIn >= 2) skip = true;
      if (c.pattern === "sleepBeforeMiss" && idx % 4 === 2) skip = true;
      if (c.pattern === "quiet" && daysAgo <= 14) skip = true;
      if (c.pattern === "quiet" && daysAgo > 14 && daysAgo <= 28 && idx % 2 === 0) skip = true;
      idx++;
      if (skip) { missed.add(d); continue; }
      const w = ws[wi++ % ws.length];
      const startedAt = `${d}T${String(7 + Math.floor(rand() * 10)).padStart(2, "0")}:${rand() < 0.5 ? "00" : "30"}:00Z`;
      const snap = sessionSnapshot(w, startedAt, 55, (e) => r25((BASE_LOAD[e.name] ?? 30) * (1 + 0.007 * weeksIn) * (0.9 + (c.first.charCodeAt(0) % 5) * 0.05)));
      try { await syncSession(c, snap); sessions++; } catch (e) { refused++; if (refused < 4) finding("high", "backfill", `sync refused a back-dated session for ${c.first}`, e.message); }
    }
    c.missed = [...missed];
    // body: weight, steps, sleep (sleep under 6h the night before Hannah's misses)
    const body = [];
    for (let d = start; d <= lastActive; d = addDays(d, 1)) {
      const before = missed.has(d); // sleep logged on a day is the night before it
      const sleep = c.pattern === "sleepBeforeMiss" ? (before ? 5.2 + rand() * 0.5 : 7 + rand()) : 6.5 + rand() * 1.5;
      const steps = c.pattern === "quiet" && d > addDays(today, -28) ? 3000 + Math.floor(rand() * 1500) : 7000 + Math.floor(rand() * 4000);
      body.push([d, (80 - Date.parse(d) / 1e12 + rand()).toFixed(1), steps, sleep.toFixed(1)]);
    }
    await q(`insert into body_metric (client_id, day, weight_kg, steps, sleep_hours) select $1, x.d::date, x.w::numeric, x.s::int, x.h::numeric
               from jsonb_to_recordset($2::jsonb) as x(d text, w text, s int, h text) on conflict do nothing`,
      [c.id, JSON.stringify(body.map(([d, w, s, h]) => ({ d, w: String(70 + (c.first.charCodeAt(0) % 20) + Number(w) % 1), s, h })))]);
    // habits
    const hrows = [];
    for (let d = start; d <= lastActive; d = addDays(d, 1)) {
      if (c.pattern === "quiet" && d > addDays(today, -14)) continue;
      for (const h of tier.hb) {
        if (h.days?.length && !h.days.includes(weekday(d))) continue;
        const p = c.pattern === "quiet" && d > addDays(today, -28) ? 0.35 : 0.8;
        if (rand() < p) hrows.push({ d, k: h.id, v: h.kind === "target" ? h.target ?? null : null });
      }
    }
    await q(`insert into habit_log (client_id, day, habit_key, plan_version_id, done, value) select $1, x.d::date, x.k, $2, true, x.v from jsonb_to_recordset($3::jsonb) as x(d text, k text, v numeric) on conflict do nothing`, [c.id, tier.hv, JSON.stringify(hrows)]);
    // food: 2-4 entries a day on most days; the trigger keeps nutrition_log as their sum
    const frows = [];
    for (let d = start; d <= lastActive; d = addDays(d, 1)) {
      if (rand() < 0.2) continue;
      const n = 2 + Math.floor(rand() * 3);
      for (let i = 0; i < n; i++) {
        const pr = r5(30 + rand() * 25), cb = r5(40 + rand() * 50), ft = r5(10 + rand() * 15);
        frows.push({ d, p: pr, c: cb, f: ft, k: pr * 4 + cb * 4 + ft * 9, at: `${d}T${String(8 + i * 4).padStart(2, "0")}:15:00Z` });
      }
    }
    await q(`insert into nutrition_entry (id, client_id, day, kind, protein_g, carbs_g, fat_g, kcal, created_at)
               select gen_random_uuid(), $1, x.d::date, 'macros', x.p, x.c, x.f, x.k, x.at::timestamptz from jsonb_to_recordset($2::jsonb) as x(d text, p int, c int, f int, k int, at text)`, [c.id, JSON.stringify(frows)]);
    // check-ins on the tier's due day, all replied to
    const qs = tier.ck.sections.flatMap((s) => s.questions);
    let k = 0;
    const dues = [];
    for (let d = addDays(mondayOf(start), tier.due - 1 + 7); d < today && d <= lastActive; d = addDays(d, 7)) dues.push(d);
    for (const [i, due] of dues.entries()) {
      const fromEnd = dues.length - 1 - i; // 0 = the latest
      if (c.pattern === "missCheckinsCancels" && fromEnd <= 1) continue;
      if (c.pattern === "quiet" && fromEnd <= 1) continue;
      if (rand() < 0.07 && fromEnd > 3) continue;
      const answers = {};
      for (const qn of qs) {
        if (qn.kind === "scale") {
          let v = 6 + Math.floor(rand() * 3);
          if (c.pattern === "energyDrop" && /energy|motivation/.test(qn.id)) v = fromEnd === 0 ? 3 : fromEnd === 1 ? 5 : fromEnd === 2 ? 7 : 8;
          if (c.pattern === "sleepBeforeMiss" && qn.id === "sleep") v = 4 + Math.floor(rand() * 2);
          answers[qn.id] = v;
        } else if (qn.kind === "number") answers[qn.id] = qn.id === "avg_weight" ? 75 + (c.first.charCodeAt(0) % 10) : qn.id === "steps" ? 8000 : qn.id === "sleep_hours" ? 7 : 80;
        else if (qn.kind === "choice") answers[qn.id] = qn.options[1];
        else if (qn.required) answers[qn.id] = "Good week, kept at it.";
      }
      const sent = `${due}T19:${String(10 + (k++ % 40)).padStart(2, "0")}:00Z`;
      await q(`insert into checkin (id, client_id, template_version_id, due_on, submitted_at, answers, status, reviewed_at, coach_reply)
                 values (gen_random_uuid(), $1, $2, $3, $4, $5, 'submitted', $4::timestamptz + interval '1 day', 'Good week. Same again.')`,
        [c.id, tier.cv, due, sent, JSON.stringify(answers)]);
    }
    // past PT sessions with Rhys (no overlaps: one slot per client per fortnight)
    if (stype && rand() < 0.5 && c.group === "joined" && c.pattern !== "new") {
      for (let wk = 2; wk <= 6; wk += 2) {
        const d = addDays(mondayOf(today), -7 * wk + (c.first.charCodeAt(0) % 5));
        const h = 8 + (c.first.charCodeAt(0) % 9);
        const key = `${d}T${h}`;
        if (bookedSlots.has(key)) continue;
        bookedSlots.add(key);
        await q(`insert into booking (id, coach_id, client_id, session_type_id, starts_at, ends_at, created_at) values (gen_random_uuid(), $1, $2, $3, $4, $4::timestamptz + make_interval(mins => $5), $4::timestamptz - interval '5 days')`,
          [state.rhys.id, c.id, stype.id, `${d}T${String(h).padStart(2, "0")}:00:00Z`, stype.minutes ?? 60]);
      }
    }
    // when they started, joined and were last seen
    const seen = c.pattern === "quiet" ? addDays(today, -12) : c.group === "joined" ? addDays(today, -1) : lastActive;
    await q("update client set started_on = $2, created_at = $2::date - 3, last_seen_at = ($3::date + time '20:00') at time zone 'Europe/London' where id = $1", [c.id, start, seen]);
    await q("update client_invite set created_at = $2::date - 2, expires_at = $2::date + 3, used_at = $2::date - 1 where client_id = $1 and used_at is not null", [c.id, start]);
    await q("update app_user set created_at = $2::date - 1 where id = $1", [c.userId, start]);
  }
  // Jade cancelled two PT sessions herself in the last month
  const jade = client("Jade");
  if (stype) for (const [i, ago] of [[0, 9], [1, 23]]) {
    void i;
    const s = `${addDays(today, -ago)}T18:00:00Z`;
    await q(`insert into booking (id, coach_id, client_id, session_type_id, starts_at, ends_at, status, cancelled_by, cancelled_at, created_at)
               values (gen_random_uuid(), $1, $2, $3, $4, $4::timestamptz + interval '1 hour', 'cancelled', 'client', $4::timestamptz - interval '1 day', $4::timestamptz - interval '6 days')`, [state.rhys.id, jade.id, stype.id, s]);
  }
  await q("update client set paused_at = now() - interval '18 days' where status = 'paused'");
  save();
  check(refused === 0, "high", "backfill", `${sessions} back-dated sessions accepted by /api/sync`, `${refused} refused`);
  const counts = await q(`select (select count(*)::int from workout_session) s, (select count(*)::int from logged_set) sets, (select count(*)::int from nutrition_entry) fe,
                                 (select count(*)::int from habit_log) h, (select count(*)::int from checkin) ck, (select count(*)::int from body_metric) b, (select count(*)::int from booking) bk`);
  console.log("  history:", JSON.stringify(counts[0]));
  state.history = counts[0];
  save();

  // archive two clients now they have history (through Rhys's UI)
  const rp = await rhysPage("rhys-archive");
  for (const c of state.clients.filter((x) => x.group === "archived")) {
    await step(rp, "setup", `archive ${c.first}`, async () => {
      await rp.goto(`/rhys/clients/${c.id}`);
      await rp.getByLabel("Status").selectOption("archived");
      // archiving asks first, in the app (qa/buttons)
      await rp.getByRole("alertdialog").getByRole("button", { name: /^Archive / }).click();
      await rp.getByText("Saved.").first().waitFor();
    }, true);
  }
  await rp.context().close();
}

/* ============================== phase: the day, hour by hour ============================== */
const ticks = [];
async function T(hhmm) {
  await clock(hhmm);
  const r = await tick(hhmm);
  const rows = await q("select c.preferred_name n, x.kind, x.channel from notification x join client c on c.id = x.client_id where x.dedupe_key like '%' || $1", [DAY]);
  ticks.push({ hhmm, ...r, total: rows.length });
  console.log(`  tick ${hhmm}: ${JSON.stringify(r)} (client reminders today so far: ${rows.length})`);
  return r;
}
async function phone(c, label) { return ctx(c.token, true, label ?? c.first); }
let PNG = null;
async function png(page, a = "#d9cfc0", b = "#8d7b67") {
  const data = await page.evaluate(([c1, c2]) => {
    const c = document.createElement("canvas"); c.width = 900; c.height = 1200;
    const x = c.getContext("2d"); x.fillStyle = c1; x.fillRect(0, 0, 900, 1200); x.fillStyle = c2; x.beginPath(); x.ellipse(450, 520, 190, 420, 0, 0, 7); x.fill();
    return c.toDataURL("image/png").split(",")[1];
  }, [a, b]);
  return Buffer.from(data, "base64");
}
const textOf = async (loc) => ((await loc.count()) ? (await loc.first().innerText()).replace(/\s+/g, " ") : "");

async function phaseDay() {
  const rp = await rhysPage("rhys-day");
  const nameAll = state.clients.map((c) => c.first);

  /* ---------- 06:30 / 07:00: quiet hours ---------- */
  console.log("\n== 06:30-07:00 quiet hours ==");
  const t0630 = await T("06:30");
  check(t0630.written === 0, "high", "06:30", "Nothing goes out at 06:30 (quiet hours)", JSON.stringify(t0630));
  const t0700 = await T("07:00");
  check(t0700.written === 0, "high", "07:00", "Nothing goes out at 07:00 (default quiet hours run to 07:30)", JSON.stringify(t0700));

  /* ---------- 07:30: Rhys's Today ---------- */
  console.log("\n== 07:30 Rhys opens Today ==");
  await clock("07:30");
  await step(rp, "07:30", "Rhys's Today", async () => {
    const t = Date.now();
    await rp.goto("/rhys");
    await rp.getByRole("heading", { name: "Today", exact: true }).waitFor();
    const ms = Date.now() - t;
    await shot(rp, "0730-today");
    const risk = await textOf(rp.getByRole("region", { name: "At risk" }));
    const pats = await textOf(rp.getByRole("region", { name: "Patterns" }));
    const ck = await textOf(rp.getByRole("region", { name: "Check-ins to reply to" }));
    const worth = await textOf(rp.getByRole("region", { name: "Worth a message" }));
    const past = await textOf(rp.getByRole("region", { name: "Past clients" }));
    const sub = await textOf(rp.locator(".mh .sub"));
    const rail = await textOf(rp.getByRole("complementary", { name: "Coach navigation" }));
    state.today0730 = { ms, risk, pats, ck, worth, past, sub, rail };
    console.log("  Today:", JSON.stringify(state.today0730).slice(0, 1500));
    check(ms < 4000, "low", "07:30", `Rhys's Today loads in under 4s with 30 clients and 12 weeks of history (${ms}ms)`, `${ms}ms`);
    const has = (s, n) => new RegExp(`\\b${n}\\b`).test(s);
    check(has(risk, "Ian"), "medium", "07:30", "At risk: Ian (no app for 12 days, sessions and habits dropped)", `At risk text: ${risk || "(none)"}`);
    check(has(risk, "Jade"), "medium", "07:30", "At risk: Jade (missed last 2 check-ins, cancelled 2 sessions this month)", `At risk text: ${risk || "(none)"}`);
    check(has(risk + pats + worth, "Gareth"), "medium", "07:30", "Gareth's energy/motivation drop (8,7,5,3) shows somewhere on Today", `risk: ${risk} | patterns: ${pats} | worth: ${worth}`);
    check(/Friday/i.test(risk + pats) && has(risk + pats, "Fiona"), "medium", "07:30", "Pattern: Fiona keeps missing Fridays", `risk: ${risk} | patterns: ${pats}`);
    check(/sleep/i.test(risk + pats) && has(risk + pats, "Hannah"), "low", "07:30", "Pattern: Hannah's misses follow nights under 6h sleep", `risk: ${risk} | patterns: ${pats}`);
    for (const n of ["Kai", "Ben", "Cara", "Dev", "Ella", "Finn", "Gwen", "Hugo", "Isla"])
      if (has(risk + pats + worth, n)) finding("medium", "07:30", `${n} shows on At risk/Patterns/Worth a message but shouldn't (new, paused, archived or not joined)`, `risk: ${risk} | patterns: ${pats} | worth: ${worth}`);
    check(/\b2\b/.test(past), "low", "07:30", "Past clients shows the 2 archived clients", past || "(no Past clients row)");
    const needN = Number((sub.match(/^(\d+) (person needs|people need)/) ?? [])[1] ?? 0);
    const railN = Number((rail.match(/Today\s*(\d+)/) ?? [])[1] ?? 0);
    check(needN === railN, "low", "07:30", `Rail count beside Today matches the page (${railN} vs ${needN})`, `rail "${rail.slice(0, 120)}" vs sub "${sub}"`);
  });

  /* ---------- 08:00 - 10:00: reminder ticks ---------- */
  console.log("\n== 08:00-10:00 reminders ==");
  await T("07:45");
  const t0800 = await T("08:00");
  const morning = await q(`select c.preferred_name n, x.kind from notification x join client c on c.id = x.client_id where x.dedupe_key like '%:' || $1 and x.kind = 'session_morning'`, [DAY]);
  const fridayTrainers = state.clients.filter((c) => c.token && c.group === "joined" && c.days.includes(5)).map((c) => c.name);
  const wrongMorning = morning.filter((m) => !fridayTrainers.includes(m.n));
  check(!wrongMorning.length, "high", "08:00", "Session reminders only go to active clients who train on Fridays", wrongMorning.map((m) => m.n).join(", "));
  check(morning.length > 0, "medium", "08:00", `Session reminders went out at 08:00 (${morning.length})`, JSON.stringify(t0800));
  await T("08:30");
  await T("09:00");
  await T("10:00");
  await T("11:30");

  /* ---------- morning workouts ---------- */
  console.log("\n== 09:00-11:00 morning workouts ==");
  await clock("09:15");
  const gareth = client("Gareth");
  const gp = await phone(gareth);
  let prBefore = 0;
  await step(gp, "09:15", "Gareth trains in the app with a swap", async () => {
    prBefore = (await q("select count(*)::int n from workout_session where client_id = $1", [gareth.id]))[0].n;
    await gp.goto("/app");
    await gp.getByRole("link", { name: /Start workout/ }).first().click();
    await gp.getByRole("heading", { name: "How long have you got?" }).waitFor();
    await gp.getByRole("button", { name: /Start workout/ }).click();
    const log = gp.locator(".log-btn");
    await log.waitFor();
    // the first lift's kit is taken: swap it
    const swapBtn = gp.getByRole("button", { name: /^Swap / }).first();
    const swapName = (await swapBtn.getAttribute("aria-label")).replace(/^Swap /, "");
    await swapBtn.click();
    const sheet = gp.getByRole("dialog", { name: `Swap ${swapName}` });
    await sheet.waitFor();
    const opts = sheet.locator(".swap-opt");
    if (await opts.count()) {
      const to = (await opts.first().locator(".so-name").innerText()).trim();
      await opts.first().click();
      state.swap = { from: swapName, to };
    } else { finding("low", "09:15", `No swap options for ${swapName}`, ""); await gp.keyboard.press("Escape"); }
    const ask = gp.getByRole("dialog", { name: "Enter set values" });
    // log every set; where the app asks (first time on the swapped lift) give it a weight
    for (let guard = 0; guard < 40; guard++) {
      if (await ask.isVisible()) {
        for (const k of ["2", "0"]) await gp.locator(".key").filter({ hasText: new RegExp(`^${k}$`) }).dispatchEvent("pointerdown");
        await gp.locator(".key.go").dispatchEvent("pointerdown");
        await gp.locator(".key.go").dispatchEvent("pointerdown");
      } else if (await log.isVisible().catch(() => false)) {
        await log.click();
      } else break;
      await gp.waitForTimeout(350);
      if ((await gp.locator(".set.done").count()) >= 10) break;
    }
    state.garethSets = await gp.locator(".set.done").count();
    await gp.locator(".wk-finish").click();
    if (!/done/.test(gp.url())) await gp.locator(".wk-finish").click().catch(() => {});
    await gp.waitForURL(/\/app\/workout\/done/);
    await gp.getByRole("heading", { name: "Done." }).waitFor();
    await gp.waitForTimeout(1500);
    await shot(gp, "0915-gareth-done");
    const showed = await textOf(gp.getByRole("region", { name: "What today showed" }));
    const points = await textOf(gp.getByRole("region", { name: "Points" }));
    state.garethDone = { showed, points };
    check(!/volume|bodyweight/i.test(showed), "high", "09:15", "Finish screen never mentions volume or bodyweight", showed);
    const cele = gp.locator("[data-celebration]");
    if (await cele.count()) check((await cele.evaluate((e) => getComputedStyle(e).pointerEvents)) === "none", "medium", "09:15", "The celebration never takes taps", "");
  });
  // swapped sets carry the exercise actually done
  if (state.swap) {
    const sw = await q(`select e.name, count(*)::int n from logged_set l join workout_session s on s.id = l.session_id join exercise e on e.id = l.exercise_id
                          where s.client_id = $1 and s.started_at > now() - interval '1 day' and l.substituted_from is not null group by 1`, [gareth.id]).catch((e) => [{ name: `error ${e.message}`, n: 0 }]);
    const swappedSets = sw.find((r) => r.name === state.swap.to)?.n ?? 0;
    check(swappedSets > 0, "high", "09:15", `Swap: sets on the swapped lift are saved as ${state.swap.to}, not ${state.swap.from}`, JSON.stringify(sw));
  }
  // other Friday trainers finish a session from their phones (sent the way the phone sends it)
  const trainers = state.clients.filter((c) => c.token && c.group === "joined" && c.days.includes(5) && !["Gareth", "Fiona", "Jade"].includes(c.first)).slice(0, 8);
  for (const [i, c] of trainers.entries()) {
    const ws = await programmeOf(c.id);
    const done = (await q("select count(*)::int n from workout_session where client_id = $1 and status = 'finished'", [c.id]))[0].n;
    const w = ws[done % ws.length];
    // a real PR for Mason: 5kg over anything he's done on his first lift
    const best = (await q("select max(load_kg)::float8 m from logged_set where client_id = $1 and exercise_id = $2", [c.id, w.exercises[0].exercise_id]))[0].m ?? 40;
    const prev = Object.fromEntries((await q("select exercise_id, max(load_kg)::float8 m from logged_set where client_id = $1 group by 1", [c.id])).map((r) => [r.exercise_id, r.m]));
    const snap = sessionSnapshot(w, at(`0${7 + Math.floor(i / 3)}:${String((i % 3) * 20).padStart(2, "0")}`), 50, (e) => (e.exercise_id === w.exercises[0].exercise_id && c.first === "Mason" ? best + 5 : prev[e.exercise_id] ?? 30));
    await syncSession(c, snap).catch((e) => finding("high", "09:00", `sync refused ${c.first}'s session`, e.message));
    if (c.first === "Mason") state.masonPR = { exerciseId: w.exercises[0].exercise_id, name: w.exercises[0].name, load: best + 5 };
  }
  // the same session sent twice (phone retries after a dropped connection) must not double up
  {
    const c = trainers[0];
    const ws = await programmeOf(c.id);
    const snap = sessionSnapshot(ws[0], at("10:40"), 45, () => 30);
    await syncSession(c, snap);
    await syncSession(c, { ...snap, rev: snap.rev });
    const n = (await q("select count(*)::int n from workout_session where id = $1", [snap.id]))[0].n;
    const sets = (await q("select count(*)::int n from logged_set where session_id = $1", [snap.id]))[0].n;
    check(n === 1 && sets === snap.sets.length, "high", "10:40", "A session sent twice is stored once, with no doubled sets", `${n} sessions, ${sets} sets (sent ${snap.sets.length})`);
    await q("delete from logged_set where session_id = $1", [snap.id]); await q("delete from workout_session where id = $1", [snap.id]);
  }
  // Gareth's own view and Rhys's view of the morning
  await step(rp, "11:00", "Rhys sees the morning", async () => {
    await clock("11:00");
    await rp.goto("/rhys");
    // Gareth's phone sends the finish from its outbox a moment after the Done screen
    let trained = "";
    for (let k = 0; k < 10; k++) { await rp.goto("/rhys"); trained = await textOf(rp.getByRole("region", { name: "Trained today" })); if (/Gareth/.test(trained)) break; await rp.waitForTimeout(1500); }
    const prs = await textOf(rp.getByRole("region", { name: "New PRs" }));
    state.today1100 = { trained, prs };
    const missing = [gareth, ...trainers].filter((c) => !new RegExp(`\\b${c.first}\\b`).test(trained)).map((c) => c.first);
    check(!missing.length, "medium", "11:00", "Trained today lists everyone who trained this morning", `missing: ${missing.join(", ")} | ${trained}`);
    check(/Mason/.test(prs), "medium", "11:00", "Mason's real PR shows under New PRs", prs || "(no New PRs)");
  });

  /* ---------- Team wins: Mason adds his PR; Owen sees it without name or numbers ---------- */
  const mason = client("Mason"), owen = client("Owen");
  const mp = await phone(mason);
  await step(mp, "11:15", "Mason adds his PR to Team wins", async () => {
    await clock("11:15");
    await mp.goto("/app/team");
    const win = mp.getByRole("article", { name: new RegExp(`^Your win: ${state.masonPR?.name ?? ""}`) }).first();
    await win.getByRole("button", { name: "Add to Team wins" }).click();
    await mp.getByRole("status").filter({ hasText: "Added to Team wins" }).waitFor();
  });
  const op = await phone(owen);
  await step(op, "11:20", "Owen reads Team wins", async () => {
    await op.goto("/app/team");
    const feed = await textOf(op.getByRole("region", { name: "Recent team wins" }));
    state.owenFeed = feed;
    check(!new RegExp(`\\b(${nameAll.filter((n) => n !== "Owen").join("|")})\\b`).test(feed), "high", "11:20", "Team wins shows no other client's name", feed);
    check(!/\d+(\.\d+)?\s?kg/.test(feed), "high", "11:20", "Team wins shows no numbers unless the client chose to", feed);
    check(/PB|PR/i.test(feed), "medium", "11:20", "Mason's win appears in Owen's Team wins", feed || "(empty)");
  });

  /* ---------- midday: food ---------- */
  console.log("\n== 12:00-14:00 food ==");
  await clock("12:30");
  const nadia = client("Nadia");
  const np = await phone(nadia);
  await step(np, "12:30", "Nadia logs lunch and goes over", async () => {
    await np.goto("/app/food");
    const meter = (n) => np.locator(`.fb-row[data-nutrient=${n}] .fb-track`);
    const left = async (n) => Number(await meter(n).getAttribute("aria-valuenow"));
    const k0 = await left("kcal");
    const add = async (p, c, f) => {
      await np.getByRole("button", { name: "Add food" }).click();
      const sh = np.getByRole("dialog", { name: "Add food" });
      await sh.getByLabel("Protein (g)").fill(String(p));
      await sh.getByLabel("Carbs (g)").fill(String(c));
      await sh.getByLabel("Fat (g)").fill(String(f));
      await sh.getByRole("button", { name: "Add it" }).click();
      await sh.waitFor({ state: "hidden" });
    };
    await add(40, 80, 20);
    await np.waitForTimeout(800);
    const k1 = await left("kcal");
    check(k1 === k0 - (40 * 4 + 80 * 4 + 20 * 9), "high", "12:30", "Kcal bar drops by exactly what Nadia typed", `${k0} -> ${k1}`);
    const under = await textOf(np.locator("body"));
    check(!/well done|great job|nice one|amazing|keep it up|on track/i.test(under), "medium", "12:30", "Being under target isn't praised", under.slice(0, 300));
    // a big dinner takes her over
    await add(60, 250, 90);
    await np.waitForTimeout(1200);
    await shot(np, "1230-nadia-over");
    const kv = await textOf(np.locator(".fb-row[data-nutrient=kcal] .fb-v"));
    state.nadiaOver = kv;
    check(/over/i.test(kv), "low", "12:30", `Going over shows plainly ("${kv}")`, kv);
    const page = await textOf(np.locator("body"));
    check(!/well done|great job|nice one|amazing|keep it up|smashed/i.test(page), "medium", "12:30", "Going over isn't praised or scolded with hype", page.slice(0, 300));
  });
  const nl = await q(`select (select coalesce(sum(kcal),0)::int from nutrition_entry where client_id = $1 and day = $2) e, (select kcal from nutrition_log where client_id = $1 and day = $2) l`, [nadia.id, DAY]).catch((e) => [{ e: e.message }]);
  check(nl[0] && nl[0].e === nl[0].l, "high", "12:30", "nutrition_log for today equals the sum of today's entries", JSON.stringify(nl));

  /* ---------- afternoon: bookings ---------- */
  console.log("\n== 13:00-16:00 bookings ==");
  await clock("13:00");
  const quinn = client("Quinn"), priya = client("Priya"), tara = client("Tara");
  const qp = await phone(quinn);
  let booked = null;
  await step(qp, "13:00", "Quinn books next week and moves it", async () => {
    await qp.goto("/app/book");
    await qp.getByRole("heading", { name: "Book with Rhys" }).waitFor();
    await qp.getByRole("button", { name: "Week after" }).click();
    const slot = qp.getByRole("gridcell", { name: /, Free$/ }).nth(3);
    booked = (await slot.getAttribute("aria-label"));
    await slot.click();
    await qp.getByRole("button", { name: "Book it" }).click();
    await qp.getByText(/^Booked: /).waitFor();
    await qp.getByRole("button", { name: /^Move PT session on / }).click();
    const target = qp.getByRole("gridcell", { name: /, Free$/ }).nth(8);
    state.quinnMoveTo = await target.getAttribute("aria-label");
    await target.click();
    await qp.getByRole("button", { name: "Move it" }).click();
    await qp.getByText(/^Moved to /).waitFor();
  });
  const qb = await q("select to_char(starts_at at time zone 'Europe/London', 'YYYY-MM-DD HH24:MI') s, status from booking where client_id = $1 and created_at > now() - interval '1 hour'", [quinn.id]);
  check(qb.length === 1 && qb[0].status === "booked", "medium", "13:00", "Quinn's booking was moved, not doubled", JSON.stringify(qb));
  state.quinnBooking = qb[0];

  // two clients race for the same slot
  await clock("13:30");
  const pp = await phone(priya), tp = await phone(tara);
  await step(pp, "13:30", "Priya and Tara race for one slot", async () => {
    for (const p of [pp, tp]) { await p.goto("/app/book"); await p.getByRole("button", { name: "Week after" }).click(); }
    const label = await pp.getByRole("gridcell", { name: /, Free$/ }).nth(12).getAttribute("aria-label");
    state.raceSlot = label;
    for (const p of [pp, tp]) { await p.getByRole("gridcell", { name: label, exact: true }).click(); }
    await Promise.all([pp.getByRole("button", { name: "Book it" }).click(), tp.getByRole("button", { name: "Book it" }).click()]);
    await pp.waitForTimeout(2500);
    const msgs = [await textOf(pp.locator("body")), await textOf(tp.locator("body"))];
    const ok = msgs.filter((m) => /Booked: /.test(m)).length;
    const taken = msgs.filter((m) => /Someone's just taken that/.test(m)).length;
    check(ok === 1 && taken === 1, "medium", "13:30", "Same slot at the same moment: one gets it, the other is told it's gone", `booked msgs ${ok}, taken msgs ${taken}`);
    // the loser's screen shows the time as not available, with no name
    await tp.reload(); await pp.reload();
    for (const p of [pp, tp]) await p.getByRole("button", { name: "Week after" }).click();
    const loserText = await textOf((taken && /Someone's/.test(msgs[1]) ? tp : pp).locator("body"));
    check(!/\b(Priya|Tara)\b/.test(loserText.replace(/Book with Rhys/, "")), "high", "13:30", "The other client's name never shows on the booking screen", loserText.slice(0, 200));
  });
  const race = await q(`select c.preferred_name, to_char(b.starts_at at time zone 'Europe/London', 'YYYY-MM-DD HH24:MI') s from booking b join client c on c.id = b.client_id where b.status = 'booked' and b.starts_at > now() and b.client_id = any($1)`, [[priya.id, tara.id]]);
  check(race.length === 1, "high", "13:30", "Postgres kept exactly one booking for the raced slot", JSON.stringify(race));
  state.race = race;

  // the winner cancels
  await clock("14:00");
  await step(pp, "14:00", "The winner cancels", async () => {
    const win = race[0]?.preferred_name?.startsWith("Priya") ? pp : tp;
    await win.goto("/app/book");
    await win.getByRole("button", { name: "Cancel", exact: true }).first().click();
    await win.getByRole("button", { name: "Yes, cancel it" }).click();
    await win.waitForTimeout(1500);
  });
  const cancelled = await q("select status, cancelled_by from booking where client_id = any($1) and created_at > now() - interval '1 hour'", [[priya.id, tara.id]]);
  check(cancelled.length === 1 && cancelled[0].status === "cancelled" && cancelled[0].cancelled_by === "client", "medium", "14:00", "Cancelled from the app, marked as the client's", JSON.stringify(cancelled));
  const coachNotes = await q("select kind, title, body from notification where client_id is null and sent_at > now() - interval '2 hours' order by sent_at");
  state.coachNotes = coachNotes;
  check(coachNotes.some((n) => /cancel/i.test(n.kind + n.title)), "low", "14:00", "Rhys hears about the cancellation", JSON.stringify(coachNotes.map((n) => n.kind)));

  // Rhys takes time off over Quinn's booking: it must stay booked
  await clock("15:00");
  await step(rp, "15:00", "Rhys adds time off over Quinn's booking", async () => {
    await rp.goto("/rhys/bookings");
    const settings = rp.locator("details.bkc-settings");
    if (!(await settings.getAttribute("open"))) await settings.locator("summary").click();
    const box = rp.getByRole("region", { name: "Time off" });
    await box.getByLabel("Time off from").fill(state.quinnBooking.s.slice(0, 10));
    await box.getByLabel("Time off note").fill("Course");
    await box.getByRole("button", { name: "Add time off" }).click();
    const msg = await box.getByRole("status").innerText();
    state.timeOffMsg = msg;
    check(/1 booking is already in that time/.test(msg), "low", "15:00", "Time off over a booking says so", msg);
  });
  const qb2 = await q("select status from booking where client_id = $1 and created_at > now() - interval '3 hours'", [quinn.id]);
  check(qb2.length === 1 && qb2[0].status === "booked", "high", "15:00", "Time off never cancels a booking that's already there", JSON.stringify(qb2));
  // another client sees that day as busy, no name, no note
  await step(tp, "15:05", "Tara sees the day off as busy", async () => {
    await tp.goto("/app/book");
    await tp.getByRole("button", { name: "Week after" }).click();
    const txt = await textOf(tp.locator("body"));
    check(!/Course|Quinn/.test(txt), "high", "15:05", "Time off note and other client names never reach a client", txt.slice(0, 200));
    const html = await tp.content();
    check(!/Course|Quinn/.test(html), "high", "15:05", "...not even in the page's HTML/flight data", (html.match(/.{60}(Course|Quinn).{60}/) ?? [""])[0]);
  });

  // Rosa's off-plan spin class
  await clock("16:00");
  const rosa = client("Rosa");
  const rpz = await phone(rosa);
  await step(rpz, "16:00", "Rosa adds a spin class off plan", async () => {
    await rpz.goto("/app");
    const before = await textOf(rpz.getByRole("region", { name: "This week" }));
    const prog0 = await textOf(rpz.getByRole("region", { name: "Progress" }));
    const ws0 = (await q("select count(*)::int n from workout_session where client_id = $1", [rosa.id]))[0].n;
    await rpz.goto("/app/train");
    await rpz.getByRole("button", { name: /^Add a session/ }).click();
    const sh = rpz.getByRole("dialog", { name: "Add a session" });
    await sh.getByRole("radio", { name: "A class" }).click();
    await sh.getByLabel("What class?").fill("Spin");
    await sh.getByRole("radio", { name: "Effort 8 of 10" }).click();
    await sh.getByRole("button", { name: "Add it" }).click();
    await rpz.getByRole("status").filter({ hasText: "Added. Rhys can see it." }).waitFor();
    check(!(await rpz.locator("canvas").count()), "medium", "16:00", "Nothing celebrates an off-plan session", "");
    await rpz.goto("/app");
    const after = await textOf(rpz.getByRole("region", { name: "This week" }));
    const prog1 = await textOf(rpz.getByRole("region", { name: "Progress" }));
    const ws1 = (await q("select count(*)::int n from workout_session where client_id = $1", [rosa.id]))[0].n;
    check(before === after && ws0 === ws1, "high", "16:00", "Off-plan class doesn't count toward planned sessions", `${before} -> ${after}; sessions ${ws0} -> ${ws1}`);
    check(prog0 === prog1, "medium", "16:00", "Off-plan class earns no points or level", `${prog0} -> ${prog1}`);
  });

  /* ---------- evening: habits, check-ins, Q&A ---------- */
  console.log("\n== 17:00-20:00 habits, Q&A, check-ins ==");
  await T("17:00");
  // Rhys asks Kai (new) for the Initial Q&A; Kai answers it
  const kai = client("Kai");
  await step(rp, "17:00", "Rhys asks Kai for the Initial Q&A", async () => {
    await rp.goto(`/rhys/clients/${kai.id}`);
    const qa = rp.getByRole("region", { name: "Initial Q&A" });
    const ask = qa.getByRole("button", { name: /^Ask Kai/ });
    if (await ask.count()) { await ask.click(); await rp.getByText(/Asked Kai/).first().waitFor(); }
  });
  const kp = await phone(kai);
  await step(kp, "17:30", "Kai answers the Initial Q&A", async () => {
    await clock("17:30");
    await kp.goto("/app");
    await kp.getByRole("link", { name: /Answer Rhys's questions/ }).click();
    const box = kp.locator("textarea, input[type=text]").first();
    await box.fill("Get stronger without wrecking my knees");
    await kp.getByText("Saved. Come back to it any time.").waitFor();
    await kp.getByRole("button", { name: /Send to Rhys/ }).click();
    await kp.getByRole("heading", { name: "Sent to Rhys" }).waitFor();
  });
  // habits ticked on Today
  for (const c of [owen, nadia, client("Vicky")]) {
    const p = c === owen ? op : c === nadia ? np : await phone(c);
    await step(p, "18:00", `${c.first} ticks habits`, async () => {
      await clock("18:00");
      await p.goto("/app");
      const hs = p.getByRole("region", { name: "Daily habits" }).locator(".habit:not(.on)");
      const n = await hs.count();
      for (let i = 0; i < n; i++) { await p.getByRole("region", { name: "Daily habits" }).locator(".habit:not(.on)").first().click(); await p.waitForTimeout(400); }
      await p.waitForTimeout(1200);
    });
  }
  const hl = await q("select c.preferred_name n, count(*)::int k from habit_log h join client c on c.id = h.client_id where h.day = $1 and h.done group by 1", [DAY]);
  state.habitsToday = hl;
  check(hl.length >= 3, "medium", "18:00", "Habit ticks saved for today", JSON.stringify(hl));

  await T("19:00");
  // check-ins: 3 through the phone UI (one with Leah's reworded question), 7 sent the way the phone sends them
  const standard = state.clients.filter((c) => c.token && c.group === "joined" && c.pkg === "Standard" && c.first !== "Jade");
  const viaUi = ["Leah", "Owen", "Quinn"];
  for (const first of viaUi) {
    const c = client(first);
    const p = first === "Owen" ? op : first === "Quinn" ? qp : await phone(c);
    await step(p, "19:15", `${first} sends a check-in with photos`, async () => {
      await clock("19:15");
      await p.goto("/app/check-in");
      await p.getByRole("radiogroup").first().waitFor();
      if (first === "Leah") {
        const t = await textOf(p.locator("body"));
        check(/Energy at work/.test(t) && !/\bHunger\b/.test(t) && /new job/.test(t), "high", "19:15", "Leah's form has her reworded and extra question, without the hidden one", t.slice(0, 400));
      }
      for (const g of await p.getByRole("radiogroup").all()) {
        const r = g.getByRole("radio");
        await ((await r.count()) === 10 ? r.nth(first === "Leah" ? 4 : 6) : r.first()).click();
      }
      for (const inp of await p.locator(".ci input:not([type=file]), .ci textarea").all()) {
        if (!(await inp.inputValue())) await inp.fill(["decimal", "numeric"].includes(await inp.getAttribute("inputmode")) ? "80" : "Decent week");
      }
      PNG ??= await png(p);
      for (const slot of ["front", "side"]) {
        const f = p.getByLabel(`Add ${slot} photo`);
        if (await f.count()) await f.setInputFiles({ name: `${slot}.png`, mimeType: "image/png", buffer: slot === "side" ? await png(p, "#cfd8e0", "#6b7d8d") : PNG });
      }
      await p.getByRole("button", { name: /Send to Rhys/ }).click();
      await p.getByRole("heading", { name: "Sent to Rhys" }).waitFor();
      await p.waitForTimeout(3000); // photos go up from the outbox
    });
  }
  const tiers = await q(`select t.name, c.id cv, c.body ck from coaching_tier t join checkin_template_version c on c.tier_id = t.id and c.status = 'published'`);
  const viaApi = [...standard.filter((c) => !viaUi.includes(c.first)).slice(0, 6), kai];
  const page0 = await phone(viaApi[0], "png");
  PNG ??= await png(page0);
  for (const c of viaApi) {
    const tier = tiers.find((t) => t.name === TIER_NAME[c.pkg]);
    const due = tier.ck.dueDay === 5 ? DAY : addDays(DAY, (tier.ck.dueDay - 5 + 7) % 7);
    const answers = {};
    for (const qn of tier.ck.sections.flatMap((s) => s.questions)) {
      if (qn.kind === "scale") answers[qn.id] = c.first === "Hannah" && qn.id === "sleep" ? 3 : 7;
      else if (qn.kind === "number") answers[qn.id] = qn.id === "avg_weight" ? 78.4 : 8200;
      else if (qn.kind === "choice") answers[qn.id] = qn.options?.[0] ?? null;
      else answers[qn.id] = "Fine week";
    }
    const media = [];
    for (const slot of ["front", "side"]) {
      const id = randomUUID();
      const fd = new FormData();
      fd.set("file", new Blob([PNG], { type: "image/png" }), `${slot}.png`);
      fd.set("mediaId", id); fd.set("slot", slot);
      const r = await api(c.token, "POST", "/api/media", fd);
      if (r.status === 200) media.push({ id, slot }); else finding("medium", "19:30", `photo upload refused for ${c.first}`, `${r.status} ${r.text.slice(0, 200)}`);
    }
    const id = randomUUID();
    const r = await api(c.token, "POST", "/api/sync", { op: { opId: randomUUID(), kind: "checkin.submit", sessionId: null, payload: { id, formId: tier.cv, dueOn: due, answers, media } } });
    if (r.status !== 200) finding("high", "19:30", `check-in refused for ${c.first}`, `${r.status} ${r.text.slice(0, 200)}`);
  }
  await page0.context().close();
  const cks = await q(`select c.preferred_name n, k.due_on::text due, (select count(*)::int from media m where m.checkin_id = k.id) photos from checkin k join client c on c.id = k.client_id where k.submitted_at > now() - interval '3 hours'`);
  state.checkinsToday = cks;
  check(cks.length === 10, "medium", "19:30", `10 check-ins in this evening (${cks.length})`, JSON.stringify(cks));
  const noPhotos = cks.filter((k) => k.photos < 2);
  check(!noPhotos.length, "medium", "19:30", "Every check-in has its two photos attached", JSON.stringify(noPhotos));
  // a second phone sends the same week again: refused, not doubled
  {
    const c = viaApi[0];
    const tier = tiers.find((t) => t.name === TIER_NAME[c.pkg]);
    const r = await api(c.token, "POST", "/api/sync", { op: { opId: randomUUID(), kind: "checkin.submit", sessionId: null, payload: { id: randomUUID(), formId: tier.cv, dueOn: DAY, answers: { energy: 9 }, media: [] } } });
    const n = (await q("select count(*)::int n from checkin where client_id = $1 and due_on = $2", [c.id, DAY]))[0].n;
    check(n === 1, "high", "19:35", `A second check-in for the same week is refused (HTTP ${r.status}), still 1 stored`, `stored ${n}; ${r.text.slice(0, 150)}`);
    // and a check-in for a made-up due date
    const odd = await api(c.token, "POST", "/api/sync", { op: { opId: randomUUID(), kind: "checkin.submit", sessionId: null, payload: { id: randomUUID(), formId: tier.cv, dueOn: "2027-06-02", answers: { energy: 9 }, media: [] } } });
    const n2 = (await q("select count(*)::int n from checkin where client_id = $1 and due_on = '2027-06-02'", [c.id]))[0].n;
    check(n2 === 0, "medium", "19:35", "A check-in for a due date months away is refused", `HTTP ${odd.status}; stored ${n2} row(s) due 2027-06-02 for ${c.first}`);
    if (n2) await q("delete from checkin where client_id = $1 and due_on = '2027-06-02'", [c.id]);
  }

  await T("19:30");
  await T("20:00");
  await T("20:30");

  /* ---------- late: Rhys replies ---------- */
  console.log("\n== 21:00 Rhys reviews check-ins ==");
  await clock("21:00");
  const leah = client("Leah");
  await step(rp, "21:00", "Rhys replies to Leah with numbers, a chart, photos and a Loom", async () => {
    await rp.goto("/rhys/check-ins");
    const card = rp.locator(".lv-card").filter({ hasText: /Leah/ }).first();
    await card.waitFor();
    const cardText = await textOf(card);
    check(/Energy at work/.test(cardText), "medium", "21:00", "Rhys reads Leah's answers against her reworded question", cardText.slice(0, 300));
    const panel = await textOf(rp.getByRole("region", { name: /^Leah.*last 4 weeks$/ }));
    state.leahPanel = panel;
    check(panel.length > 20, "medium", "21:00", "Leah's last 4 weeks sit beside the reply", panel.slice(0, 300));
    await card.getByLabel("Reply").fill("Good week, Leah. Keep the knee work going.");
    await card.getByLabel("Loom video").fill("https://www.loom.com/share/0123456789abcdef0123456789abcdef");
    await card.getByLabel("Add their numbers").check();
    const chart = card.getByLabel("Add a chart");
    if (await chart.count()) await chart.check(); else finding("low", "21:00", "No 'Add a chart' option on Leah's reply", "");
    const photos = card.getByLabel("Add photos");
    if (await photos.count()) await photos.check(); else finding("low", "21:00", "No 'Add photos' option on Leah's reply (she sent photos tonight)", "");
    await shot(rp, "2100-leah-reply");
    await card.getByRole("button", { name: "Send reply" }).click();
    await rp.getByRole("status").filter({ hasText: "Reply sent" }).waitFor();
  });
  const lp = await phone(leah, "Leah-late");
  await step(lp, "21:10", "Leah reads Rhys's reply", async () => {
    await lp.goto("/app");
    const note = lp.getByRole("region", { name: "Rhys's reply" });
    await note.getByText("Good week, Leah.").waitFor();
    const t = await textOf(note);
    state.leahReply = t;
    check(/Your numbers/i.test(t) || (await note.getByRole("region", { name: "Your numbers" }).count()) > 0, "medium", "21:10", "Leah's reply carries her numbers", t.slice(0, 300));
    const others = nameAll.filter((n) => n !== "Leah");
    check(!new RegExp(`\\b(${others.join("|")})\\b`).test(t), "high", "21:10", "Leah's reply mentions nobody else", t.slice(0, 300));
    const imgs = note.getByRole("img");
    state.leahImgs = await imgs.count();
  });
  // reply to the rest quickly from /rhys/check-ins
  await step(rp, "21:20", "Rhys clears the rest of the check-ins", async () => {
    for (let i = 0; i < 12; i++) {
      await rp.goto("/rhys/check-ins");
      const card = rp.locator(".lv-card").filter({ has: rp.getByRole("button", { name: "Send reply" }) }).first();
      if (!(await card.count())) break;
      await card.getByLabel("Reply").fill("Thanks. Same again next week.");
      await card.getByRole("button", { name: "Send reply" }).click();
      await rp.getByRole("status").filter({ hasText: "Reply sent" }).waitFor();
    }
  });
  const open = await q("select count(*)::int n from checkin where reviewed_at is null and submitted_at is not null");
  check(open[0].n === 0, "low", "21:20", "Every check-in replied to", `${open[0].n} open`);

  /* ---------- proof: testimonial + Google review; yes with first name, then withdrawn ---------- */
  console.log("\n== 21:30 proof asks ==");
  await clock("21:30");
  await step(rp, "21:30", "Rhys asks Mason for a few words and a Google review", async () => {
    await rp.goto("/rhys/proof");
    await rp.getByLabel("Link", { exact: true }).fill("https://g.page/r/sim-day/review");
    await rp.getByRole("region", { name: "Google review link" }).getByRole("button", { name: "Save" }).click();
    await rp.getByText(/Ask Mason.* for a Google review\?/).first().waitFor({ timeout: 15_000 }).catch(() => {});
    const words = rp.locator(".pf-row").filter({ hasText: /Ask Mason.* for a few words\?/ });
    if (await words.count()) { await words.getByRole("button", { name: "Ask", exact: true }).click(); await rp.getByRole("status").filter({ hasText: "Asked" }).first().waitFor(); }
    else finding("low", "21:30", "No 'Ask Mason for a few words?' suggestion on Proof", await textOf(rp.locator("body")));
    const rev = rp.locator(".pf-row").filter({ hasText: /Ask Mason.* for a Google review\?/ });
    if (await rev.count()) { await rev.getByRole("button", { name: "Ask", exact: true }).click(); await rp.waitForTimeout(800); }
    else finding("low", "21:30", "No 'Ask Mason for a Google review?' on Proof", "");
    await shot(rp, "2130-proof");
  });
  await step(mp, "21:35", "Mason says yes with his first name, then changes his mind", async () => {
    await mp.goto("/app");
    await mp.getByRole("link", { name: /Rhys has asked you something/ }).click();
    await mp.getByLabel("What's changed since you started?").fill("I've stopped skipping legs.");
    await mp.getByRole("radio", { name: "5 stars" }).click();
    await mp.getByRole("radio", { name: "Rhys can use this with my first name" }).click();
    await mp.getByRole("button", { name: "Send to Rhys" }).click();
    await mp.getByRole("status").filter({ hasText: "Sent to Rhys" }).waitFor();
    await rp.reload();
    const ready = await textOf(rp.getByRole("region", { name: "Ready to use" }));
    check(/stopped skipping legs/.test(ready) && /first name/.test(ready), "medium", "21:35", "Mason's words are ready to use with his first name", ready.slice(0, 200));
    await mp.goto("/app/proof");
    await mp.getByLabel("What Rhys can do with your words").selectOption({ label: "Just for Rhys" });
    await mp.getByRole("status").filter({ hasText: "Changed" }).waitFor();
    await rp.reload();
    const ready2 = await textOf(rp.getByRole("region", { name: "Ready to use" }));
    check(!/stopped skipping legs/.test(ready2), "high", "21:40", "Withdrawn words leave Rhys's Ready to use straight away", ready2.slice(0, 200));
  });

  await T("21:45");
  await T("23:00");
  state.ticks = ticks;
  save();
  for (const p of [gp, mp, op, np, qp, pp, tp, rpz, kp, lp, rp]) await p.context().close().catch(() => {});
}

/* ============================== phase: end of day checks ============================== */
async function phaseChecks() {
  console.log("\n== end of day: integrity ==");
  const WHEN = "end";
  // reminders
  const notes = await q(`select x.client_id, c.preferred_name n, c.status::text st, c.user_id is not null joined, x.kind, x.dedupe_key, x.title, x.body, x.channel, x.sent_at,
                                coalesce(p.training_days, '{}') td from notification x left join client c on c.id = x.client_id left join notification_pref p on p.client_id = x.client_id`);
  const sched = ["checkin_eve", "checkin_day", "checkin_late", "session_morning", "onboarding", "habits_evening"];
  const today = notes.filter((n) => n.client_id && n.dedupe_key.endsWith(DAY) && sched.includes(n.kind));
  const per = {};
  for (const n of today) (per[n.n] ??= []).push(n.kind);
  const over = Object.entries(per).filter(([, k]) => k.length > 2);
  check(!over.length, "high", WHEN, "No client got more than 2 scheduled reminders today", over.map(([n, k]) => `${n}: ${k.join(", ")}`).join("; "));
  console.log("  reminders per client:", JSON.stringify(per));
  state.remindersPer = per;
  const bad = today.filter((n) => n.st !== "active" || !n.joined);
  check(!bad.length, "high", WHEN, "No reminders to paused, archived or not-joined clients", bad.map((n) => `${n.n} (${n.st}) ${n.kind}`).join("; "));
  const restDay = today.filter((n) => n.kind === "session_morning" && !n.td.includes(5));
  check(!restDay.length, "high", WHEN, "No session reminder on a rest day", restDay.map((n) => n.n).join(", "));
  const keys = notes.map((n) => n.dedupe_key);
  check(new Set(keys).size === keys.length, "high", WHEN, "Every reminder has its own dedupe key (no doubles)", "");
  const health = notes.filter((n) => /\d+(\.\d+)?\s?(kg|kcal|lbs?|hours? sleep|%)|\b(body ?fat|bmi|your weight)\b/i.test(`${n.title} ${n.body}`));
  check(!health.length, "medium", WHEN, "No health data in any reminder's words", health.map((n) => `${n.kind}: ${n.title} / ${n.body}`).slice(0, 5).join(" | "));
  const late = (state.ticks ?? []).filter((t) => ["06:30", "07:00", "21:45", "23:00"].includes(t.hhmm) && t.written > 0);
  check(!late.length, "high", WHEN, "Ticks in quiet hours wrote nothing", JSON.stringify(late));
  // counts
  const nut = await q(`select c.preferred_name n, l.day::text, l.kcal, s.k from nutrition_log l join client c on c.id = l.client_id
                         join (select client_id, day, sum(kcal)::int k from nutrition_entry group by 1, 2) s on s.client_id = l.client_id and s.day = l.day where l.kcal <> s.k`);
  check(!nut.length, "high", WHEN, "nutrition_log equals the sum of entries for every client-day", JSON.stringify(nut.slice(0, 5)));
  const dupSets = await q("select session_id, exercise_id, position, count(*) from logged_set group by 1, 2, 3 having count(*) > 1 limit 5");
  check(!dupSets.length, "high", WHEN, "No doubled logged sets", JSON.stringify(dupSets));
  const offPlan = await q("select count(*)::int n from workout_session where lower(title_snapshot) like '%spin%'");
  check(offPlan[0].n === 0, "high", WHEN, "The spin class never became a planned session", "");
  const dupWins = await q("select client_id, source_key, count(*) from team_win group by 1, 2 having count(*) > 1");
  check(!dupWins.length, "high", WHEN, "No win posted twice", JSON.stringify(dupWins));

  // Rhys's view of a client matches their logs
  const rp = await rhysPage("rhys-checks");
  for (const first of ["Gareth", "Nadia", "Rosa"]) {
    const c = client(first);
    await step(rp, WHEN, `Rhys's page for ${first}`, async () => {
      const t = Date.now();
      await rp.goto(`/rhys/clients/${c.id}`);
      const ms = Date.now() - t;
      const food = await textOf(rp.getByTestId("food-so-far"));
      const dbFood = (await q("select count(*)::int n, coalesce(sum(kcal),0)::int k from nutrition_entry where client_id = $1 and day = $2", [c.id, DAY]))[0];
      if (dbFood.n) check(food.includes(`${dbFood.n} entr`), "medium", WHEN, `Rhys's page shows ${first}'s ${dbFood.n} food entries today`, food);
      const log = await textOf(rp.getByRole("region", { name: /Training log/i }));
      const offTxt = await textOf(rp.getByRole("region", { name: "Off plan" }));
      if (first === "Rosa") check(/spin/i.test(offTxt) && !/spin/i.test(log), "medium", WHEN, "Rosa's spin class shows under Off plan, not in her training log", `off plan: ${offTxt.slice(0, 100)} | log has spin: ${/spin/i.test(log)}`);
      console.log(`  ${first}'s page ${ms}ms`);
    });
  }

  // privacy: what each client's screens contain
  const others = (me) => state.clients.filter((c) => c.first !== me.first).flatMap((c) => [c.name, c.email]);
  for (const first of ["Owen", "Tara", "Kai", "Leah"]) {
    const c = client(first);
    const p = await ctx(c.token, true, `privacy-${first}`);
    for (const url of ["/app", "/app/team", "/app/book", "/app/train", "/app/check-in", "/app/proof", "/app/food"]) {
      await step(p, WHEN, `privacy ${first} ${url}`, async () => {
        await p.goto(url);
        await p.waitForTimeout(500);
        const html = await p.content();
        const leak = others(c).filter((s) => html.includes(s));
        check(!leak.length, "high", WHEN, `${first}'s ${url} contains no other client's name or email`, leak.slice(0, 5).join(", "));
      });
    }
    // and other people's photos stay shut
    const theirs = (await q("select id from media where owner_client_id <> $1 and checkin_id is not null limit 1", [c.id]))[0];
    if (theirs) {
      const r = await api(c.token, "GET", `/api/media/${theirs.id}`);
      check(r.status === 404 || r.status === 403, "high", WHEN, `${first} can't open another client's check-in photo (HTTP ${r.status})`, "");
    }
    await p.context().close();
  }
  // paused/archived clients sign in: what do they get?
  const dev = client("Dev");
  if (dev?.token) {
    const r = await fetch(`${BASE}/app`, { headers: { cookie: `rdh_s=${dev.token}` }, redirect: "manual" });
    state.archivedApp = `${r.status} ${r.headers.get("location")}`;
    console.log(`  archived Dev /app -> ${state.archivedApp}`);
  }

  // XP/levels: a client's level from the app vs a re-read
  const op = await ctx(client("Owen").token, true, "owen-xp");
  await step(op, WHEN, "Owen's level is stable across reloads", async () => {
    await op.goto("/app");
    const a = await textOf(op.getByRole("region", { name: "Progress" }));
    await op.reload();
    const b = await textOf(op.getByRole("region", { name: "Progress" }));
    const lv = (t) => t.replace(/\d+ NEW BADGES?/i, "").replace(/\s+/g, " ");
    check(lv(a) === lv(b), "medium", WHEN, "Progress/level reads the same on reload (worked out from logs)", `${a} vs ${b}`);
  });
  await op.context().close();
  await rp.context().close();
  save();
}

const PHASES = { day: phaseDay, checks: phaseChecks, setup: phaseSetup, tiers: phaseTiers, business: phaseBusiness, join: phaseJoin, backfill: phaseBackfill };
async function main() {
  const want = process.argv.slice(2);
  const list = want.length ? want : Object.keys(PHASES);
  try {
    for (const ph of list) {
      if (!PHASES[ph]) throw new Error(`unknown phase ${ph}`);
      await PHASES[ph]();
    }
  } finally {
    if (consoleErrors.length) writeFileSync(path.join(OUT, `console-errors-${list.join("+")}.json`), JSON.stringify(consoleErrors, null, 2));
    if (serverErrors.length) writeFileSync(path.join(OUT, `server-errors-${list.join("+")}.json`), JSON.stringify(serverErrors, null, 2));
    console.log(`\n${passes.length} passed, ${findings.length} findings, ${consoleErrors.length} console errors, ${serverErrors.length} 5xx`);
    await browser?.close();
    await db.end();
  }
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
