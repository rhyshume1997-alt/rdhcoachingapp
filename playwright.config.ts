import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  timeout: 45_000,
  use: { baseURL: process.env.BASE ?? "http://localhost:3100", trace: "off" },
  webServer: process.env.BASE ? undefined : { command: "npx next dev -p 3100", url: "http://localhost:3100", reuseExistingServer: true, timeout: 120_000 },
  projects: [
    { name: "mobile", use: { ...devices["Pixel 7"] }, testMatch: /client-[^/]*\.spec\.ts$/ },
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } }, testMatch: /coach[^/]*\.spec\.ts$/ },
    // the live app against a real server and database (see e2e/live.spec.ts)
    { name: "live", use: { baseURL: process.env.LIVE_BASE ?? "http://localhost:3200" }, testMatch: /live\.spec\.ts$/ },
  ],
});
