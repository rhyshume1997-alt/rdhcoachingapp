import { expect, test } from "@playwright/test";

test("device preview is explicit, private and isolated from real phone data", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.addInitScript(() => {
    Object.assign(window, { rdhSteps: { postMessage() { document.body.dataset.requested = "yes"; } } });
  });
  await page.goto("/client/more");
  await page.getByText("Connected devices").click();
  await page.getByText("Garmin", { exact: true }).click();
  await expect(page.getByText(/In Garmin Connect/)).toBeVisible();
  await page.getByRole("button", { name: "Try sample sync" }).click();
  await expect(page.getByText("10,482 steps")).toBeVisible();
  await expect(page.getByRole("button", { name: "Use total" })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.locator("body")).not.toHaveAttribute("data-requested", "yes");
  await page.getByRole("button", { name: "Discard" }).click();
  await expect(page.getByText("10,482 steps")).toHaveCount(0);
});

test("preview and discard leave habits alone, repeated imports replace the daily total", async ({ page }) => {
  await page.goto("/client");
  const steps = page.locator(".habit").filter({ hasText: "Steps" });
  await expect(steps).toBeVisible();
  const before = await steps.innerText();
  await page.getByText("Import steps").click();
  const read = page.getByRole("button", { name: "Try sample sync" });
  await read.click();
  await page.getByRole("button", { name: "Discard" }).click();
  expect(await steps.innerText()).toBe(before);
  for (let i = 0; i < 2; i++) {
    await read.click();
    await page.getByRole("button", { name: "Use total" }).click();
    await expect(steps).toContainText("10.5k / 10k");
  }
});
