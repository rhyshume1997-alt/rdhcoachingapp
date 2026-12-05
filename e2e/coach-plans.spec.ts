import { expect, test } from "@playwright/test";
import { clearLocal } from "./helpers";

test.beforeEach(async ({ page }) => {
  await clearLocal(page, "/coach/plans");
});

test("Rhys sees how Jamie's phase is going, and can hide the weight aim", async ({ page }) => {
  await page.goto("/coach/plans");
  const status = page.getByRole("complementary", { name: "How it's going" });
  await expect(status).toContainText("Growth block 2 · week 6 of 16");
  await expect(status).toContainText("Mostly on track");
  await page.getByLabel("Show Jamie the weight trend aim").uncheck();
  await expect(status).toContainText("(hidden from client)");
  await page.goto("/client/roadmap");
  await expect(page.getByRole("list", { name: "How it's going" })).not.toContainText("Weight trend");
  await expect(page.getByRole("list", { name: "How it's going" })).toContainText("Sessions");
});

test("overlapping phases are flagged", async ({ page }) => {
  await page.goto("/coach/plans");
  await page.getByLabel("Weeks").nth(5).fill("40"); // Mini cut, now running into Growth block 3
  await expect(page.locator("ul[role=alert]")).toContainText("Mini cut runs into Growth block 3.");
});

test("a client with no roadmap can be started", async ({ page }) => {
  await page.goto("/coach/plans?client=c5&tab=roadmap");
  await expect(page.getByText(/No roadmap for/)).toBeVisible();
  await page.getByRole("button", { name: "Start a roadmap" }).click();
  await expect(page.getByLabel("Phase name")).toHaveValue("First phase");
});

test("Rhys changes an amount, publishes, and Jamie sees the new plan", async ({ page }) => {
  await page.goto("/coach/plans?tab=meals");
  await expect(page.getByText(/Live for Jamie · v3/)).toBeVisible();
  await page.getByLabel("Grams").first().fill("100");
  await expect(page.getByText(/Jamie still has v3 until you publish/)).toBeVisible();
  await page.goto("/client/food");
  await expect(page.getByText("90g porridge oats, dry")).toBeVisible();
  await page.goto("/coach/plans?tab=meals");
  await page.getByRole("button", { name: "Publish" }).click();
  const dlg = page.getByRole("dialog", { name: "Publish meal plan" });
  await expect(dlg).toContainText("Publish v4?");
  await dlg.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByText(/Live for Jamie · v4/)).toBeVisible();
  await page.goto("/client/food");
  await expect(page.getByText("100g porridge oats, dry")).toBeVisible();
});

test("a plan with a food at 0g can't be published", async ({ page }) => {
  await page.goto("/coach/plans?tab=meals");
  await page.getByLabel("Grams").first().fill("0");
  await page.getByRole("button", { name: "Publish" }).click();
  const dlg = page.getByRole("dialog", { name: "Publish meal plan" });
  await expect(dlg).toContainText("Sort these first");
  await expect(dlg.getByRole("button", { name: "Publish" })).toBeDisabled();
});

test("a label food that doesn't add up is turned away; one that does joins the list", async ({ page }) => {
  await page.goto("/coach/plans?tab=meals");
  const form = page.getByRole("region", { name: "Add a food from a label" });
  await form.getByLabel("Name").fill("Whey, vanilla");
  await form.getByLabel("Product").fill("Brand X 1kg tub");
  await form.getByLabel("Protein g").fill("78");
  await form.getByLabel("Carbs g").fill("6");
  await form.getByLabel("Fat g").fill("6");
  await form.getByLabel("kcal").fill("39");
  await form.getByRole("button", { name: "Add food" }).click();
  await expect(form.getByRole("alert")).toContainText("kcal don't match");
  await form.getByLabel("kcal").fill("390");
  await form.getByRole("button", { name: "Add food" }).click();
  await expect(form).toContainText("Your label foods: Whey, vanilla");
  await expect(page.getByLabel("Food").first().locator("option", { hasText: "Whey, vanilla (label)" })).toHaveCount(1);
});

test("all six tiers show in the client picker", async ({ page }) => {
  await page.goto("/coach/plans");
  const opts = page.getByLabel("Client").locator("option");
  for (const t of ["The Foundation", "The Standard", "The Performer", "The Athlete", "The Prep", "The Inner Circle"]) {
    await expect(opts.filter({ hasText: t }).first()).toBeAttached();
  }
});
