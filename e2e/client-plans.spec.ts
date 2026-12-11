import { expect, test } from "@playwright/test";
import { clearLocal } from "./helpers";

test.beforeEach(async ({ page }) => {
  await clearLocal(page, "/client/roadmap");
});

test("roadmap shows where Jamie is and how each aim is going", async ({ page }) => {
  await page.goto("/client/roadmap");
  await expect(page.getByRole("heading", { name: "Growth block 2" })).toBeVisible();
  await expect(page.getByText("Week 6 of 16")).toBeVisible();
  await expect(page.getByText("Mostly on track")).toBeVisible();
  const aims = page.getByRole("list", { name: "How it's going" });
  await expect(aims.getByRole("listitem").filter({ hasText: "Sessions" })).toContainText("Close");
  await expect(aims.getByRole("listitem").filter({ hasText: "Check-ins" })).toContainText("On track");
  await expect(aims).toContainText("Weight trend");
});

test("Today links to the roadmap and the meal plan", async ({ page }) => {
  await page.goto("/client");
  await page.getByRole("link", { name: "Current phase: see your roadmap" }).click();
  await expect(page).toHaveURL(/\/client\/roadmap$/);
  await page.getByRole("link", { name: "Food", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Your meal plan" })).toBeVisible();
});

test("a food swap keeps the numbers close, survives a reload, and can be undone", async ({ page }) => {
  await page.goto("/client/food");
  await expect(page.getByText("90g porridge oats, dry")).toBeVisible();
  await page.getByRole("button", { name: "Swap Porridge oats, dry" }).click();
  const sheet = page.getByRole("dialog", { name: "Swap Porridge oats, dry" });
  // every option is a carb, with the amount worked out
  await sheet.getByRole("button", { name: /Basmati rice, dry/ }).click();
  await expect(page.getByText("75g basmati rice, dry")).toBeVisible();
  await expect(page.getByText(/1 swap on training days/)).toBeVisible();
  await page.reload();
  await expect(page.getByText("75g basmati rice, dry")).toBeVisible();
  await page.getByRole("button", { name: "Back to Rhys's plan" }).click();
  await page.getByRole("button", { name: "Undo it" }).click();
  await expect(page.getByText("90g porridge oats, dry")).toBeVisible();
  await expect(page.getByText(/swap on training days/)).toHaveCount(0);
});

test("rest day shows its own plan", async ({ page }) => {
  await page.goto("/client/food");
  await page.getByRole("radio", { name: "Rest day" }).click();
  await expect(page.getByLabel("Plan against your numbers")).toContainText("/200g");
});
