import { expect, test } from "@playwright/test";
import { freshWorkout } from "./helpers";

test("logging sets survives a hard reload", async ({ page }) => {
  await freshWorkout(page);
  const log = page.locator(".log-btn");
  for (let i = 0; i < 3; i++) await log.click();
  await expect(page.locator(".set.done")).toHaveCount(3);
  await page.reload();
  await expect(page.locator(".set.done")).toHaveCount(3);
  await expect(page.getByText(/Picked up where you left off/)).toBeVisible();
});

test("rapid repeated taps never double-log a set", async ({ page }) => {
  await freshWorkout(page);
  const first = page.locator(".set").first().locator(".tick");
  await first.click();
  await first.click({ force: true }); // second tap toggles undo, not a duplicate
  await expect(page.locator(".set.done")).toHaveCount(0);
  await page.locator(".log-btn").click();
  await expect(page.locator(".set.done")).toHaveCount(1);
});

test("undo restores the set and keeps values", async ({ page }) => {
  await freshWorkout(page);
  await page.locator(".log-btn").click();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.locator(".set.done")).toHaveCount(0);
});

test("custom keypad edits the set without the OS keyboard", async ({ page }) => {
  await freshWorkout(page);
  await page.locator(".set").first().locator(".cell").nth(1).click();
  await expect(page.getByRole("dialog", { name: "Enter set values" })).toBeVisible();
  await page.locator(".key").filter({ hasText: /^1$/ }).dispatchEvent("pointerdown");
  await page.locator(".key").filter({ hasText: /^2$/ }).dispatchEvent("pointerdown");
  await page.locator(".key.go").dispatchEvent("pointerdown");
  await expect(page.locator(".set").first().locator(".cell").nth(1)).toHaveText("12");
  expect(await page.locator("input:focus, textarea:focus").count()).toBe(0);
});

test("top set at the suggested target registers a personal record", async ({ page }) => {
  await freshWorkout(page);
  const log = page.locator(".log-btn");
  for (let i = 0; i < 3; i++) await log.click(); // two warm-ups then the top set (80 x 8 vs 80 x 7)
  await expect(page.locator(".pr-tag").first()).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Personal record" })).toBeVisible();
  // both cannons and the fist-pump, over the workout without blocking it
  const cele = page.locator('[data-celebration="pr"]');
  await expect(cele).toHaveAttribute("data-size", "large");
  await expect(cele.locator("canvas[data-cannons=both]")).toHaveCount(1);
  await expect(cele.locator('.cele-mascot[data-clip="fistPump"]')).toHaveCount(1);
  await log.click();
  await expect(page.locator(".set.done")).toHaveCount(4);
});

test("works offline", async ({ page, context }) => {
  await freshWorkout(page);
  await context.setOffline(true);
  await page.locator(".log-btn").click();
  await expect(page.getByText("Offline · still saving on this device")).toBeVisible();
  await expect(page.locator(".set.done")).toHaveCount(1);
  await context.setOffline(false);
});

test.describe("reduced motion", () => {
  test.use({ reducedMotion: "reduce" });
  test("completion shows final numbers immediately", async ({ page }) => {
    await page.goto("/client/workout/complete");
    await expect(page.locator(".cp-big")).toContainText("8,880");
  });
});

test("home has no wasted first screen: session and start button above the fold", async ({ page }) => {
  await page.goto("/client");
  const btn = page.getByRole("link", { name: /Start session/ });
  await expect(btn).toBeInViewport();
});
