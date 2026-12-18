import { expect, test } from "@playwright/test";

test("The Journey lets a client revisit phases and browse completed recaps", async ({ page }) => {
  await page.goto("/client");
  const journey = page.getByRole("region", { name: "The Journey" });
  await expect(journey).toContainText("Week 6 of 16");
  await journey.getByText("Previous phase").click();
  await expect(journey).toContainText("Summer maintenance");
  await journey.getByText("Today", { exact: true }).click();
  await expect(journey).toContainText("Growth block 2");
  await journey.getByText("View recap").click();
  const archive = page.getByRole("dialog", { name: "Your Wrapped archive" });
  await expect(archive).toContainText("1 Nov 2026");
  await archive.getByText("Earlier").click();
  await expect(archive).not.toContainText("1 Nov 2026 – 30 Nov 2026");
  for (const kind of ["Year", "Six months", "Month", "Week"]) {
    await archive.getByLabel("Recap type").selectOption(kind);
    await expect(archive.locator("dl dd").first()).toBeVisible();
  }
  await archive.getByLabel("Recap period").selectOption({ label: "Week 1" });
  await expect(archive).toContainText("8 Sept 2025");
  await page.keyboard.press("Escape");
  await expect(archive).toHaveCount(0);
  await expect(journey.getByRole("button", { name: /View recap/ })).toBeFocused();
});

test("Breakfast and lunch have separate headings, calories and swap controls", async ({ page }) => {
  await page.goto("/client/food");
  for (const name of ["Breakfast", "Lunch"]) {
    const meal = page.getByRole("article", { name });
    await expect(meal.getByRole("heading", { name })).toBeVisible();
    await expect(meal.locator(".fd-meal-top")).toContainText("kcal");
    await expect(meal.getByRole("button", { name: /^Swap/ }).first()).toBeVisible();
  }
});
