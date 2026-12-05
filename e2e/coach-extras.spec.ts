import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.goto("/coach");
  await page.evaluate(() => localStorage.clear());
});

test("Rhys greys out a slot and the client sees it as not available", async ({ page }) => {
  await page.goto("/coach/bookings");
  const slot = page.getByRole("gridcell", { name: /Tuesday 8 07:00: free/ });
  await slot.click();
  await expect(page.getByRole("gridcell", { name: /Tuesday 8 07:00: greyed out/ })).toBeVisible();
  await page.goto("/client/book");
  await page.getByRole("option").filter({ hasText: /^Tue8/ }).click();
  await expect(page.getByRole("button", { name: "07:00 to 08:00, Not available" })).toBeDisabled();
});

test("Rhys agrees a client's goal and sets cardio", async ({ page }) => {
  await page.goto("/coach/goals");
  await page.getByLabel("Note to Sophie Laird").fill("Love it");
  await page.getByRole("button", { name: "Agree it" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Agreed" })).toBeVisible();
  await expect(page.getByText("Nothing waiting.")).toBeVisible();
  await expect(page.getByText("Well over plan. Worth a word?")).toBeVisible();
  await page.getByLabel("Jamie Reid: planned cardio minutes a week").fill("60");
  await page.goto("/client/cardio");
  await expect(page.getByText("That's the 60 minutes Rhys planned for this week. You're covered.")).toBeVisible();
});

test("library items are aimed at tiers, and demo links must be https", async ({ page }) => {
  await page.goto("/coach/content");
  await page.getByRole("button", { name: "Add something" }).click();
  await page.getByLabel("Title", { exact: true }).fill("Sleep basics");
  await page.getByLabel("Text (blank line between paragraphs)").fill("Same time to bed, same time up. Phone out of the bedroom. Dark and cool.");
  await page.getByRole("button", { name: "Put it live" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Live in the library." })).toBeVisible();
  await page.goto("/coach/content?tab=demos");
  const input = page.getByLabel("Hack Squat demo link");
  await input.fill("http://youtu.be/abcdefghijk");
  await expect(page.getByText("Paste a full https link.")).toBeVisible();
  await input.fill("https://youtu.be/abcdefghijk");
  await input.blur();
  await expect(page.getByRole("status").filter({ hasText: "Hack Squat: demo saved." })).toBeVisible();
  await page.goto("/client/library");
  await expect(page.getByRole("button", { name: /Sleep basics/ })).toBeVisible();
});

test("payments page only takes Stripe links and shows notices", async ({ page }) => {
  await page.goto("/coach/business");
  await expect(page.getByText(/Synthetic numbers/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Notices" })).toBeVisible();
  await page.getByLabel("The Standard payment link").fill("https://example.com/pay");
  await expect(page.getByText(/Paste a Stripe payment link/).first()).toBeVisible();
  await page.goto("/coach/integrations");
  await expect(page.getByText("WhatsApp Business messages")).toBeVisible();
  await expect(page.getByRole("button", { name: /connect/i })).toHaveCount(0);
});
