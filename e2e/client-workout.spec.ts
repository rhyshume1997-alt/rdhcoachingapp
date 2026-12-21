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

test("Today shows saved sets and resumes the same workout on a narrow phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await freshWorkout(page);
  for (const count of [0, 1, 2]) {
    if (count) await page.locator(".log-btn").click();
    await page.getByRole("button", { name: /Back to today/ }).click();
    await expect(page.locator(".ann-card")).toBeVisible();
    const name = ["Resume session", "Resume, 1 set saved", "Resume, 2 sets saved"][count]!;
    const resume = page.getByRole("link", { name, exact: true });
    await expect(resume).toBeInViewport({ ratio: 1 });
    await resume.click();
    await expect(page.locator(".log-btn")).toBeVisible();
    await expect(page.locator(".set.done")).toHaveCount(count);
  }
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
  await page.locator(".key").filter({ hasText: /^1$/ }).tap();
  await page.locator(".key").filter({ hasText: /^2$/ }).tap();
  await page.locator(".key.go").tap();
  await expect(page.locator(".set").first().locator(".cell").nth(1)).toHaveText("12");
  expect(await page.locator("input:focus, textarea:focus").count()).toBe(0);
});

test("keypad keeps decimal weight and reps separate across Next, Escape and reload", async ({ page }) => {
  await freshWorkout(page);
  const cells = page.locator(".set").first().locator(".cell");
  await cells.first().click();
  const keypad = page.getByRole("dialog", { name: "Enter set values" });
  const key = (name: string) => keypad.getByRole("button", { name, exact: true });
  await key("4").tap();
  await key("2").tap();
  await key(".").tap();
  await key("5").press("Enter");
  await key("Next").tap();
  await expect(key("Done")).toBeVisible();
  await expect(key(".")).toBeDisabled();
  await key("9").press("Space");
  await page.keyboard.press("Escape");
  await expect(keypad).toHaveCount(0);
  await page.reload();
  await expect(cells.first()).toHaveText("42.5");
  await expect(cells.nth(1)).toHaveText("9");
});

test("top set at the suggested target registers a personal record", async ({ page }) => {
  await freshWorkout(page);
  const log = page.locator(".log-btn");
  for (let i = 0; i < 3; i++) await log.click(); // two warm-ups then the top set (80 x 8 vs 80 x 7)
  await expect(page.locator(".pr-tag").first()).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Personal record" })).toBeVisible();
  const notice = page.locator('.wk-toast[data-record="pr"]');
  await expect(notice).toContainText("80kg × 8");
  await expect(notice.getByRole("button", {name:"Undo"})).toBeVisible();
  await expect(page.locator('[data-celebration="pr"]')).toHaveCount(0);
  await log.click();
  await expect(page.locator(".set.done")).toHaveCount(4);
});

test("works offline", async ({ page, context }) => {
  await freshWorkout(page);
  await context.setOffline(true);
  await page.locator(".log-btn").click();
  await expect(page.getByText("Offline, still saving on this device")).toBeVisible();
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

for (const [width, height] of [[320, 640], [360, 740], [390, 844], [412, 839]] as const) {
  test(`Start session clears the bottom tabs after Today loads at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/client");
    // Setup and the pinned announcement appear only after local data loads.
    await expect(page.locator(".st-card")).toBeVisible();
    await expect(page.locator(".ann-card")).toBeVisible();
    await expect(page.getByRole("heading", { name: "The Journey" })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const start = page.getByRole("link", { name: "Start session" });
    await expect(start).toBeInViewport({ ratio: 1 });
    const action = await start.boundingBox();
    const nav = await page.getByRole("navigation", { name: "Main" }).boundingBox();
    expect(action!.y + action!.height).toBeLessThanOrEqual(nav!.y - 8);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });
}

test("small phone controls edit the visible set and ignore an accidental second tap", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await freshWorkout(page);
  const dock = page.locator(".dock-next");
  const log = dock.locator(".log-btn");
  await expect(dock.getByRole("button")).toHaveCount(3);
  for (const button of await dock.getByRole("button").all()) {
    await expect(button).toBeInViewport({ ratio: 1 });
    const box = await button.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(56);
    expect(box!.width).toBeGreaterThanOrEqual(130);
  }
  await dock.getByRole("button", { name: /Reps/ }).tap();
  const keypad = page.getByRole("dialog", { name: "Enter set values" });
  await keypad.getByRole("button", { name: "9", exact: true }).tap();
  await keypad.getByRole("button", { name: "Done", exact: true }).tap();
  await expect(log).toHaveAccessibleName(/9 reps/);
  await expect(keypad).toHaveCount(0);
  const box = (await log.boundingBox())!;
  const tap = () => page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await tap();
  await tap();
  await expect(page.locator(".set.done")).toHaveCount(1);
  await expect(log).toBeInViewport({ ratio: 1 });
  await page.getByRole("button", { name: "Undo", exact: true }).tap();
  await expect(page.locator(".set.done")).toHaveCount(0);
  await expect(log).toHaveAccessibleName(/9 reps/);
});
