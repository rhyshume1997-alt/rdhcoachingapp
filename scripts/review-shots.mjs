// Captures the screens a reviewer needs (2x), and fails loudly on console errors.
// Usage: BASE=http://localhost:3100 node scripts/review-shots.mjs docs/screens
import { chromium } from "playwright";
import fs from "node:fs";
const out = process.argv[2] ?? "docs/screens";
const theme = process.env.THEME ?? "light"; // light | dark
const only = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
const base = process.env.BASE ?? "http://localhost:3100";
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch();
const errs = [];
const watch = (p) => { p.on("pageerror", (e) => errs.push(e.message)); p.on("console", (m) => m.type() === "error" && errs.push(m.text())); };
const shot = (p, n) => (only && !only.test(n) ? null : p.screenshot({ path: `${out}/${n}-${theme}.png` }));
const themed = async (opts) => { const c = await b.newContext(opts); await c.addInitScript((t) => localStorage.setItem("rdh:theme:v1", t), theme); return c; };

// client
const mctx = await themed({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
const p = await mctx.newPage(); watch(p);
for (const [st, n] of [["", "01-client-home"], ["rest", "02-client-home-rest-day"], ["behind", "03-client-home-behind"]]) {
  await p.goto(`${base}/client${st ? "?state=" + st : ""}`, { waitUntil: "networkidle" }); await p.waitForTimeout(900); await shot(p, n);
}
const wipe = async () => { await p.evaluate(async () => { const dbs = await indexedDB.databases(); sessionStorage.clear(); await Promise.all(dbs.map((d) => new Promise((r) => { const q = indexedDB.deleteDatabase(d.name); q.onsuccess = q.onerror = q.onblocked = () => r(null); }))); }); };

// time available -> adapted session
await p.goto(`${base}/client/workout`, { waitUntil: "networkidle" }); await wipe();
await p.reload({ waitUntil: "networkidle" }); await p.waitForTimeout(900);
await shot(p, "04-workout-time-choice");
await p.getByRole("radio", { name: "35 min", exact: true }).click(); await p.waitForTimeout(700);
await p.locator(".tf-result").scrollIntoViewIfNeeded(); await p.waitForTimeout(300);
await shot(p, "05-workout-time-fit-35");
await p.getByRole("button", { name: /Start workout/ }).click(); await p.waitForTimeout(900);
await p.locator(".tech-hint").first().scrollIntoViewIfNeeded(); await p.evaluate(() => scrollBy(0, -160)); await p.waitForTimeout(400);
await shot(p, "06-workout-adapted");

// full session: cues, tools, logging
await wipe(); await p.reload({ waitUntil: "networkidle" }); await p.waitForTimeout(700);
await p.getByRole("button", { name: /Start workout/ }).click(); await p.waitForTimeout(1000);
await shot(p, "07-workout-start");
const log = p.locator(".log-btn");
await log.click(); await p.waitForTimeout(250); await log.click(); await p.waitForTimeout(500);
await shot(p, "08-workout-rest-timer");
await p.locator(".set.next .cell").nth(1).click(); await p.waitForTimeout(450);
await shot(p, "09-workout-keypad");
await p.locator(".key").filter({ hasText: /^Done$/ }).click(); await p.waitForTimeout(300);
await log.click(); await p.waitForTimeout(450);
await shot(p, "10-workout-personal-record");
await p.waitForTimeout(2500);
await p.getByRole("button", { name: "Calc", exact: true }).nth(1).click(); await p.waitForTimeout(600);
await shot(p, "11-workout-calculator");
await p.locator(".scrim").last().click({ position: { x: 20, y: 40 } }); await p.waitForTimeout(500);
await p.getByRole("button", { name: "Add note" }).first().click(); await p.waitForTimeout(300);
await p.locator(".note-input").fill("Seat 4, pin 3. Narrower grip felt better on the left shoulder."); await p.waitForTimeout(300);
await shot(p, "12-workout-note");
await p.getByRole("button", { name: "Save note" }).click(); await p.waitForTimeout(500);
await p.locator(".ex-tools").first().getByRole("button").first().click(); await p.waitForTimeout(600);
await shot(p, "13-workout-demo-and-cues");
await p.locator(".scrim").last().click({ position: { x: 20, y: 40 } }); await p.waitForTimeout(500);
await p.getByRole("button", { name: "Swap Seated DB Shoulder Press" }).click(); await p.waitForTimeout(600);
await shot(p, "26-workout-swap");
await p.getByRole("dialog", { name: "Swap Seated DB Shoulder Press" }).getByRole("button", { name: /Machine Shoulder Press/ }).click(); await p.waitForTimeout(400);
await p.locator(".ex").nth(1).evaluate((el) => el.scrollIntoView({ block: "start" })); await p.evaluate(() => scrollBy(0, -90)); await p.waitForTimeout(500);
await shot(p, "27-workout-swapped");
await p.goto(`${base}/client/workout/complete`, { waitUntil: "networkidle" }); await p.waitForTimeout(4500);
await shot(p, "14-workout-complete");
if (!only || only.test("15")) await p.screenshot({ path: `${out}/15-workout-complete-full-${theme}.png`, fullPage: true });

// check-in
await p.goto(`${base}/client/check-in`, { waitUntil: "networkidle" }); await wipe();
await p.reload({ waitUntil: "networkidle" }); await p.waitForTimeout(800);
await shot(p, "16-checkin");
for (const g of await p.getByRole("radiogroup").all()) { const r = g.getByRole("radio"); await ((await r.count()) === 10 ? r.nth(6) : r.first()).click(); }
await p.locator("#in-win").fill("Hit all four sessions and kept steps over 8k.");
const png = async (a, c) => Buffer.from(await p.evaluate(([a, c]) => { const k = document.createElement("canvas"); k.width = 900; k.height = 1200; const x = k.getContext("2d"); x.fillStyle = a; x.fillRect(0, 0, 900, 1200); x.fillStyle = c; x.beginPath(); x.ellipse(450, 560, 180, 440, 0, 0, 7); x.fill(); return k.toDataURL("image/png").split(",")[1]; }, [a, c]), "base64");
await p.getByLabel("Add front photo").setInputFiles({ name: "front.png", mimeType: "image/png", buffer: await png("#d9cfc0", "#8d7b67") });
await p.getByLabel("Add side photo").setInputFiles({ name: "side.png", mimeType: "image/png", buffer: await png("#d6cdbf", "#86735f") });
await p.getByLabel("Attach images").setInputFiles({ name: "meal.png", mimeType: "image/png", buffer: await png("#efe6d6", "#c98d5d") });
await p.waitForTimeout(900);
await p.locator(".ci-slots").scrollIntoViewIfNeeded(); await p.evaluate(() => scrollBy(0, 140)); await p.waitForTimeout(300);
await shot(p, "17-checkin-photos");
await p.getByRole("button", { name: /Send to Rhys/ }).click(); await p.waitForTimeout(1400);
await shot(p, "18-checkin-sent");

// from Rhys and progress
await p.evaluate(() => { localStorage.removeItem("rdh:demo:from-rhys:v1"); localStorage.removeItem("rdh:demo:read:v1"); });
await p.goto(`${base}/client/coach?open=a_xmas`, { waitUntil: "networkidle" }); await p.waitForTimeout(800);
await shot(p, "29-client-from-rhys");
await p.goto(`${base}/client/progress`, { waitUntil: "networkidle" }); await p.waitForTimeout(800);
await shot(p, "30-client-progress");
if (!only || only.test("31")) await p.screenshot({ path: `${out}/31-client-progress-full-${theme}.png`, fullPage: true });

// roadmap and food
await p.evaluate(() => { localStorage.removeItem("rdh:demo:roadmaps:v1"); localStorage.removeItem("rdh:demo:meal-plans:v1"); });
await p.goto(`${base}/client/roadmap`, { waitUntil: "networkidle" }); await p.waitForTimeout(800);
await shot(p, "33-client-roadmap");
await p.goto(`${base}/client/food`, { waitUntil: "networkidle" }); await p.waitForTimeout(800);
await shot(p, "34-client-food");
await p.getByRole("button", { name: "Swap Porridge oats, dry" }).click(); await p.waitForTimeout(700);
await shot(p, "35-client-food-swap");

// logins and onboarding
await p.evaluate(() => localStorage.removeItem("rdh:demo:onboarding:v1"));
await p.goto(`${base}/login`, { waitUntil: "networkidle" }); await p.waitForTimeout(800);
await shot(p, "38-login");
await p.goto(`${base}/join/k7m2q9w4xh3p`, { waitUntil: "networkidle" }); await p.waitForTimeout(800);
await shot(p, "39-client-join");
await p.goto(`${base}/client/start`, { waitUntil: "networkidle" }); await p.waitForTimeout(900);
await shot(p, "40-client-start");
await p.goto(`${base}/client?tour=1`, { waitUntil: "networkidle" }); await p.waitForTimeout(1200);
await shot(p, "41-client-tour");
await p.evaluate(() => { localStorage.removeItem("rdh:demo:automations:v1"); localStorage.removeItem("rdh:demo:reminder-prefs:v1"); localStorage.removeItem("rdh:demo:reminders-seen:v1"); });
// headless Chromium always says notifications are blocked; show what a phone shows before it's asked
await p.addInitScript(() => { class N { static get permission() { return "default"; } static async requestPermission() { return "default"; } } Object.defineProperty(window, "Notification", { value: N, configurable: true }); });
await p.goto(`${base}/client/reminders`, { waitUntil: "networkidle" }); await p.waitForTimeout(800);
await shot(p, "44-client-reminders");
await mctx.close();

// coach
const dctx = await themed({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
const c = await dctx.newPage(); watch(c);
await c.goto(`${base}/coach`, { waitUntil: "networkidle" }); await c.waitForTimeout(1200);
await shot(c, "19-coach-workspace");
await c.keyboard.press("j"); await c.waitForTimeout(200);
const minus = c.getByLabel("Training day carbs").getByRole("button", { name: "Carbs minus 5 grams" });
await minus.click(); await minus.click(); await c.waitForTimeout(700);
await shot(c, "20-coach-macro-change");
await c.keyboard.press("Control+k"); await c.keyboard.type("pri"); await c.waitForTimeout(300);
await shot(c, "21-coach-command-palette");
await c.keyboard.press("Escape");
await c.goto(`${base}/coach/setup`, { waitUntil: "networkidle" });
await c.evaluate(() => localStorage.removeItem("rdh:demo:coach-setup:v1")); await c.reload({ waitUntil: "networkidle" });
await c.getByRole("tab", { name: /The Standard/ }).click(); await c.waitForTimeout(600);
await shot(c, "22-coach-setup-checkin");
await c.getByRole("button", { name: "Energy", exact: true }).first().click(); await c.waitForTimeout(500);
await shot(c, "23-coach-setup-question");
await c.getByRole("button", { name: "+ Written" }).first().click();
await c.waitForTimeout(500); await c.getByPlaceholder("What do you want to ask?").first().fill("How was the new split?"); await c.waitForTimeout(300);
await c.getByRole("button", { name: /Publish to/ }).click(); await c.waitForTimeout(600);
await shot(c, "24-coach-setup-publish");
await c.getByRole("button", { name: "Back" }).click();
await c.getByRole("button", { name: "Throw away changes" }).click();
await c.getByRole("tab", { name: /Daily habits/ }).click(); await c.waitForTimeout(600);
await shot(c, "25-coach-setup-habits");
await c.goto(`${base}/coach/library`, { waitUntil: "networkidle" });
await c.evaluate(() => localStorage.removeItem("rdh:demo:swap-rules:v1")); await c.reload({ waitUntil: "networkidle" }); await c.waitForTimeout(600);
await shot(c, "28-coach-exercise-swaps");
await c.goto(`${base}/coach/updates`, { waitUntil: "networkidle" });
await c.evaluate(() => localStorage.removeItem("rdh:demo:from-rhys:v1")); await c.reload({ waitUntil: "networkidle" }); await c.waitForTimeout(600);
await shot(c, "32-coach-announcements");
await c.goto(`${base}/coach/plans`, { waitUntil: "networkidle" });
await c.evaluate(() => { localStorage.removeItem("rdh:demo:roadmaps:v1"); localStorage.removeItem("rdh:demo:meal-plans:v1"); }); await c.reload({ waitUntil: "networkidle" }); await c.waitForTimeout(600);
await shot(c, "36-coach-roadmap");
await c.goto(`${base}/coach/plans?tab=meals`, { waitUntil: "networkidle" }); await c.waitForTimeout(600);
await shot(c, "37-coach-meal-plan");
await c.goto(`${base}/coach/onboarding?client=c1`, { waitUntil: "networkidle" });
await c.evaluate(() => localStorage.removeItem("rdh:demo:onboarding:v1")); await c.reload({ waitUntil: "networkidle" }); await c.waitForTimeout(700);
await shot(c, "42-coach-onboarding");
await c.goto(`${base}/coach/onboarding?tab=steps`, { waitUntil: "networkidle" }); await c.waitForTimeout(700);
await shot(c, "43-coach-onboarding-steps");
await c.goto(`${base}/coach/automations`, { waitUntil: "networkidle" });
await c.evaluate(() => localStorage.removeItem("rdh:demo:automations:v1")); await c.reload({ waitUntil: "networkidle" }); await c.waitForTimeout(700);
await c.getByRole("button", { name: "Edit Check-in day" }).click(); await c.waitForTimeout(300);
await shot(c, "45-coach-automations");
await c.goto(`${base}/coach/automations?tab=you`, { waitUntil: "networkidle" }); await c.waitForTimeout(700);
await shot(c, "46-coach-automations-you");
await c.goto(`${base}/coach/bookings`, { waitUntil: "networkidle" });
await c.evaluate(() => { for (const k of ["booking", "extras", "content", "business"]) localStorage.removeItem(`rdh:demo:${k}:v1`); }); await c.reload({ waitUntil: "networkidle" }); await c.waitForTimeout(700);
await shot(c, "55-coach-bookings");
for (const [u, n] of [["goals", "56-coach-goals-cardio"], ["content", "57-coach-library"], ["business", "58-coach-payments"], ["integrations", "59-coach-connections"]]) {
  await c.goto(`${base}/coach/${u}`, { waitUntil: "networkidle" }); await c.waitForTimeout(700); await shot(c, n);
}

// booking, cardio, goals, library, payments, bring a friend (client)
const m2 = await themed({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
const q = await m2.newPage(); watch(q);
await q.goto(`${base}/client/book`, { waitUntil: "networkidle" }); await q.waitForTimeout(800);
await q.getByRole("button", { name: /, Free$/ }).first().click(); await q.waitForTimeout(400);
await shot(q, "47-client-book");
await q.goto(`${base}/client/cardio`, { waitUntil: "networkidle" }); await q.waitForTimeout(800);
await shot(q, "48-client-cardio");
await q.goto(`${base}/client/goals`, { waitUntil: "networkidle" }); await q.waitForTimeout(800);
await q.getByRole("article", { name: "Hack squat 150kg for 8" }).scrollIntoViewIfNeeded(); await q.waitForTimeout(300);
await shot(q, "49-client-goals");
await q.goto(`${base}/client/progress`, { waitUntil: "networkidle" }); await q.waitForTimeout(800);
await q.getByRole("region", { name: "Rhys's targets" }).scrollIntoViewIfNeeded(); await q.waitForTimeout(300);
await shot(q, "50-client-progress-chart");
await q.goto(`${base}/client/library`, { waitUntil: "networkidle" }); await q.waitForTimeout(800);
await q.getByRole("button", { name: /Eating out without wrecking the week/ }).click(); await q.waitForTimeout(300);
await shot(q, "51-client-library");
await q.goto(`${base}/client/billing`, { waitUntil: "networkidle" }); await q.waitForTimeout(800);
await shot(q, "52-client-payments");
await q.goto(`${base}/client/refer`, { waitUntil: "networkidle" }); await q.waitForTimeout(800);
await shot(q, "53-client-bring-a-friend");
await q.goto(`${base}/client/more`, { waitUntil: "networkidle" }); await q.waitForTimeout(800);
await shot(q, "54-client-more");
await m2.close();
await dctx.close(); await b.close();
console.log(errs.length ? "CONSOLE ERRORS:\n" + errs.join("\n") : "no console errors");
