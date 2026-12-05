import { expect, test } from "@playwright/test";
import { allowNotifications, clearLocal } from "./helpers";

test.beforeEach(async ({ page }) => {
  await allowNotifications(page);
  await clearLocal(page, "/client/start");
  await page.evaluate(() => localStorage.clear());
});

test("the invite link makes the account and lands on Start here; it only works once", async ({ page }) => {
  await page.goto("/join/k7m2q9w4xh3p");
  await expect(page.getByRole("heading", { name: "Welcome to RDH, Jamie." })).toBeVisible();
  await page.getByRole("button", { name: "Set up Face ID or fingerprint" }).click();
  await expect(page).toHaveURL(/\/client\/start$/);
  await expect(page.getByRole("heading", { name: "Hi Jamie." })).toBeVisible();
  await page.goto("/join/k7m2q9w4xh3p");
  await expect(page.getByRole("heading", { name: "Already used." })).toBeVisible();
  await page.goto("/join/nonsense");
  await expect(page.getByRole("heading", { name: "That link's no good." })).toBeVisible();
});

test("Start here walks through every step, with the tour on Today, then says you're set", async ({ page }) => {
  await page.goto("/client");
  await expect(page.getByRole("link", { name: "Start here: 0 of 7 done" })).toBeVisible();
  await page.goto("/client/start");
  await expect(page.getByText("0 of 7")).toBeVisible();
  await expect(page.getByText("Jamie, welcome in.")).toBeVisible();
  await page.getByRole("button", { name: "Watched it" }).click();
  await page.getByLabel("What should we call you?").fill("Jay");
  await page.getByRole("radio", { name: "lb" }).click();
  await page.getByRole("button", { name: "That's me" }).click();
  await expect(page.getByRole("heading", { name: "Hi Jay." })).toBeVisible();
  await page.getByRole("button", { name: "Done it" }).click();
  await page.getByRole("button", { name: "Turn on notifications" }).click();

  await page.getByRole("button", { name: "Start the tour" }).click();
  const tour = page.getByRole("dialog", { name: "Tour of the app" });
  await expect(tour).toContainText("This is today");
  for (let i = 0; i < 7; i++) await tour.getByRole("button", { name: "Next" }).click();
  await expect(tour).toContainText("8 of 8");
  await expect(tour).toContainText("Messages, files and news from Rhys");
  await tour.getByRole("button", { name: "Got it" }).click();
  await expect(page).toHaveURL(/\/client\/start$/);
  await expect(page.getByText("5 of 7")).toBeVisible();

  const done = page.getByRole("button", { name: "Tap Log set first" });
  await expect(done).toBeDisabled();
  await page.getByRole("button", { name: "More weight" }).click();
  await expect(page.getByLabel("Practice set")).toContainText("22.5");
  await page.getByRole("button", { name: "Log set", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Logged.");
  await page.getByRole("button", { name: "Easy. Next" }).click();
  await expect(page.getByText("It's due every Sunday.")).toBeVisible();
  await page.getByRole("button", { name: "Got it" }).click();

  await expect(page.getByRole("heading", { name: "You're set, Jay." })).toBeVisible();
  await page.getByRole("link", { name: "Go to Today" }).click();
  await expect(page.getByRole("link", { name: /Start here/ })).toHaveCount(0);
});

test("skipping the tour or a step is fine, and it can be picked up later", async ({ page }) => {
  await page.goto("/client?tour=1");
  await page.getByRole("dialog", { name: "Tour of the app" }).getByRole("button", { name: "Skip tour" }).click();
  await expect(page).toHaveURL(/\/client\/start$/);
  await expect(page.getByText("Skipped for now")).toBeVisible();
  await expect(page.getByText("0 of 7")).toBeVisible();
});

test("the end of a session always has something true to say, and never about doing more", async ({ page }) => {
  await page.goto("/client/workout/complete");
  await page.mouse.click(200, 300);
  const hl = page.getByRole("region", { name: "What today showed" });
  await expect(hl.getByRole("listitem").first()).toBeVisible();
  await expect(hl).toContainText("Beat last time");
  await expect(hl).toContainText("On course for 85kg × 6");
  await expect(hl).toContainText("since you started");
  await expect(hl).not.toContainText(/volume|bodyweight/i);
});

test("sign in: email link, nothing pretends to be real", async ({ page }) => {
  await page.goto("/login");
  const send = page.getByRole("button", { name: "Email me a sign-in link" });
  await expect(send).toBeDisabled();
  await page.getByLabel("Your email").fill("jamie@example.com");
  await send.click();
  await expect(page.getByRole("heading", { name: "Link sent." })).toBeVisible();
  await expect(page.getByText(/Demo only: there are no real accounts yet/)).toBeVisible();
});
