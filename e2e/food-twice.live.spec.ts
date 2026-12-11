import { existsSync, readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

/**
 * "Sam adds food twice", on its own so it can be run over and over:
 *   LIVE_BASE=http://localhost:3211 SWEEP_AUTH=$TMP/rdh-sweep-auth.json npx playwright test --project live food-twice --repeat-each=10
 * Uses the sign-ins scripts/qa/seed-sweep.mjs writes (after the live e2e has set Sam's targets).
 * The second, calories-only add used to go missing from the bars when a refresh from the first
 * add landed after it. Every add and undo must show on the bars at once and stay there.
 */
// only when asked for: a sign-in file left over from another database would just fail
const AUTH = process.env.SWEEP_AUTH ?? "";

test("Sam adds food twice, fast; both reach the bars, and undo takes both back off", async ({ browser }) => {
  test.skip(!process.env.LIVE_BASE || !AUTH || !existsSync(AUTH), "needs the live server and scripts/qa/seed-sweep.mjs");
  const auth = JSON.parse(readFileSync(AUTH, "utf8")) as { cookieName: string; tokens: Record<string, string> };
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await ctx.addCookies([{ name: auth.cookieName, value: auth.tokens.sam!, url: process.env.LIVE_BASE! }]);
  const phone = await ctx.newPage();
  await phone.goto("/app/food");
  const meter = (n: string) => phone.locator(`.fb-row[data-nutrient=${n}] .fb-track`);
  const left = async (n: string) => Number(await meter(n).getAttribute("aria-valuenow"));
  const kcal0 = await left("kcal"), protein0 = await left("protein");
  const rows = phone.getByRole("list", { name: "Logged today" }).getByRole("listitem");
  const n0 = await rows.count();

  await phone.getByRole("button", { name: "Add food" }).click();
  const sheet = phone.getByRole("dialog", { name: "Add food" });
  await sheet.getByRole("radio", { name: "Macros" }).click();
  await sheet.getByLabel("Protein (g)").fill("30");
  await sheet.getByLabel("Carbs (g)").fill("50");
  await sheet.getByLabel("Fat (g)").fill("10");
  await sheet.getByRole("button", { name: "Add it" }).click();
  // the button goes green with a past-tense word
  await expect(sheet.getByRole("button", { name: "Added" })).toBeVisible();
  await expect(meter("kcal")).toHaveAttribute("aria-valuenow", String(kcal0 - 410));

  await phone.getByRole("button", { name: "Add food" }).click();
  await sheet.getByRole("radio", { name: "Calories only" }).click();
  await sheet.getByLabel("Calories").fill("250");
  await sheet.getByRole("button", { name: "Add it" }).click();
  await expect(meter("kcal")).toHaveAttribute("aria-valuenow", String(kcal0 - 660));
  await expect(meter("protein")).toHaveAttribute("aria-valuenow", String(protein0 - 30));
  await expect(rows).toHaveCount(n0 + 2);
  // and it sticks once every refresh has landed
  await phone.waitForTimeout(1500);
  await expect(meter("kcal")).toHaveAttribute("aria-valuenow", String(kcal0 - 660));

  // Undo on the toast takes the last one off
  await phone.locator(".toast").last().getByRole("button", { name: "Undo" }).click();
  await expect(meter("kcal")).toHaveAttribute("aria-valuenow", String(kcal0 - 410));
  await phone.getByRole("button", { name: /^Undo 410 kcal/ }).last().click();
  await expect(meter("kcal")).toHaveAttribute("aria-valuenow", String(kcal0));
  await expect(meter("protein")).toHaveAttribute("aria-valuenow", String(protein0));
  await expect.poll(async () => { await phone.reload(); return left("kcal"); }).toBe(kcal0);
  await ctx.close();
});
