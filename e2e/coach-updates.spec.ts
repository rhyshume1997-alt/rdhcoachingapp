import { expect, test } from "@playwright/test";
import { clearLocal } from "./helpers";

test.beforeEach(async ({ page }) => {
  await clearLocal(page, "/coach/updates");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.getByRole("heading", { name: "Announcements & files" })).toBeVisible();
});

test("an announcement to The Standard reaches Jamie and nobody on The Foundation", async ({ page }) => {
  const compose = page.getByRole("region", { name: "New announcement" });
  // nothing filled in: plain-English problems, nothing sent
  await compose.getByRole("button", { name: /Send to/ }).click();
  await expect(compose.getByRole("alert")).toContainText("Give it a title.");

  await compose.getByRole("radio", { name: "Tiers" }).click();
  await expect(compose.getByRole("button", { name: "Send to 0 clients" })).toBeVisible();
  await compose.getByLabel("The Standard").check();
  await compose.getByLabel("Title").fill("New deload week");
  await compose.getByLabel(/Message/).fill("Next week's a deload. Same sessions, half the sets.");
  await compose.getByLabel(/Pin it/).check();
  await compose.getByRole("button", { name: "Send to 4 clients" }).click();
  await expect(page.getByRole("status")).toHaveText("Sent to 4 clients.");
  await expect(page.getByRole("region", { name: "Sent" })).toContainText("New deload week");

  // Jamie is on The Standard: it's pinned at the top of Today until read
  await page.goto("/client");
  const card = page.getByRole("link", { name: "New from Rhys: New deload week" });
  await expect(card).toBeVisible();
  await card.click();
  await expect(page).toHaveURL(/\/client\/coach\?open=/);
  await expect(page.getByText("Same sessions, half the sets.")).toBeVisible();
  await page.goto("/client");
  await expect(page.getByRole("link", { name: "New from Rhys: New deload week" })).toHaveCount(0);

  // move Jamie to The Foundation and it's gone
  await page.goto("/coach/setup");
  await page.getByRole("tab", { name: /The Standard/ }).click();
  await page.getByLabel("Move Jamie Reid to another tier").selectOption({ label: "Move to The Foundation" });
  await page.goto("/client/coach");
  await expect(page.getByRole("region", { name: "Announcements" })).not.toContainText("New deload week");
});

test("a file that isn't a PDF is turned away, a real one goes up", async ({ page }) => {
  const files = page.getByRole("region", { name: "Files" });
  await files.getByLabel("Choose a PDF").setInputFiles({ name: "plan.pdf", mimeType: "application/pdf", buffer: Buffer.from("this is a word doc really") });
  await expect(files.getByRole("alert")).toContainText("That isn't a PDF.");

  const pdf = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
  await files.getByLabel("Choose a PDF").setInputFiles({ name: "christmas_training-plan.pdf", mimeType: "application/pdf", buffer: pdf });
  await expect(files.getByLabel("Name clients see")).toHaveValue("christmas training plan");
  await files.getByLabel("Name clients see").fill("Christmas training plan");
  await files.getByRole("button", { name: "Add file" }).click();
  await expect(page.getByRole("status")).toContainText("Christmas training plan is up. 12 clients can open it.");

  await page.goto("/client/coach");
  await expect(page.getByRole("region", { name: "Files" })).toContainText("Christmas training plan");
});

test("Rhys edits a suggested win and the client gets it", async ({ page }) => {
  const wins = page.getByRole("complementary", { name: "Wins worth a message" });
  const box = wins.getByLabel("Message to Jamie Reid").first();
  await expect(box).toHaveValue(/That's a PR/);
  await box.fill("140 for 8 on the hack. Told you it was in there.");
  await wins.getByRole("button", { name: "Send", exact: true }).first().click();
  await expect(page.getByRole("status")).toHaveText("Sent to Jamie.");
  // dealt with, so it doesn't come back
  await page.reload();
  await expect(wins.getByLabel("Message to Jamie Reid")).toHaveCount(1);

  await page.goto("/client/coach");
  await expect(page.getByRole("region", { name: "Wins from Rhys" })).toContainText("Told you it was in there.");
  await page.goto("/client/progress");
  await expect(page.getByRole("region", { name: "Latest from Rhys" })).toContainText("Told you it was in there.");
});
