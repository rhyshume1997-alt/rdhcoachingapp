import { expect, test } from "@playwright/test";
import { clearLocal } from "./helpers";

test.beforeEach(async ({ page }) => {
  await clearLocal(page, "/coach/setup");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.getByRole("heading", { name: "Questions & habits" })).toBeVisible();
});

test("Rhys adds a question, publishes, and a Level 2 client gets it", async ({ page }) => {
  await page.getByRole("tab", { name: /Level 2/ }).click();
  await page.getByRole("button", { name: "+ Written" }).first().click();
  await page.getByPlaceholder("What do you want to ask?").fill("How was the new split?");

  // the client still gets the old version until it's published
  await expect(page.getByText(/Not published/)).toBeVisible();
  await page.getByRole("button", { name: /Publish to \d+ clients?/ }).click();
  const modal = page.getByRole("dialog", { name: "Publish changes" });
  await expect(modal).toContainText("How was the new split?");
  await modal.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByText(/Live for \d+ clients · v5/)).toBeVisible();

  await page.goto("/client/check-in");
  await expect(page.getByText("How was the new split?")).toBeVisible();
});

test("a draft never reaches the client", async ({ page }) => {
  await page.getByRole("tab", { name: /Level 2/ }).click();
  await page.getByRole("button", { name: "+ Written" }).first().click();
  await page.getByPlaceholder("What do you want to ask?").fill("Draft only question");
  await page.goto("/client/check-in");
  await expect(page.getByText("Best thing about this week?")).toBeVisible();
  await expect(page.getByText("Draft only question")).toHaveCount(0);
});

test("moving a client to another tier changes their habits", async ({ page }) => {
  await page.goto("/client");
  const habits = page.getByRole("region", { name: "Daily habits" });
  await expect(habits).toContainText("Creatine");
  await expect(habits).not.toContainText("Water");

  await page.goto("/coach/setup");
  await page.getByRole("tab", { name: /Level 2/ }).click();
  await page.getByLabel("Move Jamie Reid to another tier").selectOption({ label: "Move to Level 1" });
  await page.goto("/client");
  await expect(habits).toContainText("Water");
  await expect(habits).not.toContainText("Creatine");
});

test("habit changes publish the same way", async ({ page }) => {
  await page.getByRole("tab", { name: /Level 2/ }).click();
  await page.getByRole("tab", { name: /Daily habits/ }).click();
  await page.getByRole("button", { name: /Add a habit/ }).click();
  await page.getByLabel(/^Habit \d+$/).last().fill("Walk after dinner");
  await page.getByRole("button", { name: /Publish to/ }).click();
  await page.getByRole("dialog", { name: "Publish changes" }).getByRole("button", { name: "Publish", exact: true }).click();
  await page.goto("/client");
  await expect(page.getByRole("region", { name: "Daily habits" })).toContainText("Walk after dinner");
});
