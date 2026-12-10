// Renders each mascot clip with Remotion to transparent PNG frames, then packs them into one-row
// WebP sprite sheets in ../public/celebrate/<clip>.webp, which the app steps through with a transform.
// A static WebP with alpha plays everywhere the app runs, iOS Safari included, with no video player.
//
//   cd remotion && npm run sprites
//
// Set REMOTION_BROWSER to a Chrome or headless shell to skip Remotion's own download.
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import os from "node:os";

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1"));
// sharp comes from the app (Next already depends on it), so this folder needs nothing extra
const sharp = createRequire(path.join(here, "..", "package.json"))("sharp");

const CLIPS = ["fistPump", "overhead", "badge", "jump", "thumbsUp"];
const SIZE = 224;
const out = path.join(here, "out");
const dest = path.join(here, "..", "public", "celebrate");
mkdirSync(dest, { recursive: true });

const pwShell = path.join(os.homedir(), "AppData/Local/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-win64/chrome-headless-shell.exe");
const browser = process.env.REMOTION_BROWSER ?? (existsSync(pwShell) ? pwShell : null);
const npx = process.platform === "win32" ? "npx.cmd" : "npx";

for (const id of CLIPS) {
  const dir = path.join(out, id);
  rmSync(dir, { recursive: true, force: true });
  const args = ["remotion", "render", "src/index.ts", id, dir, "--sequence", "--image-format=png", "--log=error"];
  if (browser) args.push(`--browser-executable=${browser}`);
  execFileSync(npx, args, { cwd: here, stdio: "inherit", shell: process.platform === "win32" });
  const frames = readdirSync(dir).filter((f) => f.endsWith(".png")).sort();
  const sheet = sharp({ create: { width: SIZE * frames.length, height: SIZE, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite(frames.map((f, i) => ({ input: path.join(dir, f), left: i * SIZE, top: 0 })));
  const file = path.join(dest, `${id}.webp`);
  await sheet.webp({ quality: 72, alphaQuality: 80, effort: 6, smartSubsample: true }).toFile(file);
  console.log(`${id}: ${frames.length} frames, ${(statSync(file).size / 1024).toFixed(1)} KB`);
}
