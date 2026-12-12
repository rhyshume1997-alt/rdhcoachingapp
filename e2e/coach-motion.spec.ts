import { expect, test } from "@playwright/test";

/** Rhys agreeing a goal: the line draws in only on his tap; the client's side is always still. */
test("agreeing a goal draws the two hairlines in on Rhys's tap; the client sees them joined, still", async ({ page }) => {
  await page.goto("/coach/goals");
  await page.getByRole("button", { name: "Agree it" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Agreed" })).toBeVisible();
  await expect(page.locator(".cg-meet .draw-line")).toHaveCount(2);
  await expect(page.locator(".cg-meet .draw-line").first()).toHaveAttribute("data-moment", "play");
  // coming back isn't a tap: no line drawing on load
  await page.reload();
  await expect(page.locator(".cg-meet")).toHaveCount(0);
});

test("with reduced motion the agreed line is just there, and the next tap isn't held up", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/coach/goals");
  await page.getByRole("button", { name: "Agree it" }).click();
  await expect(page.locator(".cg-meet .draw-line").first()).toHaveAttribute("data-moment", "still");
  await expect(page.locator(".cg-meet .draw-line").first()).toBeVisible();
  const box = page.getByLabel("Jamie Reid: planned cardio minutes a week");
  await box.fill("45");
  await expect(box).toHaveValue("45");
});
