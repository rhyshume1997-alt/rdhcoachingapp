import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.goto("/coach/onboarding");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
});

test("Rhys adds a Loom and a note; the client's first step plays it", async ({ page }) => {
  const detail = page.getByRole("region", { name: "Jamie's onboarding" });
  const video = detail.getByLabel("Loom, YouTube or Vimeo link");
  await video.fill("http://www.loom.com/share/abc");
  await expect(detail).toContainText("It needs to start with https://");
  await video.fill("https://www.loom.com/share/0123456789abcdef0123456789abcdef");
  await expect(detail).toContainText("Loom video. It plays on their first step after your general one");
  await detail.getByLabel("A line from you, shown with it").fill("Jamie, glad you're here.");
  await page.goto("/client/start");
  await expect(page.getByText("Jamie, glad you're here.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Play Rhys's video for you demo" })).toContainText("Loads from Loom when you tap");
});

test("a new invite link replaces the old one, which stops working", async ({ page }) => {
  const detail = page.getByRole("region", { name: "Jamie's onboarding" });
  const old = (await detail.getByLabel("Invite link").textContent())!;
  await detail.getByRole("button", { name: /Make a new link/ }).click();
  const fresh = (await detail.getByLabel("Invite link").textContent())!;
  expect(fresh).not.toBe(old);
  expect(fresh).toMatch(/\/join\/[a-z2-9]{12}$/);
  await page.goto(new URL(old).pathname);
  await expect(page.getByRole("heading", { name: "That link's no good." })).toBeVisible();
  await page.goto(new URL(fresh).pathname);
  await expect(page.getByRole("heading", { name: "Welcome to RDH, Jamie." })).toBeVisible();
});

test("Rhys switches a step off and adds one; the client sees the change", async ({ page }) => {
  await page.getByRole("tab", { name: "Steps for everyone" }).click();
  await page.getByLabel('Use "Log a practice set"').uncheck();
  await page.getByRole("button", { name: "+ Add your own step" }).click();
  const titles = page.getByLabel("Step title");
  await titles.last().fill("Book your first call");
  await page.getByLabel(/What it says/).last().fill("Pick a time that suits you. Fifteen minutes, just to say hello.");
  await page.goto("/client/start");
  await expect(page.getByText("0 of 7")).toBeVisible();
  await expect(page.getByText("Log a practice set")).toHaveCount(0);
  await page.getByRole("button", { name: /Book your first call/ }).click();
  await expect(page.getByText("Pick a time that suits you.")).toBeVisible();
});

test("progress shows per client", async ({ page }) => {
  await page.getByRole("button", { name: /Lewis Grant/ }).click();
  const d = page.getByRole("region", { name: "Lewis's onboarding" });
  await expect(d).toContainText("4 of 7 steps");
  await expect(d).toContainText("Done 21 Nov");
  await expect(page.getByRole("button", { name: /Aileen McKay/ })).toContainText("Invited, not joined");
});
