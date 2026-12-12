import { expect, test } from "@playwright/test";
import { clearLocal, freshWorkout } from "./helpers";

/**
 * "Did you know": one checked lifting fact per rest and one on the finish screen, each with a
 * PubMed Source link. The client can switch them off on this phone.
 */

test("a logged set's rest shows a fact with its PubMed source, and the finish screen shows one", async ({ page }) => {
  await freshWorkout(page);
  await page.locator(".log-btn").click();
  const fact = page.locator(".dock .rest").getByRole("complementary", { name: "Did you know" });
  await expect(fact).toBeVisible();
  await expect(fact).toContainText("Did you know");
  const src = fact.getByRole("link", { name: /^Source/ });
  await expect(src).toHaveAttribute("href", /^https:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/\d+\/$/);
  await expect(src).toHaveAttribute("target", "_blank");
  await expect(src).toHaveAttribute("rel", "noopener noreferrer");
  const first = await fact.getAttribute("data-fact");

  // a reload shows the same fact for the same rest
  await page.reload();
  await expect(page.locator(".dock .rest .lf")).toHaveAttribute("data-fact", first!);

  // the rest never gets in the way: the next set logs straight away, with a different fact
  await page.locator(".log-btn").click();
  await expect(page.locator(".set.done")).toHaveCount(2);
  await expect(page.locator(".dock .rest .lf")).toBeVisible();
  await expect(page.locator(".dock .rest .lf")).not.toHaveAttribute("data-fact", first!);

  await clearLocal(page, "/client/workout/complete");
  const end = page.getByRole("complementary", { name: "Did you know" });
  await expect(end).toBeVisible();
  await expect(end).toHaveClass(/lf-paper/);
  await expect(end.getByRole("link", { name: /^Source/ })).toHaveAttribute("href", /^https:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/\d+\/$/);
});

test("switching facts off on More hides them in rests and on the finish screen", async ({ page }) => {
  await page.goto("/client/more");
  const sw = page.getByRole("switch", { name: /Did you know facts/ });
  await expect(sw).toBeChecked();
  await sw.click();
  await expect(sw).not.toBeChecked();

  await freshWorkout(page);
  await page.locator(".log-btn").click();
  await expect(page.locator(".dock .rest")).toBeVisible();
  await expect(page.locator(".dock .lf")).toHaveCount(0);

  await clearLocal(page, "/client/workout/complete");
  await expect(page.getByRole("heading", { name: "Done." })).toBeVisible();
  await expect(page.locator(".lf")).toHaveCount(0);

  // and back on, it's saved on this phone
  await page.goto("/client/more");
  await page.getByRole("switch", { name: /Did you know facts/ }).click();
  await page.goto("/client/workout/complete");
  await expect(page.locator(".lf-paper")).toBeVisible();
});

test("a PB on the finish screen gets a strength fact inside the PB card", async ({ page }) => {
  await clearLocal(page, "/client/workout/complete");
  const prs = page.locator(".cp-prs");
  await expect(prs).toBeVisible();
  const pb = prs.getByRole("complementary", { name: "Why stronger matters" });
  await expect(pb).toBeVisible();
  await expect(pb).toHaveClass(/lf-inpaper/);
  await expect(pb.getByRole("link", { name: /^Source/ })).toHaveAttribute("href", /^https:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/\d+\/$/);
  // and it's never the same fact as the one at the bottom
  const end = page.locator(".lf-paper");
  await expect(end).toBeVisible();
  expect(await pb.getAttribute("data-fact")).not.toBe(await end.getAttribute("data-fact"));
});
