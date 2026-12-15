import { defineConfig, devices } from "@playwright/test";

// Match on the file name only: anchor at a path separator of either kind. On Windows the repo path
// contains "coach" and [^/] doesn't stop at backslashes, so /coach[^/]*\.spec\.ts$/ matched every file.
const named = (name: string) => new RegExp(`(?:^|[\\\\/])${name}$`);

export default defineConfig({
  testDir: "e2e",
  timeout: 45_000,
  use: { baseURL: process.env.BASE ?? "http://localhost:3100", trace: "off" },
  webServer: process.env.BASE ? undefined : { command: "npx next dev -p 3100", url: "http://localhost:3100", reuseExistingServer: true, timeout: 120_000 },
  projects: [
    { name: "mobile", use: { ...devices["Pixel 7"] }, testMatch: named("client-[^\\\\/]*\\.spec\\.ts") },
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } }, testMatch: named("coach[^\\\\/]*\\.spec\\.ts") },
    // the live app against a real server and database (see e2e/live.spec.ts)
    { name: "live", use: { baseURL: process.env.LIVE_BASE ?? "http://localhost:3200" }, testMatch: named("[^\\\\/]*live\\.spec\\.ts") },
    // every button on every page, both roles, phone and laptop, light and dark (see e2e/sweep.spec.ts)
    { name: "sweep", testMatch: named("sweep\\.spec\\.ts") },
    // every demo screen at 360, 390 and 430px, light and dark, big text: nothing may scroll sideways (see e2e/layout-audit.spec.ts)
    { name: "layout", testMatch: named("layout-audit\\.spec\\.ts") },
  ],
});
