// Captures the screens a reviewer needs (2x), and fails loudly on console errors.
// Usage: BASE=http://localhost:3100 node scripts/review-shots.mjs docs/screens
import { chromium } from "playwright";
import fs from "node:fs";
const out = process.argv[2] ?? "docs/screens";
const base = process.env.BASE ?? "http://localhost:3100";
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch();
const errs = [];
const watch = (p) => { p.on("pageerror", (e) => errs.push(e.message)); p.on("console", (m) => m.type() === "error" && errs.push(m.text())); };
const shot = (p, n) => p.screenshot({ path: `${out}/${n}.png` });

// client
const mctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
const p = await mctx.newPage(); watch(p);
for (const [st, n] of [["", "01-client-home"], ["rest", "02-client-home-rest-day"], ["behind", "03-client-home-behind"]]) {
  await p.goto(`${base}/client${st ? "?state=" + st : ""}`, { waitUntil: "networkidle" }); await p.waitForTimeout(900); await shot(p, n);
}
await p.goto(`${base}/client/workout`, { waitUntil: "networkidle" });
await p.evaluate(async () => { const dbs = await indexedDB.databases(); sessionStorage.clear(); for (const d of dbs) indexedDB.deleteDatabase(d.name); });
await p.reload({ waitUntil: "networkidle" }); await p.waitForTimeout(1000);
await shot(p, "04-workout-start");
const log = p.locator(".log-btn");
await log.click(); await p.waitForTimeout(250); await log.click(); await p.waitForTimeout(500);
await shot(p, "05-workout-rest-timer");
await p.locator(".set.next .cell").nth(1).click(); await p.waitForTimeout(450);
await shot(p, "06-workout-keypad");
await p.locator(".key").filter({ hasText: /^Done$/ }).click(); await p.waitForTimeout(300);
await log.click(); await p.waitForTimeout(450);
await shot(p, "07-workout-personal-record");
await p.goto(`${base}/client/workout/complete`, { waitUntil: "networkidle" }); await p.waitForTimeout(4500);
await shot(p, "08-workout-complete");
await p.screenshot({ path: `${out}/09-workout-complete-full.png`, fullPage: true });
await mctx.close();

// coach
const dctx = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
const c = await dctx.newPage(); watch(c);
await c.goto(`${base}/coach`, { waitUntil: "networkidle" }); await c.waitForTimeout(1200);
await shot(c, "10-coach-workspace");
await c.keyboard.press("j"); await c.waitForTimeout(200);
const minus = c.getByLabel("Training day carbs").getByRole("button", { name: "Carbs minus 5 grams" });
await minus.click(); await minus.click(); await c.waitForTimeout(700);
await shot(c, "11-coach-macro-change");
await c.keyboard.press("Control+k"); await c.keyboard.type("pri"); await c.waitForTimeout(300);
await shot(c, "12-coach-command-palette");
await dctx.close(); await b.close();
console.log(errs.length ? "CONSOLE ERRORS:\n" + errs.join("\n") : "no console errors");
