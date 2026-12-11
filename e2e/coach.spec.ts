import { expect, test } from "@playwright/test";

test("keyboard navigation and command palette", async ({ page }) => {
  await page.goto("/coach");
  await expect(page.locator(".tr.sel")).toContainText("Callum Fraser");
  // keys only work once the page has hydrated; on a busy machine that can be after first paint
  await expect(async () => {
    if (!(await page.locator(".tr.sel").innerText()).includes("Priya Nair")) await page.keyboard.press("j");
    await expect(page.locator(".tr.sel")).toContainText("Priya Nair", { timeout: 700 });
  }).toPass({ timeout: 10_000 });
  await page.keyboard.press("]");
  await expect(page.locator(".panel h2")).not.toHaveText("Priya Nair");
  await page.keyboard.press("Control+k");
  await page.keyboard.type("sophie");
  await page.keyboard.press("Enter");
  await expect(page.locator(".panel h2")).toHaveText("Sophie Laird");
});

test("macro adjustment shows live calories and a diff before publishing", async ({ page }) => {
  await page.goto("/coach");
  const step = page.getByLabel("Training day carbs").getByRole("button", { name: "Carbs minus 5 grams" });
  await step.click();
  await step.click();
  await expect(page.locator(".diff")).toContainText("300g → 290g C (-40 kcal)");
  await expect(page.locator(".diff")).toContainText("-160 kcal");
  await page.getByRole("button", { name: "Discard" }).click();
  await expect(page.locator(".diff")).toHaveCount(0);
});
