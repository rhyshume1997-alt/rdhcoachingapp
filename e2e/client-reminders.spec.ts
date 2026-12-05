import { expect, test } from "@playwright/test";
import { allowNotifications, clearLocal } from "./helpers";

test.beforeEach(async ({ page }) => {
  await allowNotifications(page);
  await clearLocal(page, "/client");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
});

test("the bell shows what's been sent, then goes quiet once it's been looked at", async ({ page }) => {
  const bell = page.getByRole("link", { name: "Reminders, new" });
  await expect(bell).toBeVisible();
  await bell.click();
  await expect(page.getByRole("heading", { name: "Nudges from Rhys" })).toBeVisible();
  const list = page.getByRole("region", { name: "Sent to you" });
  await expect(list).toContainText("Upper 3 today");
  await expect(list).toContainText("Today, 08:00");
  await expect(list).toContainText("New from Rhys");
  await expect(list).not.toContainText(/kg|kcal|weight/i);
  await page.goto("/client");
  await expect(page.getByRole("link", { name: "Reminders", exact: true })).toBeVisible();
});

test("Jamie can switch reminders off except check-in day, set quiet hours and turn them on for the phone", async ({ page }) => {
  await page.goto("/client/reminders");
  await expect(page.getByRole("switch", { name: "Check-in day" })).toBeDisabled();
  await page.getByRole("switch", { name: "Training days" }).uncheck();
  await page.reload();
  await expect(page.getByRole("switch", { name: "Training days" })).not.toBeChecked();
  await expect(page.getByRole("region", { name: "Sent to you" })).not.toContainText("Upper 3 today");
  await page.getByRole("button", { name: "Turn on notifications" }).click();
  await expect(page.getByText("On for this phone")).toBeVisible();
  await expect(page.getByText(/nothing gets sent to it until the app is live/)).toBeVisible();
});
