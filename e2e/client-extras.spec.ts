import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.goto("/client");
  await page.evaluate(() => localStorage.clear());
});

test("booking a free slot confirms it, shows it as yours, and it can be cancelled outside the window", async ({ page }) => {
  await page.goto("/client/book");
  await expect(page.getByRole("heading", { name: "Book with Rhys" })).toBeVisible();
  await page.getByRole("option").filter({ hasText: /free/ }).nth(1).click();
  const free = page.getByRole("button", { name: /, Free$/ }).first();
  const time = (await free.getAttribute("aria-label"))!.split(",")[0]!;
  await free.click();
  await page.getByRole("button", { name: "Book it" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Booked:" })).toBeVisible();
  const mine = page.getByRole("region", { name: "Your bookings" });
  await expect(mine.getByRole("listitem")).toHaveCount(2);
  await expect(page.getByRole("button", { name: `${time}, Yours` })).toBeVisible();
  await mine.getByRole("button", { name: "Cancel" }).last().click();
  await mine.getByRole("button", { name: "Yes, cancel it" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Cancelled" })).toBeVisible();
  await expect(mine.getByRole("listitem")).toHaveCount(1);
});

test("taken slots never say who has them", async ({ page }) => {
  await page.goto("/client/book");
  const taken = page.getByRole("button", { name: /, Taken$/ });
  if (await taken.count()) await expect(taken.first()).not.toContainText(/Hannah|Callum|Priya|Sophie/);
  await expect(page.locator(".bk-slots")).not.toContainText(/Hannah|Callum|Priya|Sophie|Dentist/);
});

test("logging cardio counts toward Rhys's number, never past it, and says so plainly", async ({ page }) => {
  await page.goto("/client/cardio");
  await expect(page.getByText("55 minutes left of the 120 Rhys planned.")).toBeVisible();
  await page.getByRole("radio", { name: "Run" }).click();
  for (let i = 0; i < 6; i++) await page.getByRole("button", { name: "5 minutes more" }).click();
  await page.getByRole("button", { name: "Log it" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Logged. That covers this week's cardio." })).toBeVisible();
  await expect(page.getByText("That's the 120 minutes Rhys planned for this week. You're covered.")).toBeVisible();
  await expect(page.locator("main, .app")).not.toContainText(/amazing|crushing|beast|extra mile/i);
});

test("a goal is mapped from real sets and sent to Rhys", async ({ page }) => {
  await page.goto("/client/goals");
  await expect(page.getByRole("article", { name: "Hack squat 150kg for 8" })).toContainText("of the way there from where you started");
  // the chart waits for a tap, then its line draws in once
  await page.getByRole("article", { name: "Hack squat 150kg for 8" }).getByRole("button", { name: "See the chart" }).click();
  await expect(page.getByRole("img", { name: /Hack squat 150kg for 8: from/ })).toBeVisible();
  await page.getByRole("button", { name: "Add a goal" }).click();
  await page.getByRole("radio", { name: "Something else" }).click();
  await page.getByLabel("In your words").fill("Lose 5kg");
  await page.getByRole("button", { name: "Send to Rhys" }).click();
  await expect(page.getByRole("group", { name: "New goal" }).getByRole("alert")).toContainText("Weight goals are set with Rhys on your roadmap");
  await page.getByRole("radio", { name: "A lift" }).click();
  await expect(page.getByText(/At your rate, about/)).toBeVisible();
  await page.getByRole("button", { name: "Send to Rhys" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Sent to Rhys" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Your goals" }).getByText("With Rhys", { exact: true })).toBeVisible();
});

test("ending coaching is one step, confirmed, and can be undone", async ({ page }) => {
  await page.goto("/client/billing");
  await page.getByRole("button", { name: "Change card or bank details" }).click();
  await expect(page.getByRole("note")).toContainText("no payment account is connected yet");
  await page.getByRole("button", { name: "End my coaching" }).click();
  await page.getByRole("button", { name: "End my coaching" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Notice sent to Rhys" })).toBeVisible();
  await expect(page.getByText("Your coaching ends on 14 December 2026", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Keep my coaching" }).click();
  await expect(page.getByRole("status").filter({ hasText: "You're staying on" })).toBeVisible();
});

test("bring a friend shows the offer and counts, never names", async ({ page }) => {
  await page.goto("/client/refer");
  await expect(page.getByText(/^JAMIE\d{3}$/)).toBeVisible();
  const sofar = page.getByRole("region", { name: "So far" });
  await expect(sofar).toContainText("signed up");
  await expect(sofar).not.toContainText(/Ross|Hannah|Callum/);
});

test("WhatsApp is a plain link with no health details in it", async ({ page }) => {
  await page.goto("/client/message");
  const a = page.getByRole("link", { name: "Message Rhys on WhatsApp" });
  await expect(a).toHaveAttribute("href", /^https:\/\/wa\.me\/447700900123\?text=Hi%20Rhys%2C%20it's%20Jamie\.$/);
});

test("the library only shows what's aimed at Jamie's tier, and exercises show Rhys's cues", async ({ page }) => {
  await page.goto("/client/library");
  await expect(page.getByRole("button", { name: /Bracing, properly/ })).toBeVisible();
  await expect(page.getByText("Peak week, step by step")).toHaveCount(0);
  await page.getByRole("button", { name: /Eating out without wrecking the week/ }).click();
  await expect(page.getByText("Pick a protein first, then build round it.")).toBeVisible();
  await page.goto("/client/exercises");
  await page.getByLabel("Search").fill("hack");
  await page.getByRole("button", { name: /Hack Squat/ }).click();
  await expect(page.getByText("Your best:")).toBeVisible();
});

test("More reaches everything", async ({ page }) => {
  await page.goto("/client");
  await page.getByRole("link", { name: "Jamie Reid: more" }).click();
  for (const name of ["Book a session", "Log cardio", "Your goals", "Library", "Plan & payments", "Bring a friend"]) await expect(page.getByRole("link", { name: new RegExp(name) })).toBeVisible();
});
