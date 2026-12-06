#!/usr/bin/env node
/**
 * The live app on your own computer, with hot reload: real sign-in, real database, synthetic data.
 *   docker compose -f deploy/local/docker-compose.yml up -d   (once)
 *   npm run dev:live                                           then open http://localhost:3200
 * Runs alongside the demo (npm run dev, port 3000). Override anything with env vars.
 */
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { migrate } from "./migrate.mjs";

const root = join(import.meta.dirname, "..");
const port = process.env.PORT ?? "3200";
const env = {
  ...process.env,
  RDH_MODE: "live",
  DATABASE_URL: process.env.DATABASE_URL ?? "postgresql://rdh_app:local-only-app@127.0.0.1:5434/rdh",
  APP_URL: process.env.APP_URL ?? `http://localhost:${port}`,
  SETUP_TOKEN: process.env.SETUP_TOKEN ?? "local-setup-token",
  MEDIA_DIR: process.env.MEDIA_DIR ?? join(root, ".local-media"),
  // its own build folder, so it can run next to the demo's `npm run dev`
  NEXT_DIST_DIR: process.env.NEXT_DIST_DIR ?? ".next-live",
};
mkdirSync(env.MEDIA_DIR, { recursive: true });

try {
  await migrate(env.DATABASE_URL);
} catch (e) {
  console.error(`\nCouldn't reach the database (${e.message}).\nStart it with: docker compose -f deploy/local/docker-compose.yml up -d\n`);
  process.exit(1);
}
console.log(`\nLive app: ${env.APP_URL}\nFirst time? Go to ${env.APP_URL}/setup and use the setup token "${env.SETUP_TOKEN}".\n`);
const child = spawn(process.execPath, [join(root, "node_modules/next/dist/bin/next"), "dev", "-p", port], { cwd: root, env, stdio: "inherit" });
child.on("exit", (code) => process.exit(code ?? 0));
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => child.kill(sig));
