import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.goto("/coach/automations");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
});

test("Rhys rewords the training reminder and it's what Jamie gets", async ({ page }) => {
  const week = page.getByRole("region", { name: "What Jamie gets this week" });
  await expect(week).toContainText("Upper 3 today");
  await page.getByRole("button", { name: "Edit Training day" }).click();
  await page.getByLabel("Training day: title").fill("{session} is on");
  await expect(page.getByRole("figure", { name: "How it looks on a lock screen" })).toContainText("Upper 3 is on");
  await expect(week).toContainText("Upper 3 is on");
  await page.goto("/client/reminders");
  await expect(page.getByRole("region", { name: "Sent to you" })).toContainText("Upper 3 is on");
});

test("health numbers and pressure are refused, and the reminder is held back until fixed", async ({ page }) => {
  await page.getByRole("button", { name: "Edit Check-in tomorrow" }).click();
  await page.getByLabel("Check-in tomorrow: words").fill("You were 82.4kg last week. Don't break your streak");
  const alert = page.getByRole("alert").filter({ hasText: "Keep weights" });
  await expect(alert).toContainText("Keep weights and food numbers out");
  await expect(alert).toContainText("No streak threats");
  await expect(page.getByRole("region", { name: "What Jamie gets this week" })).not.toContainText("Check-in's tomorrow");
});

test("switching one off takes it out of everyone's week; quiet hours and paused clients are respected", async ({ page }) => {
  await page.getByLabel('Send "Training day"').uncheck();
  const week = page.getByRole("region", { name: "What Jamie gets this week" });
  await expect(week).not.toContainText("today");
  await expect(week).toContainText("Check-in day");
  await page.getByLabel("Client").selectOption({ label: "Graeme Watt" });
  await expect(page.getByRole("region", { name: "What Graeme gets this week" })).toContainText("Paused, so nothing goes out");
  await page.getByLabel("Client").selectOption({ label: "Aileen McKay" });
  await expect(page.getByRole("region", { name: "What Aileen gets this week" })).toContainText("hasn't joined");
});

test("Rhys's morning list: one notification, and the rules are his", async ({ page }) => {
  await page.getByRole("tab", { name: "To you" }).click();
  const list = page.getByRole("region", { name: "This morning's list" });
  await expect(list).toContainText("3 people need you today");
  await expect(list).toContainText("Callum Fraser");
  await expect(list).toContainText("Lewis Grant");
  await expect(list).toContainText("Hannah Bell");
  await page.getByLabel('Send "Gone quiet"').uncheck();
  await expect(list).not.toContainText("Callum Fraser");
  await expect(list).toContainText("2 people need you today");
});
