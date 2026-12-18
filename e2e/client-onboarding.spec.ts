import { expect, test } from "@playwright/test";
import { allowNotifications, clearLocal } from "./helpers";

test.beforeEach(async ({ page }) => {
  await allowNotifications(page);
  await clearLocal(page, "/client/start");
  await page.evaluate(() => localStorage.clear());
});

test("landscape tour keeps the spotlight and actions clear with enlarged text", async ({ page }) => {
  await page.setViewportSize({ width: 568, height: 320 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/client?tour=replay");
  const ring = page.locator(".tour-ring");
  await expect(ring).toHaveAttribute("data-highlight", "today");
  await page.addStyleTag({ content: `
    .tour-b { font-size: 22px !important }
    .tour-t { font-size: 30px !important }
    .tour-go button { font-size: 21px !important }
  ` });
  const card = page.locator(".tour-card");
  const total = Number((await card.locator(".tour-n").innerText()).split(" of ")[1]);
  for (let step = 1; step <= total; step++) {
    await expect(card.locator(".tour-n")).toHaveText(`${step} of ${total}`);
    await expect.poll(() => card.evaluate(el => {
      const box = el.getBoundingClientRect();
      const target = document.querySelector(".tour-ring")?.getBoundingClientRect();
      const actions = el.querySelector(".tour-go")!.getBoundingClientRect();
      return !!target && (box.bottom <= target.top || box.top >= target.bottom)
        && box.top >= 0 && box.bottom <= innerHeight && actions.bottom <= box.bottom
        && el.scrollWidth <= el.clientWidth && el.contains(document.activeElement);
    })).toBe(true);
    if (step < total) await page.keyboard.press("ArrowRight");
  }
  await page.keyboard.press("Escape");
  await expect(card).toBeHidden();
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
  const total = Number((await tour.locator(".tour-n").innerText()).split(" of ")[1]);
  expect(total).toBeGreaterThanOrEqual(8);
  for (let i = 1; i < total; i++) await tour.getByRole("button", { name: "Next" }).click();
  await expect(tour).toContainText(`${total} of ${total}`);
  await expect(tour).toContainText("news and files from Rhys");
  await tour.getByRole("button", { name: "Done" }).click();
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

test("spotlights teach workout and habit taps without activating the controls", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto("/client/more");
  await page.getByRole("link", { name: /Show me round again/ }).click();
  const ring = page.locator(".tour-ring");
  await expect(ring).toHaveAttribute("data-highlight", "today");
  await ring.click();
  await expect(ring).toHaveAttribute("data-highlight", "start");
  await ring.click();
  await expect(ring).toHaveAttribute("data-highlight", "tab-train");
  await ring.click();
  await expect(ring).toHaveAttribute("data-highlight", "habits");
  const habit = page.locator(".habits .habit").first();
  const before = await habit.getAttribute("aria-pressed");
  await ring.click();
  await expect(habit).toHaveAttribute("aria-pressed", before!);
  await expect(page).toHaveURL(/\/client\?tour=replay$/);
  await page.keyboard.press("ArrowLeft");
  await expect(ring).toHaveAttribute("data-highlight", "habits");
  await page.keyboard.press("Escape");
  await expect(ring).toHaveCount(0);
  await expect(page).toHaveURL(/\/client$/);
  await expect(page.getByRole("link", { name: "Start here: 0 of 7 done" })).toBeVisible();
});

test("skipping the tour or a step is fine, and it can be picked up later", async ({ page }) => {
  await page.goto("/client?tour=1");
  await page.getByRole("dialog", { name: "Tour of the app" }).getByRole("button", { name: "Skip", exact: true }).click();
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
