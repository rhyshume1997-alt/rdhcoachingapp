import { expect, test } from "@playwright/test";

test("Cypress & Brass stays dark under either device setting and respects saved colours", async ({ page }) => {
  const cypress = "p-0F1210-191D1A-C9B38C";
  const cherry = "p-290F1C-F5F1ED-FFBF36";
  for (const colorScheme of ["dark", "light"] as const) {
    await page.emulateMedia({ colorScheme });
    const response = await page.goto("/client");
    expect(await response!.text()).toContain('data-accent="' + cypress + '"');
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(page.locator(".session-grip")).toHaveCSS("background-color", "rgb(15, 18, 16)");
    await expect(page.locator(".session-start")).toHaveCSS("background-color", "rgb(201, 179, 140)");
  }
  await page.goto("/client/more");
  await expect(page.locator("#palette-select")).toHaveValue(cypress);
  await page.locator("#palette-select").selectOption({ label: "Midnight Cherry" });
  await page.locator(".pk").getByRole("button", { name: "Save" }).click();
  await expect(page.locator(".pk").getByRole("button", { name: "Saved" })).toBeVisible();
  await page.reload();
  await expect(page.locator("#palette-select")).toHaveValue(cherry);
  await page.evaluate(() => localStorage.setItem("rdh:accent:v1", "blue"));
  await page.reload();
  await expect(page.locator("#palette-select")).toHaveValue("blue");
  await expect(page.locator("html")).toHaveAttribute("data-accent", "blue");
});

test("a template can be customised, saved, restored and cancelled", async ({ page }) => {
  await page.goto("/client/more");
  const picker = page.locator(".pk");
  const choice = picker.getByLabel("Colour template");
  await expect(picker.getByRole("button", { name: "Save" })).toBeDisabled();
  await choice.selectOption({ label: "Forest Ink" });
  await picker.getByLabel("Buttons colour").fill("#FFFFFE");
  await expect(choice).toHaveValue("p-081F1B-075954-FFFFFE");
  await picker.getByRole("button", { name: "Save" }).click();
  await expect(picker.getByRole("button", { name: "Saved" })).toBeVisible();
  await page.reload();
  await expect(choice).toHaveValue("p-081F1B-075954-FFFFFE");
  await expect(picker.locator(".pk-prev-btn")).toHaveCSS("color", "rgb(0, 0, 0)");
  await choice.selectOption({ label: "Atlantic" });
  await picker.getByRole("button", { name: "Cancel" }).click();
  await expect(choice).toHaveValue("p-081F1B-075954-FFFFFE");
  await page.goto("/client");
  await expect(page.locator(".session-grip")).toHaveCSS("background-color", "rgb(255, 255, 254)");
});

test("saved surfaces and button colours paint before the app bundle loads", async ({ page }) => {
  await page.goto("/client/more");
  const picker = page.locator(".pk");
  await picker.getByLabel("Colour template").selectOption({ label: "Forest Ink" });
  await picker.getByLabel("Buttons colour").fill("#FFAA55");
  await picker.getByRole("button", { name: "Save" }).click();
  await expect(picker.getByRole("button", { name: "Saved" })).toBeVisible();

  // Keep the inline bootstrap and styles, but prevent React from correcting a flash.
  await page.route("**/*", route => route.request().resourceType() === "script" ? route.abort() : route.continue());
  for (const colorScheme of ["dark", "light"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.goto("/client");
    await expect(page.locator(".session-grip")).toHaveCSS("background-color", "rgb(255, 170, 85)");
    const bg = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--bg").trim());
    expect(bg).toBe("#081F1B");
  }
});

test("a short drag cancels and a full swipe opens the session", async ({ page }) => {
  await page.goto("/client");
  const start = page.locator(".session-start");
  await expect(page.locator(".st-card")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await start.scrollIntoViewIfNeeded();
  const r = (await start.boundingBox())!;
  for (const distance of [40, r.width - 60]) {
    await page.mouse.move(r.x + 30, r.y + 30);
    await page.mouse.down();
    await page.mouse.move(r.x + 30 + distance, r.y + 30, { steps: 10 });
    await page.mouse.up();
    if (distance === 40) await expect(page).toHaveURL(/\/client$/);
  }
  await expect(page).toHaveURL(/\/client\/workout/);
});
