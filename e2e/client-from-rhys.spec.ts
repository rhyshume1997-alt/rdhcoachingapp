import { expect, test } from "@playwright/test";
import { clearLocal } from "./helpers";

test.beforeEach(async ({ page }) => {
  await clearLocal(page, "/client/coach");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
});

test("files open as a PDF in the phone's viewer", async ({ page, context }) => {
  const files = page.getByRole("region", { name: "Files" });
  await expect(files).toContainText("Hotel gym and travel sessions");
  // The Prep only: Jamie's on The Standard
  await expect(files).not.toContainText("Peak week notes");
  const [popup] = await Promise.all([context.waitForEvent("page"), files.getByRole("button", { name: "Open Hotel gym and travel sessions" }).click()]);
  // headless Chromium has no PDF viewer, so the PDF arrives as a download in the new tab
  const download = await popup.waitForEvent("download");
  expect(download.url()).toMatch(/^blob:/);
  const head = await new Promise<Buffer>(async (res) => { const s = await download.createReadStream(); const parts: Buffer[] = []; s.on("data", (c: Buffer) => parts.push(c)); s.on("end", () => res(Buffer.concat(parts))); });
  expect(head.subarray(0, 5).toString()).toBe("%PDF-");
});

test("More reaches From Rhys, and the dot clears once read", async ({ page }) => {
  await page.goto("/client");
  await expect(page.getByRole("link", { name: /From Rhys, \d+ new/ })).toBeVisible();
  await page.getByRole("link", { name: "More", exact: true }).click();
  await page.getByRole("link", { name: /^From Rhys/ }).click();
  await expect(page.getByRole("heading", { name: "From Rhys" })).toBeVisible();
  for (const t of ["Christmas and New Year", "Couple of new check-in questions", "Eating out guide"]) {
    await page.getByRole("button", { name: new RegExp(t) }).click();
  }
  await page.goto("/client");
  await expect(page.getByRole("link", { name: "From Rhys", exact: true })).toBeVisible();
  await expect(page.locator(".ann-card")).toHaveCount(0);
});

test("progress shows lifts then and now, Rhys's targets and the next milestone", async ({ page }) => {
  await page.goto("/client/progress");
  await expect(page.getByRole("heading", { name: "Since you started" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Strength" })).toContainText("105kg × 8 in Sept 2025 · 140kg × 8 now");
  await expect(page.getByRole("region", { name: "Rhys's targets" })).toContainText("Best so far 80kg × 7 · 5kg to go");
  await expect(page.getByRole("region", { name: "Next milestone" })).toContainText("100 sessions with RDH");
  await expect(page.getByRole("region", { name: "Next milestone" })).toContainText("Rest days never count against you.");
});
