// Renders prototype screens with Playwright for visual review.
// Usage: node scripts/screens.mjs <outDir> <path>[@mobile|@desktop][,...] [--scale=1|2]
import { chromium } from "playwright";
import fs from "node:fs";

const out = process.argv[2] ?? "screens";
const list = (process.argv[3] ?? "/client@mobile").split(",");
const scale = Number((process.argv.find((a) => a.startsWith("--scale=")) ?? "--scale=1").split("=")[1]);
const base = process.env.BASE ?? "http://localhost:3100";
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
for (const item of list) {
  const [path, mode = "mobile", full] = item.split("@");
  const vp = mode === "desktop" ? { width: 1440, height: 900 } : { width: 390, height: 844 };
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: scale, hasTouch: mode !== "desktop", reducedMotion: process.env.REDUCED ? "reduce" : "no-preference" });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(base + path, { waitUntil: "networkidle" });
  await page.waitForTimeout(Number(process.env.WAIT ?? 1600));
  const name = `${path.replace(/[^a-z0-9]+/gi, "_")}_${mode}`.replace(/^_/, "");
  await page.screenshot({ path: `${out}/${name}.png`, fullPage: full === "full" });
  console.log(name, errors.length ? "ERRORS: " + errors.join(" | ").slice(0, 600) : "ok");
  await ctx.close();
}
await browser.close();
