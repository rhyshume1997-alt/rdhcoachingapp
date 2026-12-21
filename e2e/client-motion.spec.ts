import { expect, test, type Page } from "@playwright/test";
import { clearLocal, freshWorkout } from "./helpers";

/**
 * The drawn moments (tokens `moment`): each plays once because of the person's own tap, and with
 * reduced motion every one of them shows its still end state. None of them ever sits over a control.
 */

/** Notes whether a selector ever turned up in the page (some moments are gone in a third of a second). */
async function watchFor(page: Page, selector: string) {
  await page.evaluate((sel) => {
    const w = window as unknown as { __seen?: Record<string, boolean> };
    w.__seen ??= {};
    w.__seen[sel] = !!document.querySelector(sel);
    new MutationObserver(() => { if (document.querySelector(sel)) w.__seen![sel] = true; }).observe(document.body, { childList: true, subtree: true });
  }, selector);
}
const seen = (page: Page, selector: string) => page.evaluate((sel) => !!(window as unknown as { __seen?: Record<string, boolean> }).__seen?.[sel], selector);

async function sendCheckIn(page: Page) {
  await clearLocal(page, "/client/check-in");
  await expect(page.getByRole("radiogroup").first()).toBeVisible();
  for (const g of await page.getByRole("radiogroup").all()) {
    const r = g.getByRole("radio");
    await ((await r.count()) === 10 ? r.nth(6) : r.first()).click();
  }
  await page.locator("#in-win").fill("Hit all four sessions");
  await page.getByRole("button", { name: /Send to Rhys/ }).click();
  await expect(page.getByRole("heading", { name: "Sent to Rhys" })).toBeVisible();
}

async function openPlateMaths(page: Page) {
  await freshWorkout(page);
  // the T-bar row is plate loaded, so its calculator shows what goes on each side
  const row = page.locator(".ex").filter({ hasText: "Chest Supported T-Bar Row" }).first();
  await row.scrollIntoViewIfNeeded();
  await row.locator(".ex-more").first().click();
  await page.getByRole("button", { name: "Calculator", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: /load calculator/ });
  await sheet.getByLabel("Load in kg").fill("60");
  await sheet.getByLabel("Reps", { exact: true }).fill("8");
  await sheet.getByLabel("Reps in reserve").fill("1");
  return sheet;
}

test("a PR shows the gain once and keeps the earned flag after reloading", async ({ page }) => {
  await freshWorkout(page);
  const log = page.locator(".log-btn");
  for (let i = 0; i < 3; i++) await log.click();
  await expect(page.locator(".pr-tag").first()).toBeVisible();
  await expect(page.locator(".wk-record")).toContainText("+1 rep");
  await expect(page.locator(".wk-record")).toHaveCount(0, { timeout: 8000 });
  await page.reload();
  await expect(page.locator(".pr-tag").first()).toBeVisible();
  await expect(page.locator(".wk-record")).toHaveCount(0);
});

test("the finish screen: the barbell wipes in, the stamp settles, and the week joins up, once", async ({ page }) => {
  // A fresh browser context enters the finish screen once. A reload is a return visit.
  await page.goto("/client/workout/complete");
  await expect(page.getByRole("heading", { name: "Done." })).toBeVisible();
  await expect(page.locator(".fm-bar")).toHaveAttribute("data-moment", "play");
  await expect(page.locator(".fm-stamp")).toHaveText("Session complete");
  await expect(page.locator(".fm-stamp")).toHaveAttribute("data-moment", "play");
  const week = page.getByRole("region", { name: "Week done" });
  await expect(week).toContainText("5 of 5 planned");
  await expect(week.locator(".fm-day")).toHaveText(["Mon", "Tue", "Thu", "Fri", "Sat"]);
  await expect(week.locator(".fm-join-line")).toHaveAttribute("data-moment", "play");
  // not the demo client's first session, so no "Session 01"
  await expect(page.getByText("Session 01")).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".fm-stamp")).toHaveAttribute("data-moment", "still");
  await expect(page.getByRole("region", { name: "Week done" }).locator(".fm-join-line")).toHaveAttribute("data-moment", "still");
});

test("plate maths: the plates slide onto the sleeve when the calculator opens", async ({ page }) => {
  const sheet = await openPlateMaths(page);
  const plates = sheet.getByRole("region", { name: /^Plate maths for / });
  await expect(plates).toBeVisible();
  expect(await plates.locator(".pm-plate").count()).toBeGreaterThan(0);
  await expect(plates.locator(".pm-sum")).toHaveText(/^[\d.]+( \+ [\d.]+)*kg$/);
});

test("a lift's chart line draws in when it's opened with a tap, never on load", async ({ page }) => {
  await page.goto("/client/progress");
  await expect(page.locator(".gl-chart")).toHaveCount(0);
  await page.getByRole("button", { name: "See the chart" }).first().click();
  await expect(page.locator(".gl-chart .ln")).toHaveAttribute("data-moment", "play");
  await expect(page.getByRole("button", { name: "Hide the chart" })).toHaveAttribute("aria-expanded", "true");
});

test("sending a check-in closes the envelope and presses the seal on; a revisit is still", async ({ page }) => {
  await sendCheckIn(page);
  await expect(page.locator(".ci-env-art")).toHaveAttribute("data-moment", "play");
  await expect(page.locator(".ci-seal")).toHaveAttribute("data-moment", "play");
  await expect(page.getByRole("note").filter({ hasText: /^Sent to Rhys at \d\d:\d\d$/ })).toBeVisible();
  await page.reload();
  await expect(page.locator(".ci-seal")).toHaveAttribute("data-moment", "still");
  await expect(page.getByRole("note").filter({ hasText: /^Sent to Rhys at \d\d:\d\d$/ })).toBeVisible();
});

test.describe("with reduced motion", () => {
  test.beforeEach(async ({ page }) => { await page.emulateMedia({ reducedMotion: "reduce" }); });

  test("the finish screen shows its end state at once, and Done works straight away", async ({ page }) => {
    await clearLocal(page, "/client/workout/complete");
    await expect(page.locator(".fm-stamp")).toHaveAttribute("data-moment", "still");
    await expect(page.locator(".fm-stamp")).toBeVisible();
    await expect(page.locator(".fm-bar")).toHaveAttribute("data-moment", "still");
    await expect(page.getByRole("region", { name: "Week done" }).locator(".fm-join-line")).toHaveAttribute("data-moment", "still");
    // nothing sits over the page: the first tap lands
    await page.getByRole("link", { name: "Done", exact: true }).click();
    await expect(page).toHaveURL(/\/client\?state=done$/);
  });

  test("no chalk, a still chart and seal, and plates already on the bar", async ({ page }) => {
    await freshWorkout(page);
    await watchFor(page, ".pr-tag .chalk");
    for (let i = 0; i < 3; i++) await page.locator(".log-btn").click();
    await expect(page.locator(".pr-tag").first()).toBeVisible();
    await page.waitForTimeout(500);
    expect(await seen(page, ".pr-tag .chalk")).toBe(false);
    // the next set still logs straight away
    await page.locator(".log-btn").click();
    await expect(page.locator(".set.done")).toHaveCount(4);

    const sheet = await openPlateMaths(page);
    await expect(sheet.getByRole("region", { name: /^Plate maths for / }).locator(".pm-plate").first()).toHaveCSS("opacity", "1");

    await page.goto("/client/progress");
    await page.getByRole("button", { name: "See the chart" }).first().click();
    await expect(page.locator(".gl-chart .ln")).toHaveAttribute("data-moment", "still");

    await sendCheckIn(page);
    await expect(page.locator(".ci-seal")).toHaveAttribute("data-moment", "still");
    await expect(page.locator(".ci-seal")).toBeVisible();
    await page.getByRole("link", { name: "Back to today" }).click();
    await expect(page).toHaveURL(/\/client$/);
  });
});
