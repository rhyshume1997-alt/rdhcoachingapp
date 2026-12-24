import { createHmac, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type Browser, type Page } from "@playwright/test";
import pg from "pg";
import { makePng } from "./helpers";

/**
 * The live app end to end, against a real server and Postgres (RDH_MODE=live). Needs an empty
 * database: LIVE_BASE=http://localhost:3200 SETUP_TOKEN=... npx playwright test --project live
 */
const TOKEN = process.env.SETUP_TOKEN ?? "";

function totp(base32: string, step = Math.floor(Date.now() / 30_000)) {
  const alpha = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const ch of base32.replace(/\s/g, "")) bits += alpha.indexOf(ch).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = createHmac("sha1", key).update(msg).digest();
  const o = h[19]! & 15;
  return String(((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000)).padStart(6, "0");
}

test.describe.configure({ mode: "serial" });

let secret = "";
let invite = "";
let rhys: Page;
let phone: Page;

/** a made-up Loom video: the right shape, never fetched (requests to loom.com are blocked below) */
const LOOM_ID = "0123456789abcdef0123456789abcdef";

/**
 * The first-login walkthrough opens by itself on Today on someone's first couple of logins. Tests
 * that aren't about it close it (Esc, as a person would) whenever it turns up; `walk` keeps it, for
 * the tests that check it.
 */
const walkthrough = (p: Page) => p.getByRole("dialog", { name: "Tour of the app" });
const IPHONE_SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const IPHONE_INSTAGRAM = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 357.0.0.25.101 (iPhone15,2; iOS 18_1; en_GB)";
const closeWalkthrough = (p: Page) => p.addLocatorHandler(walkthrough(p), async () => { await p.keyboard.press("Escape"); });
const mobile = async (browser: Browser, { walk = false } = {}) => {
  const p = await (await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true })).newPage();
  if (!walk) await closeWalkthrough(p);
  return p;
};

/** the page's accent fill right now, as #RRGGBB */
const accentOf = (p: Page) => p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--accent").trim().toUpperCase());

test("Rhys sets up the account with an authenticator", async ({ browser }) => {
  test.skip(!process.env.LIVE_BASE || TOKEN.length < 16, "live server not running");
  rhys = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await rhys.goto("/signin");
  await expect(rhys).toHaveURL(/\/setup$/);
  await rhys.getByLabel("Setup token").fill("wrong-token-but-long-enough");
  await rhys.getByLabel("Email").fill("rhys@example.test");
  await rhys.getByLabel(/Password/).fill("correct horse battery");
  await rhys.getByRole("button", { name: "Next" }).click();
  await expect(rhys.locator(".auth-err")).toContainText("setup token");
  await rhys.getByLabel("Setup token").fill(TOKEN);
  await rhys.getByRole("button", { name: "Next" }).click();
  await expect(rhys.getByRole("img", { name: /QR code/ })).toBeVisible();
  secret = (await rhys.locator("code").last().innerText()).trim();
  await rhys.getByLabel("6-digit code").fill(totp(secret));
  await rhys.getByRole("button", { name: "Finish" }).click();
  // once, straight after setup: pick a colour. Rhys picks Rose (his share cards stay RDH blue: see the Proof test)
  await expect(rhys).toHaveURL(/\/rhys\/colour$/);
  await expect(rhys.getByRole("heading", { name: "Pick your colour" })).toBeVisible();
  await rhys.getByRole("radio", { name: /^Rose/ }).click();
  expect(await accentOf(rhys)).toBe("#E6A6BD");
  await rhys.getByRole("button", { name: "Use this" }).click();
  await expect(rhys).toHaveURL(/\/rhys$/);
  // his first login: the walkthrough starts by itself, one thing at a time, the rail's Today first
  const walk = walkthrough(rhys);
  await expect(walk).toContainText("1 of 5");
  await expect(walk).toContainText("Who needs you today");
  await expect(walk.getByRole("button", { name: "Back" })).toHaveCount(0);
  await walk.getByRole("button", { name: "Next" }).click();
  await expect(walk).toContainText("2 of 5");
  await expect(walk).toContainText("Everyone you coach");
  await walk.getByRole("button", { name: "Skip", exact: true }).click();
  await expect(walk).toHaveCount(0);
  await expect(rhys.getByRole("heading", { name: "Today" })).toBeVisible();
  // it's his from the first paint now, and the picker isn't shown again
  await rhys.reload();
  expect(await rhys.locator("html").getAttribute("data-accent")).toBe("rose");
  expect(await accentOf(rhys)).toBe("#E6A6BD");
  await rhys.goto("/rhys/colour");
  await expect(rhys).toHaveURL(/\/rhys$/);
  await expect(rhys.getByText("Nobody needs you right now.")).toBeVisible();
  // skipped: it doesn't come back by itself
  await rhys.waitForTimeout(1000);
  await expect(walkthrough(rhys)).toHaveCount(0);
  // demo screens are shut in live mode
  await rhys.goto("/coach");
  await expect(rhys).toHaveURL(/\/rhys$/);
  // A returning coach on iPhone can find the tour even after skipping it.
  await rhys.setViewportSize({ width: 390, height: 844 });
  for (let pass = 0; pass < 2; pass++) {
    await rhys.locator(".pn-bar").getByRole("button", { name: "More" }).click();
    const more = rhys.getByRole("dialog", { name: "More" });
    await expect(more.getByRole("link", { name: "Appearance & settings" })).toHaveAttribute("href", "/rhys/settings");
    await more.getByRole("link", { name: "Coach tour" }).click();
    for (const target of ["rhys-today", "rhys-clients", "rhys-checkins", "rhys-bookings", "rhys-more"]) {
      await expect(walk.locator(".tour-ring")).toHaveAttribute("data-highlight", target);
      await walk.getByRole("button", { name: target === "rhys-more" ? "Done" : "Next" }).click();
    }
    await expect(walk).toHaveCount(0);
  }
  await rhys.setViewportSize({ width: 1280, height: 900 });
});

test("Rhys adds a client, writes a programme and targets, and makes an invite", async () => {
  test.skip(!rhys);
  await rhys.getByRole("link", { name: "Clients", exact: true }).click();
  await expect(rhys.getByRole("heading", { name: "Clients" })).toBeVisible();
  await rhys.getByRole("link", { name: "Add client" }).click();
  await rhys.getByLabel("First name").fill("Sam");
  await rhys.getByLabel("Email").fill("sam@example.test");
  await rhys.getByRole("button", { name: "Add client" }).click();
  // the redirect renders Sam's page, which can be slow on a loaded machine
  await expect(rhys.getByRole("heading", { name: "Sam" })).toBeVisible({ timeout: 20_000 });

  await rhys.getByRole("link", { name: "Programme", exact: true }).click();
  await rhys.getByRole("button", { name: "+ Add workout" }).click();
  await rhys.getByLabel("Workout name").fill("Upper A");
  for (let i = 0; i < 2; i++) {
    await rhys.getByRole("button", { name: "+ Add exercise" }).click();
    const sel = rhys.getByLabel("Exercise").nth(i);
    const opts = await sel.locator("option").allInnerTexts();
    await sel.selectOption({ label: opts.find((o) => (i === 0 ? /incline barbell press/i : /seated cable row/i).test(o))! });
  }
  await rhys.getByRole("button", { name: "Publish" }).click();
  await expect(rhys.getByText(/Published as v1/)).toBeVisible();

  await rhys.goto(rhys.url().replace(/\/programme$/, ""));
  await rhys.getByRole("button", { name: "Publish targets" }).click();
  await expect(rhys.getByText(/Published\. They'll see them/)).toBeVisible();

  await rhys.getByRole("button", { name: "Make invite link" }).click();
  invite = (await rhys.locator(".lv-copy").innerText()).trim();
  expect(invite).toMatch(/\/invite\/[A-Za-z0-9_-]{43}$/);
});

test("Rhys imports exercises from a spreadsheet; a clip that isn't a video is turned away", async () => {
  test.skip(!rhys);
  const back = rhys.url(); // the next test carries on from Sam's page
  await rhys.goto("/rhys/exercises");
  const csv = "Name,Pattern,Weight counted as,Cues,Demo link\ne.g. Example,legs,total,,\nSpreadsheet squat,legs,total,Sit down | Stand up,\nBad row,chest,total,,\n";
  await rhys.locator('input[type="file"][accept*="csv"]').setInputFiles({ name: "exercises.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  const panel = rhys.getByLabel("Spreadsheet preview");
  await expect(panel).toContainText("1 to add");
  await expect(panel).toContainText(/Pattern "chest"/);
  await panel.getByRole("button", { name: "Save 1 exercise" }).click();
  await expect(rhys.getByText("Done. 1 added, 0 updated.")).toBeVisible();

  await rhys.getByRole("button", { name: "Edit Spreadsheet squat" }).click();
  await rhys.locator('input[type="file"][accept="video/*"]').setInputFiles({ name: "clip.mp4", mimeType: "video/mp4", buffer: Buffer.from("this is not really a video at all") });
  await expect(rhys.getByText(/isn't a video we can take/)).toBeVisible();
  await rhys.goto(back);
});

test("Sam joins, trains, and the session reaches Rhys", async ({ browser }) => {
  test.skip(!invite);
  phone = await mobile(browser, { walk: true });
  // opened from Instagram on an iPhone: told to open it in Safari first, and looking doesn't spend the link
  const insta = await (await browser.newContext({ userAgent: IPHONE_INSTAGRAM, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
  await insta.goto(new URL(invite).pathname);
  await expect(insta.getByText(/inside Instagram, which can't add apps/)).toBeVisible();
  await expect(insta.getByRole("button", { name: "Copy the link" })).toBeVisible();
  // the Open in Safari button only appears on https (the real site), never for a plain http page
  if (insta.url().startsWith("https:")) expect(await insta.getByRole("link", { name: "Open in Safari" }).getAttribute("href")).toBe(`x-safari-${insta.url()}`);
  else await expect(insta.getByRole("link", { name: "Open in Safari" })).toHaveCount(0);
  await insta.context().close();
  await phone.goto(new URL(invite).pathname);
  await expect(phone.getByRole("heading", { name: "Hi Sam." })).toBeVisible();
  await expect(phone.getByText(/can't add apps/)).toHaveCount(0);
  await phone.getByRole("button", { name: "Join" }).click();
  await expect(phone).toHaveURL(/\/app\/welcome$/);
  // the link is spent
  const other = await mobile(browser);
  await other.goto(new URL(invite).pathname);
  await expect(other.getByRole("heading", { name: /no good/ })).toBeVisible();

  // first sign-in: Sam picks a colour before anything else. Teal changes the page straight away...
  await expect(phone.getByRole("heading", { name: "Pick your colour" })).toBeVisible();
  expect(await accentOf(phone)).toBe("#6A93D5");
  await phone.getByRole("radio", { name: /^Teal/ }).click();
  expect(await accentOf(phone)).toBe("#4FA39C");
  await phone.getByRole("button", { name: "Use this" }).click();
  await expect(phone.getByRole("heading", { name: "Welcome, Sam." })).toBeVisible();
  // ...and it's still teal after a reload, from the server, with no flash of blue
  await phone.reload();
  expect(await phone.locator("html").getAttribute("data-accent")).toBe("teal");
  expect(await accentOf(phone)).toBe("#4FA39C");
  await expect(phone.getByRole("heading", { name: "Pick your colour" })).toHaveCount(0);
  // Sam changes it later in Account: it applies at once, says Saved, and sticks
  await phone.goto("/app/account");
  await expect(phone.getByRole("radio", { name: /^Teal/ })).toHaveAttribute("aria-checked", "true");
  await phone.getByRole("radio", { name: /^Slate/ }).click();
  expect(await accentOf(phone)).toBe("#8A98AE");
  await phone.getByRole("button", { name: "Save" }).click();
  await expect(phone.getByRole("button", { name: "Saved" })).toBeVisible();
  await phone.reload();
  expect(await phone.locator("html").getAttribute("data-accent")).toBe("slate");
  // a colour Sam didn't save doesn't stick: tap Rose, leave, and it's back to slate
  await phone.getByRole("radio", { name: /^Rose/ }).click();
  expect(await accentOf(phone)).toBe("#E6A6BD");
  await phone.goto("/app");
  expect(await accentOf(phone)).toBe("#8A98AE");
  // Sam's first time on Today: the walkthrough starts by itself. Next and Back move one step; Skip closes it for good
  const walk = walkthrough(phone);
  await expect(walk).toContainText("Today's session");
  await expect(walk).toContainText(/1 of \d/);
  // focus is on the step card, so a screen reader reads it and the keys work straight away
  await expect.poll(() => phone.evaluate(() => !!document.activeElement?.closest(".tour-card"))).toBe(true);
  await walk.getByRole("button", { name: "Next" }).click();
  await expect(walk).toContainText(/2 of \d/);
  await walk.getByRole("button", { name: "Back" }).click();
  await expect(walk).toContainText("Today's session");
  await walk.getByRole("button", { name: "Skip", exact: true }).click();
  await expect(walk).toHaveCount(0);
  await phone.reload();
  await expect(phone.getByRole("heading", { name: "Upper A" })).toBeVisible();
  await phone.waitForTimeout(1000);
  await expect(walk).toHaveCount(0);
  // on a laptop-like browser the welcome screen says to do it on the phone, and Today has no install row
  await expect(phone.getByRole("link", { name: /Put the app on your home screen/ })).toHaveCount(0);
  // the same account in Safari on an iPhone: a row on Today, then the taps as pictures; Not now hides the row
  const iphone = await (await browser.newContext({ storageState: await phone.context().storageState(), userAgent: IPHONE_SAFARI, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
  await closeWalkthrough(iphone);
  await iphone.goto("/app");
  await iphone.getByRole("link", { name: /Put the app on your home screen/ }).click();
  await expect(iphone).toHaveURL(/\/app\/install$/);
  await expect(iphone.getByText("On iPhone, in Safari")).toBeVisible();
  await expect(iphone.getByText("Scroll down and tap Add to Home Screen.")).toBeVisible();
  await expect(iphone.getByRole("button", { name: "Get a sign-in code" })).toBeVisible();
  await iphone.getByRole("button", { name: "Not now" }).click();
  await expect(iphone).toHaveURL(/\/app$/);
  await expect(iphone.getByRole("heading", { name: "Upper A" })).toBeVisible();
  await expect(iphone.getByRole("link", { name: /Put the app on your home screen/ })).toHaveCount(0);
  await iphone.context().close();
  // Rhys's choice is Rhys's: his own page is still rose
  await rhys.reload();
  expect(await accentOf(rhys)).toBe("#E6A6BD");

  await phone.goto("/app");
  await expect(phone.getByRole("heading", { name: "Upper A" })).toBeVisible();
  await phone.getByRole("link", { name: /Start workout/ }).click();
  const log = phone.locator(".log-btn");
  await expect(log).toBeVisible();
  // first time on these: the app asks for a weight rather than log 0kg
  const ask = phone.getByRole("dialog", { name: "Enter set values" });
  for (let guard = 0; guard < 20 && (await phone.locator(".set.done").count()) < 3; guard++) {
    if (await ask.isVisible()) {
      for (const k of ["4", "0"]) await phone.locator(".key").filter({ hasText: new RegExp(`^${k}$`) }).tap();
      await phone.locator(".key.go").tap(); // Next: on to reps
      await expect(phone.locator(".key.go")).toHaveText("Done");
      await phone.locator(".key.go").tap();
      await expect(ask).toBeHidden();
    } else {
      await log.click();
    }
    await phone.waitForTimeout(400);
  }
  await phone.screenshot({ path: "test-results/live-phone.png" });
  await expect(phone.locator(".set.done")).toHaveCount(3);
  await expect.poll(async () => {
    await rhys.reload();
    return rhys.locator(".lv-session").filter({ hasText: "Upper A" }).locator("[data-set]").count();
  }, { timeout: 20_000 }).toBe(3);

  // no signal in the gym: sets keep saving on the phone and go up when it's back
  await phone.context().setOffline(true);
  for (let guard = 0; guard < 20 && (await phone.locator(".set.done").count()) < 5; guard++) {
    if (await ask.isVisible()) {
      for (const k of ["2", "0"]) await phone.locator(".key").filter({ hasText: new RegExp(`^${k}$`) }).tap();
      await phone.locator(".key.go").tap();
      await expect(phone.locator(".key.go")).toHaveText("Done");
      await phone.locator(".key.go").tap();
      await expect(ask).toBeHidden();
    } else {
      await log.click();
    }
    await phone.waitForTimeout(400);
  }
  await expect(phone.locator(".set.done")).toHaveCount(5);
  await expect(phone.getByText(/No signal\. \d+ changes? saved on this phone/)).toBeVisible({ timeout: 10_000 });
  await rhys.reload();
  await expect(rhys.locator(".lv-session").filter({ hasText: "Upper A" }).locator("[data-set]")).toHaveCount(3);
  await phone.context().setOffline(false);
  await expect.poll(async () => {
    await rhys.reload();
    return rhys.locator(".lv-session").filter({ hasText: "Upper A" }).locator("[data-set]").count();
  }, { timeout: 30_000 }).toBe(5);
  await expect(phone.getByText(/No signal/)).toBeHidden();

  // finishing early asks once, then the finish screen says what today showed, from the sets logged
  await phone.locator(".wk-finish").click();
  // the confirming tap is a double tap: the second one is ignored, and nothing errors
  await phone.locator(".wk-finish").click({ clickCount: 2 });
  await expect(phone.getByText("That didn't go")).toHaveCount(0);
  await expect(phone).toHaveURL(/\/app\/workout\/done\?s=/);
  await expect(phone.getByRole("heading", { name: "Done." })).toBeVisible();
  // Sam's first planned session: the barbell wipes in, the stamp settles, and "Session 01" is drawn
  // under, all because of the Finish tap (the marks say they played)
  await expect(phone.locator(".fm-stamp")).toHaveText("Session complete");
  await expect(phone.locator(".fm-stamp")).toHaveAttribute("data-moment", "play");
  await expect(phone.getByRole("note").filter({ hasText: "Session 01" })).toBeVisible();
  await phone.waitForTimeout(1200);
  await phone.screenshot({ path: "test-results/live-session-01.png", fullPage: true });
  await expect(phone.getByRole("region", { name: "What today showed" }).locator("li").first()).toBeVisible();
  await expect(phone.getByRole("region", { name: "What today showed" })).not.toContainText(/volume|bodyweight/i);
  // a planned session earns its fixed points, and the first one unlocks a badge to turn over
  await expect(phone.getByRole("region", { name: "Points" })).toContainText("+10");
  await expect(phone.getByRole("region", { name: "Points" })).toContainText("A planned session done: +10.");
  await expect(phone.getByRole("button", { name: "New badge. Tap to see it" }).first()).toBeVisible();
  // a reload is no tap: the marks are there, still
  await phone.reload();
  await expect(phone.locator(".fm-stamp")).toHaveAttribute("data-moment", "still");
  await expect(phone.getByRole("note").filter({ hasText: "Session 01" })).toBeVisible();
  // the next target comes from Rhys's rep range and the weight Sam just lifted, never made up
  await expect(phone.getByRole("region", { name: "Next time" })).toContainText(/Next session: \d+(\.\d+)?kg × \d+ on Incline Barbell Press/);
  await phone.getByRole("link", { name: "Back to today" }).click();
  await expect(phone).toHaveURL(/\/app$/);
  // once the finish has synced, Today says so
  await expect.poll(async () => { await phone.reload(); return phone.getByRole("heading", { name: "Done today" }).count(); }, { timeout: 30_000 }).toBe(1);
  // the week fills toward what Rhys planned, never past it
  await expect(phone.getByRole("region", { name: "This week" })).toContainText(/1 of \d planned sessions?/);
  await expect(phone.getByRole("region", { name: "Progress" })).toContainText(/Level \d/);
  // today is marked on the week strip, and Train says which workout comes next
  await expect(phone.locator('.day[aria-current="date"]')).toHaveCount(1);
  await phone.getByRole("link", { name: "Train", exact: true }).click();
  // the next workout's tab is open, marked Next up, with its Start button
  await expect(phone.getByRole("tabpanel")).toContainText("Next up");
  await expect(phone.getByRole("link", { name: /^Start / })).toHaveCount(1);
  await expect(phone.getByRole("link", { name: "Today" }).first()).toBeVisible();
});

let samPage = "";

test("Rhys changes Sam's check-in just for Sam: one question gone, one reworded, one added", async () => {
  test.skip(!phone);
  samPage = rhys.url();
  const sec = rhys.getByRole("region", { name: "Their check-in" });
  await sec.getByRole("button", { name: 'Hide "Sleep"' }).click();
  await sec.getByRole("button", { name: 'Edit wording of "Energy"' }).click();
  await sec.getByLabel("Question", { exact: true }).fill("Energy at work");
  await sec.getByRole("button", { name: 'Edit wording of "Energy at work"' }).click();
  await expect(sec.getByLabel("Question", { exact: true })).toHaveCount(0);
  await sec.getByRole("button", { name: "+ Written" }).click();
  await sec.getByLabel("Question", { exact: true }).fill("How's the new job going?");
  const preview = sec.getByLabel("What Sam sees");
  await expect(preview).toContainText("Energy at work");
  await expect(preview).toContainText("How's the new job going?");
  await expect(preview).not.toContainText("Sleep");
  await sec.getByRole("button", { name: "Save Sam's check-in" }).click();
  await expect(rhys.getByText("Sam's check-in saved")).toBeVisible();
  await expect(sec.getByText("Changed for Sam")).toBeVisible();
  await rhys.screenshot({ path: "test-results/live-their-checkin.png", fullPage: true });

  // Sam's check-in is one normal form with Rhys's changes in it
  await phone.goto("/app/check-in");
  await expect(phone.getByRole("radiogroup").first()).toBeVisible();
  await expect(phone.getByRole("radiogroup", { name: "Energy at work" })).toBeVisible();
  await expect(phone.getByText("How's the new job going?")).toBeVisible();
  await expect(phone.getByRole("radiogroup", { name: "Sleep" })).toHaveCount(0);
  await expect(phone.getByText(/tailored|just for you|changed/i)).toHaveCount(0);
});

test("Sam sends a check-in with a photo; Rhys sees it and replies", async () => {
  test.skip(!phone);
  await phone.goto("/app/check-in");
  // the form appears once the draft has loaded from the phone
  await expect(phone.getByRole("radiogroup").first()).toBeVisible();
  for (const g of await phone.getByRole("radiogroup").all()) {
    const r = g.getByRole("radio");
    const pick = (await r.count()) === 10 ? r.nth(6) : r.first();
    await pick.click();
    await expect(pick).toBeChecked();
  }
  for (const inp of await phone.locator(".ci input:not([type=file]), .ci textarea").all()) {
    if (!(await inp.inputValue())) await inp.fill((await inp.getAttribute("inputmode")) === "decimal" || (await inp.getAttribute("inputmode")) === "numeric" ? "80" : "Good week");
  }
  const front = phone.getByLabel("Add front photo");
  const hasPhoto = (await front.count()) > 0;
  if (hasPhoto) await front.setInputFiles({ name: "front.png", mimeType: "image/png", buffer: await makePng(phone) });
  await phone.getByRole("button", { name: /Send to Rhys/ }).click();
  await expect(phone.getByRole("heading", { name: "Sent to Rhys" })).toBeVisible();
  // the envelope closes and the seal presses on, because of the Send tap; then the receipt
  await expect(phone.locator(".ci-seal")).toHaveAttribute("data-moment", "play");
  await expect(phone.getByRole("note").filter({ hasText: /^Sent to Rhys at \d\d:\d\d$/ })).toBeVisible();
  // a small burst from one cannon and the thumbs-up; it never takes taps, and a tap clears it
  const cele = phone.locator('[data-celebration="checkIn"]');
  await expect(cele).toHaveAttribute("data-size", "small");
  await expect(cele.locator("canvas[data-cannons=one]")).toHaveCount(1);
  await expect(cele.locator('.cele-mascot[data-clip="thumbsUp"] img')).toHaveJSProperty("complete", true);
  expect(await cele.evaluate((el) => getComputedStyle(el).pointerEvents)).toBe("none");
  await phone.mouse.click(5, 5);
  await expect(cele).toHaveCount(0);
  await expect(phone.getByText(/Your first check-in with Rhys\. Next one's due/)).toBeVisible();
  await expect(phone.getByText("points for sending it")).toBeVisible();

  await rhys.goto("/rhys/check-ins");
  const review = rhys.locator("#review");
  await expect(review.getByRole("button", { name: "Questions" })).toBeVisible();
  if (process.env.SHOTS_DIR) await review.screenshot({ path: `${process.env.SHOTS_DIR}/r-review.png` });
  await review.getByRole("button", { name: "Mark reviewed" }).click();
  await expect(rhys.getByText("Nothing waiting")).toBeVisible();
  await rhys.getByRole("link", { name: "History", exact:true }).click();
  await review.getByRole("button", { name: "Reopen" }).click();
  await expect(review.getByRole("button", { name: "Mark reviewed" })).toBeVisible();
  if (hasPhoto) {
    // the photo uploads from the phone's outbox on its own, so it can land just after the answers
    await expect.poll(async () => {
      await rhys.reload();
      const img = rhys.locator(".lv-photos img").first();
      if (!(await img.count())) return 0;
      return img.evaluate(async (e: HTMLImageElement) => { await e.decode().catch(() => {}); return e.naturalWidth; });
    }, { timeout: 20_000 }).toBeGreaterThan(100);
  }
  for (const name of ["Training", "Habits", "Food", "Metrics", "Analysis"]) {
    await review.getByRole("button", { name, exact: true }).click();
    await expect(review.getByRole("region", { name, exact: true })).toBeVisible();
    if (name === "Food") {
      const days=review.getByRole("group",{name:"Food diary dates"}).getByRole("button");
      await expect(days).toHaveCount(7);
      await days.first().click();
      await expect(days.first()).toHaveAttribute("aria-pressed","true");
    }
  }
  await expect(rhys.getByRole("region", { name: "Sam's last 4 weeks" })).toContainText("Lifts gone up");
  await rhys.getByLabel("Reply").fill("Strong week, Sam. Keep it going.");
  // a Loom link is checked as Rhys types
  await rhys.getByText("Add attachments", {exact:true}).first().click();
  const loomBox = rhys.getByLabel("Loom video");
  await loomBox.fill(`https://loom.com.evil.com/share/${LOOM_ID}`);
  await expect(rhys.getByText("That's not a Loom share link.")).toBeVisible();
  await expect(rhys.getByRole("button", { name: "Send reply" })).toBeDisabled();
  await loomBox.fill(`https://www.loom.com/share/Week-1-check-in-${LOOM_ID}`);
  await expect(rhys.getByText(/gets a tap-to-play video/)).toBeVisible();
  await rhys.getByLabel("Add their numbers").check();
  if (hasPhoto) {
    await rhys.getByLabel("Add photos").check();
    await expect(rhys.getByLabel("Photo", { exact: true })).toHaveValue("front");
  }
  await rhys.getByRole("button", { name: "Send reply" }).click();
  await expect(rhys.getByRole("status").filter({ hasText: "Reply sent" })).toBeVisible();
  await expect(rhys.getByText("Nothing waiting")).toBeVisible();

  await phone.goto("/app");
  const note = phone.getByRole("region", { name: "Rhys's reply" });
  await expect(note.getByText("Strong week, Sam. Keep it going.")).toBeVisible();
  // what Rhys attached: Sam's own numbers and photo, and nobody else's
  await expect(note.getByRole("region", { name: "Your numbers" })).toContainText("Check-ins on time: 1 of 1");
  if (hasPhoto) {
    const img = note.getByRole("img", { name: /front photo/ });
    await expect(img).toBeVisible();
    await expect.poll(() => img.evaluate(async (e: HTMLImageElement) => { await e.decode().catch(() => {}); return e.naturalWidth; })).toBeGreaterThan(100);
  }
  await phone.goto("/app/check-in");
  await expect(phone.getByText("Check-ins on time: 1 of 1")).toBeVisible();
  // the reply is marked as having a video in Rhys's history
  await rhys.goto("/rhys/check-ins");
  await expect(rhys.getByText("Nothing waiting")).toBeVisible();
  await rhys.getByRole("link", { name: "History", exact:true }).click();
  await expect(review.getByRole("button", { name: "Play Rhys's video" })).toBeVisible();
  await expect(review.getByRole("button", { name: "Reopen" })).toHaveCount(0);
});

test("Sam sees Rhys's video, and nothing loads from Loom until Sam taps it", async () => {
  test.skip(!phone);
  const loomRequests: string[] = [];
  const seen = (r: { url(): string }) => { if (/(^|\.)loom\.com$/.test(new URL(r.url()).hostname)) loomRequests.push(r.url()); };
  phone.on("request", seen);
  // never depend on loom.com: anything for it is stopped here, after it's been counted
  await phone.route(/^https:\/\/([^/]+\.)?loom\.com\//, (route) => route.abort());
  try {
    await phone.goto("/app");
    const note = phone.getByRole("region", { name: "Rhys's reply" });
    const video = note.getByRole("region", { name: "Rhys's video" });
    await expect(video.getByText("Rhys sent you a video")).toBeVisible();
    await expect(video.locator("iframe")).toHaveCount(0);
    await expect(video.getByRole("link", { name: "Open in Loom" })).toHaveAttribute("href", `https://www.loom.com/share/${LOOM_ID}`);
    await phone.waitForLoadState("networkidle");
    expect(loomRequests).toEqual([]);
    await video.getByRole("button", { name: "Play Rhys's video" }).click();
    const frame = video.locator("iframe");
    await expect(frame).toHaveCount(1);
    await expect(frame).toHaveAttribute("src", new RegExp(`^https://www\\.loom\\.com/embed/${LOOM_ID}\\?`));
    await expect.poll(() => loomRequests.length).toBeGreaterThan(0);
    // and on the check-in page too
    await phone.goto("/app/check-in");
    await expect(phone.getByText("Rhys sent you a video")).toBeVisible();
    await expect(phone.locator("iframe")).toHaveCount(0);
  } finally {
    phone.off("request", seen);
    await phone.unroute(/^https:\/\/([^/]+\.)?loom\.com\//);
  }
});

test("Rhys reads Sam's check-in against the questions Sam was asked", async () => {
  test.skip(!samPage);
  await rhys.goto("/rhys/check-ins");
  await rhys.getByRole("link", { name: "History", exact:true }).click();
  const card = rhys.locator("#review");
  await expect(card).toContainText("Energy at work");
  await expect(card.getByRole("heading", { name: "Sleep", exact:true })).toHaveCount(0);
  await expect(card.locator(".ci-answer").filter({ hasText: "How's the new job going?" })).toContainText("Good week");
});

test("Rhys publishes a short Q&A and asks Sam; Sam answers it; Rhys reads it", async () => {
  test.skip(!samPage);
  await rhys.goto("/rhys/setup");
  await rhys.getByRole("link", { name: "Initial Q&A" }).click();
  await expect(rhys.getByRole("heading", { name: "Initial Q&A" })).toBeVisible();
  await rhys.getByRole("button", { name: "+ Add a section" }).click();
  await rhys.getByLabel("Section title").fill("About you");
  await rhys.getByRole("button", { name: "+ Written" }).click();
  await rhys.getByLabel("Question", { exact: true }).fill("What do you want from coaching?");
  await rhys.getByLabel("They have to answer this").check();
  await rhys.getByRole("button", { name: "Publish" }).click();
  await expect(rhys.getByText(/Live, v\d+/)).toBeVisible();
  await rhys.screenshot({ path: "test-results/live-intake-editor.png" });

  await rhys.goto(samPage);
  const qa = rhys.getByRole("region", { name: "Initial Q&A" });
  await expect(qa).toContainText("Sam hasn't been asked.");
  await qa.getByRole("button", { name: "Ask Sam" }).click();
  await expect(rhys.getByText("Asked Sam")).toBeVisible();

  await phone.goto("/app");
  await phone.getByRole("link", { name: /Answer Rhys's questions/ }).click();
  await expect(phone.getByRole("heading", { name: "About you" })).toBeVisible();
  await phone.getByLabel(/What do you want from coaching/).fill("Get stronger and stick at it");
  await expect(phone.getByText("Saved. Come back to it any time.")).toBeVisible();
  // leaving part-way keeps it
  await phone.goto("/app/questions");
  await expect(phone.getByLabel(/What do you want from coaching/)).toHaveValue("Get stronger and stick at it");
  await phone.screenshot({ path: "test-results/live-intake-phone.png" });
  await phone.getByRole("button", { name: /Send to Rhys/ }).click();
  await expect(phone.getByRole("heading", { name: "Sent to Rhys" })).toBeVisible();
  await phone.goto("/app");
  await expect(phone.getByRole("link", { name: /Answer Rhys's questions/ })).toHaveCount(0);

  await rhys.reload();
  const qa2 = rhys.getByRole("region", { name: "Initial Q&A" });
  await expect(qa2).toContainText("What do you want from coaching?");
  await expect(qa2).toContainText("Get stronger and stick at it");
  await expect(qa2.getByRole("button", { name: "Ask again" })).toBeVisible();
});

test("Rhys hides a habit and adds one just for Sam; Sam's Today shows that", async () => {
  test.skip(!samPage);
  await rhys.goto(samPage);
  const sec = rhys.getByRole("region", { name: "Their habits" });
  await sec.getByRole("button", { name: 'Hide "Water"' }).click();
  await sec.getByRole("button", { name: "+ Add a habit" }).click();
  await sec.getByLabel("Habit 5", { exact: true }).fill("Knee rehab");
  // a number to write down: a weigh-in, in kg, with no target
  await sec.getByRole("button", { name: "+ Add a habit" }).click();
  await sec.getByLabel("Habit 6", { exact: true }).fill("Morning weight");
  await sec.getByRole("radiogroup", { name: 'How "Morning weight" is tracked' }).getByRole("radio", { name: "Write a number" }).click();
  await sec.getByLabel("Unit for Morning weight").selectOption("kg");
  const preview = sec.getByLabel("Sam's habits");
  await expect(preview).toContainText("Knee rehab");
  await expect(preview).not.toContainText("Water");
  await sec.getByRole("button", { name: "Save Sam's habits" }).click();
  await expect(rhys.getByText("Sam's habits saved")).toBeVisible();
  await rhys.screenshot({ path: "test-results/live-their-habits.png", fullPage: true });

  await phone.goto("/app");
  const habits = phone.getByRole("region", { name: "Daily habits" });
  await expect(habits).toContainText("Knee rehab");
  await expect(habits).toContainText("Weigh in");
  await expect(habits).not.toContainText("Water");
  // Sam types the weight in; the box ticks itself; once he taps Save it's still there after a reload
  const weight = habits.getByLabel("Morning weight in kg");
  await weight.fill("82.4");
  await weight.press("Enter");
  await expect(habits.locator(".habit-n", { hasText: "Morning weight" })).toHaveClass(/\bon\b/);
  // the tick waits on the screen until Save
  await habits.getByRole("button", { name: "Save", exact: true }).click();
  await expect(phone.getByText("habits saved")).toBeVisible();
  await phone.waitForTimeout(800);
  await phone.reload();
  await expect(phone.getByRole("region", { name: "Daily habits" }).getByLabel("Morning weight in kg")).toHaveValue("82.4");
  await expect(phone.getByRole("region", { name: "Daily habits" }).locator(".habit-n", { hasText: "Morning weight" })).toHaveClass(/\bon\b/);
  if (process.env.SHOTS_DIR) await phone.getByRole("region", { name: "Daily habits" }).screenshot({ path: `${process.env.SHOTS_DIR}/c-habits.png` });
  // what a phone sees on Today without scrolling, in both themes
  if (process.env.SHOTS_DIR) {
    await phone.goto("/app");
    await phone.screenshot({ path: `${process.env.SHOTS_DIR}/c-today.png` });
    await phone.emulateMedia({ colorScheme: "dark" });
    await phone.reload();
    await phone.waitForTimeout(800);
    await phone.screenshot({ path: `${process.env.SHOTS_DIR}/c-today-dark.png` });
    await phone.emulateMedia({ colorScheme: "light" });
    await phone.reload();
    await phone.goto("/app/check-in");
    await phone.screenshot({ path: `${process.env.SHOTS_DIR}/c-checkin.png` });
    await phone.goto("/app");
  }
});

test("Today asks once to turn on notifications, for Sam and for Rhys; Not now hides it", async ({ browser }) => {
  // only with push keys on the test server (PUSH_E2E=1 and VAPID_* set)
  test.skip(!samPage || !process.env.PUSH_E2E);
  for (const [from, path] of [[phone, "/app"], [rhys, "/rhys"]] as const) {
    // headless Chromium always says notifications are blocked, where the card rightly says nothing,
    // so these windows say "not asked yet", like a phone that's never been asked
    const ctx = await browser.newContext({ storageState: await from.context().storageState(), viewport: from.viewportSize() ?? undefined });
    await ctx.addInitScript(() => Object.defineProperty(Notification, "permission", { get: () => "default" }));
    const p = await ctx.newPage();
    await p.goto(path);
    const ask = p.getByRole("region", { name: "Notifications" });
    await expect(ask).toContainText("Turn on notifications");
    await expect(ask.getByRole("button", { name: "Turn on" })).toBeVisible();
    if (from === phone && process.env.SHOTS_DIR) await ask.screenshot({ path: `${process.env.SHOTS_DIR}/c-push.png` });
    await ask.getByRole("button", { name: "Not now" }).click();
    await expect(ask).toHaveCount(0);
    await p.reload();
    await expect(p.getByRole("region", { name: "Notifications" })).toHaveCount(0);
    await ctx.close();
  }
});

test("Rhys publishes daily questions for Sam's tier; Sam answers on Today; Rhys sees them on Sam's page", async () => {
  test.skip(!samPage);
  await rhys.goto("/rhys/setup");
  await rhys.getByRole("tab", { name: /Daily questions/ }).click();
  await expect(rhys.getByText("Nothing written yet.")).toBeVisible();
  // one question open at a time: wait for the last one to fold away before typing
  const wording = async (text: string) => {
    const box = rhys.getByLabel("Question", { exact: true });
    await expect(box).toHaveCount(1);
    await box.fill(text);
  };
  await rhys.getByRole("button", { name: "+ 1 to 10" }).click();
  await wording("How did you sleep?");
  // daily questions are never "must answer"
  await expect(rhys.getByLabel("They have to answer this")).toHaveCount(0);
  await rhys.getByRole("button", { name: "+ Pick one" }).click();
  await wording("Mood");
  await rhys.getByLabel("Answer 1", { exact: true }).fill("Happy");
  await rhys.getByLabel("Answer 2", { exact: true }).fill("Decent");
  await rhys.getByRole("button", { name: "+ Written" }).click();
  await wording("One thing you did well today");
  await rhys.getByRole("button", { name: /^Publish to \d+ client/ }).click();
  const dialog = rhys.getByRole("dialog", { name: "Publish changes" });
  await expect(dialog).toContainText("How did you sleep?");
  await dialog.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(rhys.getByText(/^Live for \d+ clients?, v1/)).toBeVisible();
  await rhys.screenshot({ path: "test-results/live-daily-setup.png" });
  // saved a moment after the last change
  await rhys.waitForTimeout(1500);
  await rhys.reload();
  await rhys.getByRole("tab", { name: /Daily questions/ }).click();
  await expect(rhys.getByText(/^Live for \d+ clients?, v1/)).toBeVisible();

  await phone.goto("/app");
  const dq = phone.getByRole("region", { name: "Daily questions" });
  await expect(dq).toContainText("How did you sleep?");
  await dq.getByRole("radio", { name: "7", exact: true }).click();
  await dq.getByRole("radio", { name: "Decent", exact: true }).click();
  await dq.getByLabel(/One thing you did well today/).fill("Hit my protein");
  await expect(dq.getByText("All saved. That's it for the day.")).toBeVisible();
  // no points for it, nothing to keep up
  await expect(dq).not.toContainText(/points|streak/i);
  await phone.screenshot({ path: "test-results/live-daily-phone.png", fullPage: true });
  await phone.reload();
  await expect(phone.getByRole("region", { name: "Daily questions" })).toContainText("Answered for today.");

  await rhys.goto(samPage);
  const da = rhys.getByRole("region", { name: "Daily answers" });
  await expect(da).toContainText("How did you sleep?");
  await expect(da).toContainText("Decent");
  await expect(da).toContainText("Hit my protein");
  await da.screenshot({ path: "test-results/live-daily-rhys.png" });
});

test("Rhys copies a check-in to a second tier; it waits there as a draft", async () => {
  test.skip(!samPage);
  await rhys.goto("/rhys/setup");
  await rhys.getByRole("button", { name: "Copy this check-in to other tiers" }).click();
  const dialog = rhys.getByRole("dialog", { name: "Copy check-in to other tiers" });
  await dialog.getByRole("checkbox", { name: "The Standard" }).check();
  await expect(dialog).toContainText("1 tier will change.");
  await rhys.screenshot({ path: "test-results/live-copy-tiers.png" });
  await dialog.getByRole("button", { name: "Copy to 1 tier" }).click();
  await expect(dialog.getByRole("heading", { name: "Copied as drafts" })).toBeVisible();
  await dialog.getByRole("button", { name: "Done" }).click();
  await rhys.getByRole("tab", { name: /The Standard/ }).click();
  await expect(rhys.getByText("Not published.")).toBeVisible();
  // it's saved as a draft, not just on screen
  await rhys.waitForTimeout(1500);
  await rhys.reload();
  await rhys.getByRole("tab", { name: /The Standard/ }).click();
  await expect(rhys.getByText("Not published.")).toBeVisible();
});

test("Rhys sends an announcement with a PDF and a win; Sam reads them", async () => {
  test.skip(!phone);
  const pdf = Buffer.from("%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n");
  await rhys.goto("/rhys/updates");
  // a file that only goes out with its announcement
  await rhys.getByLabel("PDF").setInputFiles({ name: "deload.pdf", mimeType: "application/pdf", buffer: pdf });
  await rhys.getByLabel("Name clients see").fill("Deload notes");
  await rhys.getByRole("button", { name: "Upload" }).click();
  await expect(rhys.getByRole("option", { name: /Deload notes/ })).toBeAttached();
  await rhys.getByLabel("Title").fill("Deload week");
  await rhys.getByLabel("Message").fill("Easy week. Same exercises, two sets each.");
  await rhys.getByLabel(/Pin to the top/).check();
  await rhys.getByLabel("Attach a file").selectOption({ label: "Deload notes" });
  await rhys.getByRole("button", { name: "Send", exact: true }).click();
  await expect(rhys.getByText(/Sent\. It's on their From Rhys page/)).toBeVisible();

  await rhys.goto("/rhys/clients");
  await rhys.getByRole("link", { name: /Sam/ }).first().click();
  await rhys.getByLabel("Message").fill("Squat PR. Proper work, Sam.");
  await rhys.getByRole("button", { name: "Send win" }).click();
  await expect(rhys.getByText("Squat PR. Proper work, Sam.")).toBeVisible();

  await phone.goto("/app");
  await expect(phone.getByText("Pinned by Rhys")).toBeVisible();
  await phone.getByText("Deload week").first().click();
  await expect(phone).toHaveURL(/\/app\/from-rhys/);
  await expect(phone.getByText("Easy week. Same exercises, two sets each.")).toBeVisible();
  await expect(phone.getByText("Squat PR. Proper work, Sam.")).toBeVisible();
  // the PDF comes from the server as a PDF and opens in a new tab
  const [popup, res] = await Promise.all([
    phone.waitForEvent("popup"),
    phone.waitForResponse((r) => r.url().includes("/api/files/")),
    phone.getByRole("button", { name: "Open Deload notes" }).first().click(),
  ]);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toBe("application/pdf");
  expect(res.headers()["cache-control"]).toMatch(/no-store/);
  await popup.close();
  // once read, the pinned card leaves Today
  await expect.poll(async () => { await phone.goto("/app"); return phone.getByText("Pinned by Rhys").count(); }, { timeout: 15_000 }).toBe(0);
  // Rhys sees it was read
  await rhys.goto("/rhys/updates");
  await expect(rhys.getByText(/Read by 1 of 1/)).toBeVisible();
});

test("Rhys plans a roadmap; Sam sees the phase, without the weight aim Rhys hid", async () => {
  test.skip(!phone);
  await rhys.goto("/rhys/clients");
  await rhys.getByRole("link", { name: /Sam/ }).first().click();
  await rhys.getByRole("link", { name: "Roadmap" }).click();
  await rhys.getByRole("button", { name: "Start a roadmap" }).click();
  await rhys.getByLabel("Phase name").fill("Build block");
  await rhys.getByLabel("What this phase is for").fill("Chest and back up, slowly");
  await rhys.getByLabel(/Show Sam the weight trend aim/).uncheck();
  await rhys.getByRole("button", { name: "Save roadmap" }).click();
  await expect(rhys.getByText("Saved. Sam sees it now.")).toBeVisible();
  // Rhys still sees the weight aim
  await expect(rhys.getByText(/Weight trend \(hidden from client\)/)).toBeVisible();

  await phone.goto("/app/progress");
  await phone.getByRole("link", { name: /Your roadmap/ }).click();
  await expect(phone.getByRole("heading", { name: "Build block" })).toBeVisible();
  await expect(phone.getByText("Chest and back up, slowly").first()).toBeVisible();
  await expect(phone.getByText(/Week 1 of 12/)).toBeVisible();
  await expect(phone.getByText("Too early to tell").first()).toBeVisible();
  await expect(phone.getByText("Weight trend")).toHaveCount(0);
});

test("Rhys brings in a roadmap sheet; Sam sees this week's goals and the bigger picture, without the targets Rhys hid", async () => {
  test.skip(!phone);
  const day = (n: number) => { const d = new Date(Date.now() + n * 86_400_000); return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`; };
  const row = (...c: string[]) => c.map((x) => `"${x}"`).join(",");
  const csv = [",,Client Roadmap", "Month,Week Beginning,Phase,Phase Goal,ROG / ROL,Target Bodyweight,Weekly Goals,Monthly Goals,Quarterly Goals,Yearly Goals",
    row("This month", day(-7), "FAT LOSS", "DEFICIT", "0.5", "80", "• Weigh in daily • Hit your steps", "• Month one is about the habit", "• Quarter one is routine", "• A stronger year"),
    row("", day(0), "FAT LOSS", "DEFICIT", "0.5", "79.5", "• Plan your food on a Sunday • Check in on time"),
    row("", day(7), "MAINTENANCE", "MAINTENANCE", "0", "79.5", "• Eat at maintenance")].join("\n");
  await rhys.goto("/rhys/clients");
  await rhys.getByRole("link", { name: /Sam/ }).first().click();
  await rhys.getByRole("link", { name: "Roadmap" }).click();
  await rhys.getByLabel("Roadmap sheet").setInputFiles({ name: "Sam Phase Map.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  const from = rhys.getByRole("region", { name: "From the sheet" });
  await expect(from).toContainText(/2 phases, 3 weeks, 3 month, quarter and year blocks/);
  await from.getByRole("button", { name: "Replace Sam's roadmap with this" }).click();
  await rhys.getByRole("alertdialog", { name: "Replace Sam's roadmap?" }).getByRole("button", { name: "Replace it" }).click();
  await expect(rhys.getByText("Brought in 2 phases and 3 weeks. Sam sees it now.")).toBeVisible();
  // the week by week editor has it, target weights included
  await expect(rhys.getByLabel(/Goals, week of/).nth(1)).toHaveValue("Plan your food on a Sunday\nCheck in on time");
  await expect(rhys.getByLabel(/Target weight, week of/).first()).toHaveValue("80");

  await phone.goto("/app/roadmap");
  const week = phone.getByRole("region", { name: "This week" });
  await expect(week).toContainText("Week 2 of 2");
  await expect(week).toContainText("Plan your food on a Sunday");
  // Rhys hid the weight trend from Sam, so the targets stay off Sam's phone
  await expect(phone.getByText(/Aiming for about/)).toHaveCount(0);
  await expect(phone.getByText("79.5kg")).toHaveCount(0);
  const big = phone.getByRole("region", { name: "The bigger picture" });
  await expect(big).toContainText("Month one is about the habit");
  await expect(big).toContainText("A stronger year");
});

test("Rhys opens sessions for booking; Sam books one from Rhys's week, moves it, and Rhys sees the new time", async () => {
  test.skip(!phone);
  await rhys.goto("/rhys/bookings");
  await expect(rhys.getByText(/Add a session type in Settings below/)).toBeVisible();
  await rhys.getByRole("button", { name: "+ Add a session type" }).click();
  await rhys.getByLabel("PT session: where").fill("The gym");
  await rhys.getByRole("button", { name: "Save session types" }).click();
  await expect(rhys.getByText("Saved. Clients see the change now.")).toBeVisible();
  // hours are picked, not typed: tick the day open, then choose from and to
  for (const d of ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]) {
    await rhys.getByLabel(`${d} open`).check();
    await rhys.getByLabel(`${d} from`).selectOption("06:00");
    await rhys.getByLabel(`${d} to`).selectOption("22:00");
    await expect(rhys.getByLabel(`${d} from`)).toHaveValue("06:00");
    await expect(rhys.getByLabel(`${d} to`)).toHaveValue("22:00");
  }
  // picked hours never flick back while they save, and every day's save lands
  await expect(rhys.getByText("Saving…")).toHaveCount(0, { timeout: 15_000 });
  await rhys.reload();
  for (const d of ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]) {
    await expect(rhys.getByLabel(`${d} from`)).toHaveValue("06:00");
    await expect(rhys.getByLabel(`${d} to`)).toHaveValue("22:00");
  }
  await expect(rhys.getByRole("grid")).toBeVisible();

  await phone.goto("/app");
  await phone.getByRole("link", { name: /Book a session with Rhys/ }).click();
  await expect(phone.getByRole("heading", { name: "Book with Rhys" })).toBeVisible();
  // Rhys's week as a calendar. This week can have nothing free (on a Sunday the 12 hours' notice
  // uses up the rest of it), so book next week. Midweek, not Monday: a new type has 12 hours'
  // notice but 24 to cancel, so on a Sunday next Monday can be booked but is too close to move.
  // Next Wednesday is always over 2 days away, whatever the day.
  // pick a day from the strip, then a time from that day's buttons
  await expect(phone.getByRole("tablist", { name: /^Days, / })).toBeVisible();
  await phone.getByRole("button", { name: "Week after" }).click();
  await expect(phone.getByText("Next week", { exact: true })).toBeVisible();
  await phone.getByRole("tab", { name: /^Wednesday / }).click();
  const slot = phone.getByRole("button", { name: /^Wednesday .*, Free$/ }).first();
  const when = (await slot.getAttribute("aria-label"))!.match(/(\d{2}:\d{2}) to/)![1]!;
  await slot.click();
  await phone.getByRole("button", { name: "Book it" }).click();
  await expect(phone.getByText(/^Booked: /)).toBeVisible();
  await expect(phone.getByRole("region", { name: "Your bookings" }).getByText("PT session")).toBeVisible();
  await phone.goto("/app");
  await expect(phone.getByText(new RegExp(`Next session: .*${when}`))).toBeVisible();

  // Sam moves it: one step, to another free time that week
  await phone.goto("/app/book");
  await phone.getByRole("button", { name: /^Move PT session on / }).click();
  await expect(phone.getByRole("status").filter({ hasText: "Pick a new time." })).toBeVisible();
  await expect(phone.getByText("Next week", { exact: true })).toBeVisible();
  // the day of the booking opens by itself, with the booking marked
  await expect(phone.getByRole("img", { name: /, Moving$/ })).toHaveCount(1);
  const target = phone.getByRole("button", { name: /, Free$/ }).last();
  const to = (await target.getAttribute("aria-label"))!.match(/^(\w+ \d+ \w+) (\d{2}:\d{2}) to/)!;
  await target.click();
  await phone.getByRole("button", { name: "Move it" }).click();
  await expect(phone.getByText(/^Moved to /)).toBeVisible();
  await expect(phone.getByRole("region", { name: "Your bookings" })).toContainText(`${to[1]}, ${to[2]}`);

  // Rhys sees who, at the new time, next week
  await expect.poll(async () => {
    await rhys.goto("/rhys/bookings?week=1");
    return rhys.getByRole("gridcell", { name: new RegExp(`^Sam, PT session, ${to[1]} ${to[2]}`) }).count();
  }, { timeout: 15_000 }).toBe(1);
});

test("Rhys sets Sam's cardio; Sam logs some and proposes a goal; Rhys agrees it", async () => {
  test.skip(!phone);
  await rhys.goto("/rhys/goals");
  const box = rhys.getByLabel(/^Sam.*: planned cardio minutes a week$/);
  await box.fill("60");
  await box.press("Tab");
  await expect(rhys.getByRole("status").filter({ hasText: "Saved. Sam sees 60 minutes a week." })).toBeVisible();

  await phone.goto("/app/train");
  await phone.getByRole("link", { name: /Log cardio/ }).click();
  await expect(phone.getByText("Rhys has planned 60 minutes this week.")).toBeVisible();
  await phone.getByRole("radio", { name: "Run" }).click();
  await phone.getByRole("button", { name: "Log it" }).click();
  await expect(phone.getByRole("status").filter({ hasText: "Logged. Rhys can see it." })).toBeVisible();
  await expect(phone.getByText("30 minutes left of the 60 Rhys planned.")).toBeVisible();
  await expect(phone.getByRole("region", { name: "Logged this week" })).toContainText("Run");
  // removing asks first; Keep leaves it alone
  await phone.getByRole("button", { name: /^Remove Run/ }).click();
  await phone.getByRole("button", { name: "Keep" }).click();
  await expect(phone.getByRole("region", { name: "Logged this week" })).toContainText("Run");
  // every sub-page has a way back
  await phone.getByRole("link", { name: "Train" }).first().click();
  await expect(phone).toHaveURL(/\/app\/train$/);

  // the badge cabinet: a new one's stamp presses on with a tap, locked ones are faint and say how to get them
  await phone.goto("/app/badges");
  await phone.getByRole("button", { name: "New badge. Tap to see it" }).first().click();
  const earnedBadge = phone.getByLabel(/^(First session|First check-in), earned/).first();
  await expect(earnedBadge).toBeVisible();
  await expect(earnedBadge.locator(".gm-stamp")).toHaveAttribute("data-moment", "play");
  await expect(earnedBadge.locator(".bstamp[data-earned]")).toBeVisible();
  await expect(phone.getByLabel(/^100 sessions, locked/).locator(".bstamp:not([data-earned])")).toBeVisible();
  await expect(phone.getByLabel(/^100 sessions, locked\. Get 100 planned sessions done\.$/)).toBeVisible();
  await expect(phone.getByRole("list", { name: "How points work" })).toContainText("Extra ones don't add any.");

  await phone.goto("/app/progress");
  await expect(phone.getByRole("region", { name: "Your level" })).toContainText(/Level \d/);
  await expect(phone.getByText(/sessions? logged/)).toBeVisible();
  await expect(phone.getByRole("region", { name: "Personal records" })).toBeVisible();
  // a PR can go out as a story image: weight and reps are opt-in
  const share = phone.getByRole("button", { name: /^Share your .+ PR$/ }).first();
  if (await share.count()) {
    await share.click();
    const sheet = phone.getByRole("dialog", { name: "Share your PR" });
    await expect(sheet.getByRole("img", { name: / PR, / })).toBeVisible();
    const numbers = sheet.getByLabel("Include weight and reps");
    await expect(numbers).not.toBeChecked();
    await expect(sheet.getByRole("img")).toHaveAttribute("alt", /PR, Personal record$/);

    await numbers.check();
    await expect(sheet.getByRole("img")).toHaveAttribute("alt", /PR, .*\d/);
    await expect(sheet.getByRole("button", { name: "Share", exact: true }).or(sheet.getByRole("link", { name:"Save image" }))).toBeEnabled();
    await sheet.getByRole("button", { name: "Not now" }).click();
    await expect(sheet).toBeHidden();
  }
  // Sam started this month, so there's no last month to wrap yet
  await phone.goto("/app/wrapped");
  await expect(phone).toHaveURL(/\/app\/progress$/);
  await phone.getByRole("link", { name: /Your goals/ }).click();
  await expect(phone.getByRole("heading", { name: "Where you're heading" })).toBeVisible();
  await phone.getByRole("button", { name: "Add a goal" }).click();
  await phone.getByRole("radio", { name: "Something else" }).click();
  await phone.getByLabel("In your words").fill("Lose 5kg");
  await phone.getByRole("button", { name: "Send to Rhys" }).click();
  await expect(phone.getByRole("group", { name: "New goal" }).getByRole("alert")).toContainText("Weight goals are set with Rhys");
  await phone.getByRole("radio", { name: "A lift" }).click();
  await expect(phone.getByText(/At your rate, about/)).toBeVisible();
  await phone.getByRole("button", { name: "Send to Rhys" }).click();
  await expect(phone.getByRole("status").filter({ hasText: "Sent to Rhys" })).toBeVisible();
  await expect(phone.getByRole("region", { name: "Your goals" }).getByText("With Rhys", { exact: true })).toBeVisible();

  // it's waiting on Rhys's Today
  await rhys.goto("/rhys");
  await expect(rhys.getByRole("region", { name: "Goals to agree" })).toContainText("Sam");

  await rhys.goto("/rhys/goals");
  await rhys.getByLabel(/^Note to Sam/).fill("Good one. Let's go.");
  await rhys.getByRole("button", { name: "Agree it" }).click();
  await expect(rhys.getByRole("status").filter({ hasText: "Agreed. Sam sees it on their goals." })).toBeVisible();
  // on Rhys's tap, two hairlines draw in from the ends of the agreed goal and meet
  await expect(rhys.locator(".cg-meet .draw-line").first()).toHaveAttribute("data-moment", "play");
  await expect(rhys.getByText("Nothing waiting.")).toBeVisible();

  await phone.reload();
  const yours = phone.getByRole("region", { name: "Your goals" });
  await expect(yours.getByText("Agreed with Rhys", { exact: true })).toBeVisible();
  // Sam opening it isn't Rhys's tap: the joined line is there, still
  await expect(yours.locator(".gl-meet .draw-line").first()).toHaveAttribute("data-moment", "still");
  await expect(yours).toContainText("Good one. Let's go.");

  // Rhys sets a date to count down to; Sam sees the weeks left
  await rhys.getByLabel("Kind").selectOption("event");
  await rhys.getByLabel("What's the date for").fill("Holiday");
  await rhys.getByLabel("When is it").fill(new Date(Date.now() + 70 * 86_400_000).toISOString().slice(0, 10));
  await rhys.getByRole("button", { name: "Set goal" }).click();
  await expect(rhys.getByRole("status").filter({ hasText: "Set. Sam sees it on their goals." })).toBeVisible();
  await phone.reload();
  await expect(phone.getByText(/weeks to go/)).toBeVisible();
});

test("with reduced motion the drawn moments show their end state, and nothing holds up a tap", async () => {
  test.skip(!phone);
  await phone.emulateMedia({ reducedMotion: "reduce" });
  try {
    // make Sam's badges new on this phone again, then tap one: the stamp is there at once, still
    await phone.goto("/app/badges");
    await phone.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith("rdh:badges-seen:")) localStorage.removeItem(k); });
    await phone.reload();
    await phone.getByRole("button", { name: "New badge. Tap to see it" }).first().click();
    const earned = phone.getByLabel(/, earned /).first();
    await expect(earned.locator(".gm-stamp")).toHaveAttribute("data-moment", "still");
    await expect(earned.locator(".bstamp[data-earned]")).toBeVisible();
    // the next tap lands straight away
    await phone.getByRole("button", { name: "New badge. Tap to see it" }).first().click();
    await expect(phone.getByRole("button", { name: "New badge. Tap to see it" })).toHaveCount(0);
    // goals: the agreed line is joined and still
    await phone.goto("/app/goals");
    await expect(phone.locator(".gl-meet .draw-line").first()).toHaveAttribute("data-moment", "still");
    await phone.getByRole("link", { name: /More/ }).first().click();
    await expect(phone).toHaveURL(/\/app\/more$/);
  } finally {
    await phone.emulateMedia({ reducedMotion: null });
  }
});

test("Sam adds an off-plan spin class: it shows as Off plan, nothing celebrates, and Rhys sees it", async () => {
  test.skip(!phone);
  await phone.goto("/app/train");
  await phone.getByRole("button", { name: /^Add a session/ }).click();
  const sheet = phone.getByRole("dialog", { name: "Add a session" });
  await expect(sheet).toBeVisible();
  await sheet.getByRole("radio", { name: "A class" }).click();
  await sheet.getByLabel("What class?").fill("Spin");
  await sheet.getByRole("radio", { name: "Effort 7 of 10" }).click();
  await sheet.getByRole("button", { name: "Add it" }).click();
  await expect(phone.getByRole("status").filter({ hasText: "Added. Rhys can see it." })).toBeVisible();
  await expect(sheet).toBeHidden();
  // nothing celebrates: no confetti, no reward card
  await expect(phone.locator("canvas")).toHaveCount(0);
  await expect(phone.getByRole("status").filter({ hasText: /record|streak|level|xp|nice one|well done/i })).toHaveCount(0);
  const recent = phone.getByRole("region", { name: "Recent sessions" });
  await expect(recent.getByText("A spin class")).toBeVisible();
  await expect(recent.locator(".ui-row", { hasText: "A spin class" })).toContainText("Off plan");
  // a class doesn't count toward Rhys's cardio number
  await phone.goto("/app/cardio");
  await expect(phone.getByText("30 minutes left of the 60 Rhys planned.")).toBeVisible();

  await rhys.goto("/rhys/clients");
  await rhys.getByRole("link", { name: /Sam/ }).first().click();
  await expect(rhys.getByRole("region", { name: "Off plan" })).toContainText("A spin class");
  await expect(rhys.getByRole("region", { name: "Off plan" })).toContainText("effort 7/10");
});

test("Rhys puts a guide in the library; Sam reads it, and never sees a draft", async () => {
  test.skip(!phone);
  await rhys.goto("/rhys/library");
  for (const [title, live] of [["Eating out without wrecking the week", true], ["Peak week notes", false]] as const) {
    await rhys.getByRole("button", { name: "Add something" }).click();
    await rhys.getByLabel("Title", { exact: true }).fill(title);
    await rhys.getByLabel("Text (blank line between paragraphs)").fill("Pick a protein first, then build round it.\n\nOne meal doesn't undo a week.");
    await rhys.getByRole("button", { name: live ? "Put it live" : "Save draft" }).click();
    await expect(rhys.getByRole("status").filter({ hasText: live ? "Live in the library." : "Saved as a draft." })).toBeVisible();
  }
  await expect(rhys.getByText("2 items")).toBeVisible();

  await phone.goto("/app");
  await phone.getByRole("link", { name: /^Library/ }).click();
  await expect(phone.getByRole("heading", { name: "From Rhys's shelf" })).toBeVisible();
  await phone.getByRole("button", { name: /Eating out without wrecking the week/ }).click();
  await expect(phone.getByText("One meal doesn't undo a week.")).toBeVisible();
  await expect(phone.getByText("Peak week notes")).toHaveCount(0);
});

test("Rhys builds and publishes Sam's meal plan; Sam swaps a food like for like", async () => {
  test.skip(!phone);
  await rhys.goto("/rhys/clients");
  await rhys.getByRole("link", { name: /^Sam/ }).first().click();
  await rhys.getByRole("link", { name: "Meal plan" }).click();
  await expect(rhys.getByText(/No plan for Sam yet/)).toBeVisible();
  await rhys.getByRole("button", { name: "+ Add a meal" }).click();
  await rhys.getByLabel("Add a food to Meal 1").selectOption({ label: "Chicken, light meat, raw" });
  await rhys.getByLabel("Grams").fill("200");
  await expect(rhys.getByText("Draft saved.")).toBeVisible();
  await rhys.getByRole("button", { name: "Publish" }).click();
  await rhys.getByRole("dialog", { name: "Publish meal plan" }).getByRole("button", { name: "Publish" }).click();
  await expect(rhys.getByRole("status").filter({ hasText: "Published. Sam has the new plan." })).toBeVisible();

  await phone.goto("/app/food");
  await phone.getByRole("link", { name: /Your meal plan/ }).click();
  await expect(phone.getByText("200g chicken, light meat, raw")).toBeVisible();
  await phone.getByRole("button", { name: "Swap Chicken, light meat, raw" }).click();
  await phone.getByRole("dialog").locator(".fd-opt").first().click();
  await expect(phone.getByText(/1 swap on training days\. Rhys can see them\./)).toBeVisible();
  await expect(phone.getByText("200g chicken, light meat, raw")).toHaveCount(0);
});

test("Sam adds food twice; the bars drop by what Sam typed, and undo puts it back", async () => {
  await phone.goto("/app/food");
  const meter = (n: string) => phone.locator(`.fb-row[data-nutrient=${n}] .fb-track`);
  const left = async (n: string) => Number(await meter(n).getAttribute("aria-valuenow"));
  const kcal0 = await left("kcal"), protein0 = await left("protein");
  expect(kcal0).toBeGreaterThan(1000);

  await phone.getByRole("button", { name: "Add food" }).click();
  const sheet = phone.getByRole("dialog", { name: "Add food" });
  await sheet.getByRole("radio", { name: "Macros" }).click();
  await sheet.getByLabel("Protein (g)").fill("30");
  await sheet.getByLabel("Carbs (g)").fill("50");
  await sheet.getByLabel("Fat (g)").fill("10");
  await expect(sheet.getByText(/That's 410 kcal/)).toBeVisible();
  // wait for the server action itself, so a slow server under load reads as slow, not as wrong
  const action = () => phone.waitForResponse((r) => r.request().method() === "POST" && !!r.request().headers()["next-action"], { timeout: 30_000 });
  await Promise.all([action(), sheet.getByRole("button", { name: "Add it" }).click()]);
  await expect(meter("kcal")).toHaveAttribute("aria-valuenow", String(kcal0 - 410), { timeout: 15_000 });
  await expect(meter("protein")).toHaveAttribute("aria-valuenow", String(protein0 - 30));
  await expect(phone.locator(".fb-row[data-nutrient=kcal] .fb-v")).toHaveText(`${(kcal0 - 410).toLocaleString("en-GB")} kcal left`);

  await phone.getByRole("button", { name: "Add food" }).click();
  await sheet.getByRole("radio", { name: "Calories only" }).click();
  await sheet.getByLabel("Calories").fill("250");
  await Promise.all([action(), sheet.getByRole("button", { name: "Add it" }).click()]);
  await expect(meter("kcal")).toHaveAttribute("aria-valuenow", String(kcal0 - 660), { timeout: 15_000 });
  // calories only leaves the macros alone
  await expect(meter("protein")).toHaveAttribute("aria-valuenow", String(protein0 - 30));
  await expect(phone.getByRole("list", { name: "Logged today" }).getByRole("listitem")).toHaveCount(2);

  // Rhys sees today so far on Sam's page
  await rhys.goto("/rhys/clients");
  await rhys.getByRole("link", { name: /^Sam/ }).first().click();
  const comparison = rhys.getByRole("region", {name:"Weekly comparison"});
  await expect(comparison).toBeVisible();
  await expect(comparison.getByText("Food logged")).toBeVisible();
  await rhys.locator("summary").filter({hasText:"Food and targets"}).click();
  await expect(rhys.getByTestId("food-so-far")).toContainText("2 entries");
  if (process.env.SHOTS_DIR) await rhys.screenshot({ path: `${process.env.SHOTS_DIR}/r-client.png` });

  // undo, one at a time, refills the bars exactly
  await phone.getByRole("button", { name: /^Undo 250 kcal/ }).click();
  await expect(meter("kcal")).toHaveAttribute("aria-valuenow", String(kcal0 - 410));
  await phone.getByRole("button", { name: /^Undo 410 kcal/ }).click();
  await expect(meter("kcal")).toHaveAttribute("aria-valuenow", String(kcal0));
  await expect(meter("protein")).toHaveAttribute("aria-valuenow", String(protein0));
  // and it's gone on the server too, once the undo has landed
  await expect.poll(async () => { await phone.reload(); return left("kcal"); }).toBe(kcal0);

  // search by name: an everyday UK CoFID food, 50g, the server works out the numbers
  await phone.getByRole("button", { name: "Add food" }).first().click();
  await sheet.getByRole("radio", { name: "Search" }).click();
  await sheet.getByLabel("Search foods").fill("oats");
  if (process.env.SHOTS_DIR) await sheet.screenshot({ path: `${process.env.SHOTS_DIR}/c-search.png` });
  await sheet.getByRole("list", { name: "Everyday foods" }).getByRole("button", { name: /Porridge oats, dry/ }).click();
  await sheet.getByLabel("How much you had (g)").fill("50");
  await Promise.all([action(), sheet.getByRole("button", { name: "Add it" }).click()]);
  const logged = phone.getByRole("list", { name: "Logged today" });
  await expect(logged).toContainText("Porridge oats, dry");
  await expect(logged).toContainText("50g");
  // 10.9g protein per 100g in CoFID, so about 5g for 50g
  await expect.poll(async () => protein0 - (await left("protein"))).toBeGreaterThanOrEqual(5);
  expect(protein0 - (await left("protein"))).toBeLessThanOrEqual(6);
  await phone.getByRole("button", { name: /^Undo/ }).first().click();
  await expect(meter("protein")).toHaveAttribute("aria-valuenow", String(protein0));
});

test("Sam scans a packet; the numbers are Open Food Facts', it shows by name, and undo takes it off", async () => {
  // the server is started with OFF_BASE pointing here, so nothing goes to the real Open Food Facts
  test.skip(!process.env.OFF_STUB_PORT);
  const http = await import("node:http");
  const stub = http.createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    if (req.url?.startsWith("/api/v2/product/5000157024671.json")) res.end(JSON.stringify({ status: 1, product: { product_name: "Beanz", brands: "Heinz", nutrition_data_per: "100g", serving_quantity: 200, nutriments: { proteins_100g: 4.8, carbohydrates_100g: 15.5, fat_100g: 0.4 } } }));
    else res.end(JSON.stringify({ status: 0 }));
  });
  await new Promise<void>((r) => stub.listen(Number(process.env.OFF_STUB_PORT), "127.0.0.1", r));
  try {
    await phone.goto("/app/food");
    const meter = (n: string) => phone.locator(`.fb-row[data-nutrient=${n}] .fb-track`);
    const kcal0 = Number(await meter("kcal").getAttribute("aria-valuenow"));
    await phone.getByRole("button", { name: "Add food" }).click();
    const sheet = phone.getByRole("dialog", { name: "Add food" });
    await sheet.getByRole("radio", { name: "Scan" }).click();
    const typed = sheet.getByLabel("Or type the barcode");
    // a wrong check digit never leaves the phone
    await typed.fill("5000157024672");
    await sheet.getByRole("button", { name: "Look up" }).click();
    await expect(sheet.getByRole("alert")).toContainText("doesn't look right");
    // one Open Food Facts hasn't got
    await typed.fill("4006381333931");
    await sheet.getByRole("button", { name: "Look up" }).click();
    await expect(sheet).toContainText("doesn't have this one yet");
    await expect(sheet.getByRole("button", { name: "Type it in" })).toBeVisible();
    await sheet.getByRole("button", { name: "Scan another" }).click();
    await sheet.getByLabel("Or type the barcode").fill("5000157024671");
    await sheet.getByRole("button", { name: "Look up" }).click();
    await expect(sheet).toContainText("Beanz");
    await expect(sheet).toContainText("Per 100g: 4.8g protein, 15.5g carbs, 0.4g fat");
    const amount = sheet.getByLabel("How much you had (g)");
    await expect(amount).toHaveValue("200");
    await expect(sheet).toContainText("That's 10g protein, 31g carbs, 1g fat, 173 kcal.");
    await amount.fill("100");
    await expect(sheet).toContainText("That's 5g protein, 16g carbs, 0g fat, 84 kcal.");
    if (process.env.SHOTS_DIR) await sheet.screenshot({ path: `${process.env.SHOTS_DIR}/c-scan.png` });
    const action = () => phone.waitForResponse((r) => r.request().method() === "POST" && !!r.request().headers()["next-action"], { timeout: 30_000 });
    await Promise.all([action(), sheet.getByRole("button", { name: "Add it" }).click()]);
    await expect(meter("kcal")).toHaveAttribute("aria-valuenow", String(kcal0 - 84), { timeout: 15_000 });
    const row = phone.getByRole("list", { name: "Logged today" }).getByRole("listitem").filter({ hasText: "Beanz (Heinz)" });
    await expect(row).toContainText("100g");
    await row.getByRole("button", { name: /^Undo 84 kcal/ }).click();
    await expect(meter("kcal")).toHaveAttribute("aria-valuenow", String(kcal0));
    await expect.poll(async () => { await phone.reload(); return Number(await meter("kcal").getAttribute("aria-valuenow")); }).toBe(kcal0);
  } finally {
    stub.close();
  }
});

test("Rhys changes a reminder; Sam picks training days and sees Rhys's reply in the list", async ({ request }) => {
  test.skip(!phone);
  await rhys.goto("/rhys/automations");
  await expect(rhys.getByRole("heading", { name: "Reminders" })).toBeVisible();
  await expect(rhys.getByRole("status").filter({ hasText: /^Saved$/ })).toBeVisible();
  await expect(rhys.getByRole("button", { name: "Save", exact: true })).toHaveCount(0);
  await rhys.getByRole("button", { name: "Edit Training day" }).click();
  await rhys.getByLabel("Training day: time").fill("07:40");
  await rhys.getByRole("button", { name: "Save", exact: true }).click();
  await expect(rhys.getByRole("status").filter({ hasText: "Saved. The next reminders" })).toBeVisible();
  // words with a weight in them can't be saved
  await rhys.getByLabel("Training day: words").fill("Hit 100kg today");
  await expect(rhys.getByText("Keep weights and food numbers out.").first()).toBeVisible();
  await rhys.getByRole("button", { name: "Save", exact: true }).click();
  await expect(rhys.getByRole("alert").filter({ hasText: "Keep weights" })).toBeVisible();
  await rhys.getByRole("button", { name: "Undo changes" }).click();

  await phone.goto("/app");
  await phone.getByRole("link", { name: /^Reminders/ }).click();
  await expect(phone.getByRole("heading", { name: "Nudges from Rhys" })).toBeVisible();
  // the latest three show; the rest are a tap away
  const more = phone.getByRole("button", { name: /^Show all \d+$/ });
  if (await more.count()) await more.click();
  await expect(phone.getByText("Rhys has replied").first()).toBeVisible();
  await expect(phone.getByText("07:40, never on rest days")).toBeVisible();
  // taps spread out, so one save is in flight while more come in: the last state always wins,
  // and "Saving…" stays until it's on the server
  await phone.getByRole("button", { name: "Mon" }).click();
  await phone.waitForTimeout(150);
  await phone.getByRole("button", { name: "Tue" }).click();
  await phone.waitForTimeout(400);
  await phone.getByRole("button", { name: "Thu" }).click();
  await phone.getByRole("button", { name: "Tue" }).click();
  await expect(phone.getByRole("status").filter({ hasText: "Saving…" })).toHaveCount(0, { timeout: 15_000 });
  await expect(phone.getByRole("status").filter({ hasText: "Saved" }).last()).toBeVisible();
  await expect(phone.getByRole("switch", { name: "Check-in day" })).toBeDisabled();
  await phone.reload();
  await expect(phone.getByRole("button", { name: "Mon" })).toHaveAttribute("aria-pressed", "true");
  await expect(phone.getByRole("button", { name: "Thu" })).toHaveAttribute("aria-pressed", "true");
  await expect(phone.getByRole("button", { name: "Tue" })).toHaveAttribute("aria-pressed", "false");
  // Rhys's preview shows the days Sam picked
  await rhys.goto("/rhys/automations");
  await expect(rhys.getByText(/Trains Mon, Thu/)).toBeVisible();

  // the reminder tick only answers the cron container
  const base = new URL(phone.url()).origin;
  expect((await request.post(`${base}/api/cron/tick`)).status()).toBe(401);
  expect((await request.post(`${base}/api/cron/tick`, { headers: { authorization: "Bearer wrong-wrong-wrong-wrong-wrong" } })).status()).toBe(401);
  const ok = await request.post(`${base}/api/cron/tick`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET ?? "cron-secret-0123456789abcdef"}` } });
  expect(ok.status()).toBe(200);
  expect((await ok.json()).coaches).toBe(1);
});

test("Sam adds Face ID on one phone and signs in with it on another; once removed it stops working", async ({ browser }) => {
  test.skip(!phone);
  const auth = { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } as const;
  const cdp = await phone.context().newCDPSession(phone);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", { options: auth });
  await phone.goto("/app/account");
  await expect(phone.getByRole("radiogroup", { name: "Light or dark" })).toHaveCount(0);
  await expect(phone.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(phone.getByLabel("Colour template")).toBeVisible();
  await phone.getByRole("button", { name: "Set it up on this phone" }).click();
  await expect(phone.getByText("Done. Next time, sign in with Face ID or fingerprint.")).toBeVisible();
  await expect(phone.getByRole("list", { name: "Your passkeys" }).getByRole("listitem")).toHaveCount(1);
  const { credentials } = await cdp.send("WebAuthn.getCredentials", { authenticatorId });
  expect(credentials).toHaveLength(1);

  // the same passkey on another phone (as a synced passkey would be)
  const other = await mobile(browser);
  const cdp2 = await other.context().newCDPSession(other);
  await cdp2.send("WebAuthn.enable");
  const a2 = await cdp2.send("WebAuthn.addVirtualAuthenticator", { options: auth });
  await cdp2.send("WebAuthn.addCredential", { authenticatorId: a2.authenticatorId, credential: credentials[0]! });
  await other.goto("/signin");
  await other.getByRole("button", { name: "Sign in with Face ID or fingerprint" }).click();
  await expect(other).toHaveURL(/\/app$/);

  // removed on Account: it doesn't sign anyone in any more
  await phone.getByRole("button", { name: /^Remove / }).click();
  // the app asks first, in its own box
  await phone.getByRole("alertdialog", { name: "Remove it?" }).getByRole("button", { name: "Remove it" }).click();
  await expect(phone.getByRole("status").filter({ hasText: "Removed." })).toBeVisible();
  const third = await mobile(browser);
  const cdp3 = await third.context().newCDPSession(third);
  await cdp3.send("WebAuthn.enable");
  const a3 = await cdp3.send("WebAuthn.addVirtualAuthenticator", { options: auth });
  await cdp3.send("WebAuthn.addCredential", { authenticatorId: a3.authenticatorId, credential: credentials[0]! });
  await third.goto("/signin");
  await third.getByRole("button", { name: "Sign in with Face ID or fingerprint" }).click();
  await expect(third.locator(".auth-err")).toBeVisible();
  await expect(third).toHaveURL(/\/signin/);
  await cdp.send("WebAuthn.removeVirtualAuthenticator", { authenticatorId });
});

test("a sign-in code puts Sam on a second phone, once; other people's photos stay shut", async ({ browser }) => {
  test.skip(!phone);
  await phone.goto("/app/account");
  await phone.getByRole("button", { name: "Get a sign-in code" }).click();
  const code = (await phone.locator(".lv-code").innerText()).trim();
  const second = await mobile(browser);
  await second.goto("/signin");
  await second.getByLabel("Sign-in code").fill(code);
  await second.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(second).toHaveURL(/\/app$/);
  const third = await mobile(browser);
  await third.goto("/signin");
  await third.getByLabel("Sign-in code").fill(code);
  await third.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(third.locator(".auth-err")).toBeVisible();
  // signed out: the API and photos say nothing
  const r = await third.request.get("/api/media/00000000-0000-4000-8000-000000000000");
  expect(r.status()).toBe(404);
  const s = await third.request.post("/api/sync", { data: { op: { opId: "x", kind: "session.start" } }, headers: { origin: new URL(third.url()).origin } });
  expect(s.status()).toBe(401);
  // and a client can't open Rhys's pages
  await second.goto("/rhys");
  await expect(second).not.toHaveURL(/\/rhys/);
  // a made-up or used email link signs nobody in
  await third.goto(`/signin/link/${"A".repeat(43)}`);
  await expect(third.getByRole("heading", { name: "This link's no good." })).toBeVisible();
  await third.goto("/signin/link/nonsense");
  await expect(third.getByRole("heading", { name: "This link's no good." })).toBeVisible();
});

test("Rhys brings clients across from another app's spreadsheet; nobody's emailed", async () => {
  test.skip(!rhys);
  const back = rhys.url();
  await rhys.goto("/rhys/clients");
  await rhys.getByRole("link", { name: "Bring clients across" }).click();
  const csv = [
    "First name,Last name,Email,Phone,Package,Client since,Date of birth,Start kg,Current kg",
    "Kit,Lane,kit.lane@example.test,07000 000002,Hybrid Coaching,2026-01-05,1990-04-01,90.5,85.2",
    "Mo,Reyes,mo.reyes@example.test,,Online Coaching,24/08/2025,,13.6,13.2",
    "Pat,Quinn,not-an-email,,,,,,",
  ].join("\n");
  await rhys.locator('input[type="file"][accept*="csv"]').setInputFiles({ name: "clients.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  const panel = rhys.getByLabel("Clients to bring across");
  await expect(panel).toContainText("2 to add");
  await expect(panel).toContainText(/doesn't look like kg/);
  await expect(panel).toContainText(/Pat Quinn/);
  await expect(panel.getByLabel("Tier for Hybrid Coaching")).toBeVisible();
  await panel.getByLabel("Bring Mo Reyes").uncheck();
  await panel.getByRole("button", { name: "Add 1 client" }).click();
  await expect(rhys.getByText(/Done\. 1 client added, with 2 weigh-ins/)).toBeVisible();
  // called by their first name in the app (the full name is kept for Rhys)
  await expect(rhys.getByRole("link", { name: /^Kit\b/ })).toBeVisible();
  await expect(rhys.getByRole("link", { name: /^Mo\b/ })).toHaveCount(0);
  await rhys.goto(back);
});

test("Rhys asks Sam for a few words and to use a PR; nothing's usable until Sam says yes", async () => {
  test.skip(!rhys || !phone);
  // an older, lighter session, sent the way the phone sends one, so today's sets are a real PR
  await rhys.goto("/rhys/clients");
  const samPage = await rhys.getByRole("region", { name: "Your clients" }).getByRole("link", { name: /^Sam/ }).first().getAttribute("href");
  await rhys.goto(`${samPage}/programme`);
  const exerciseId = await rhys.getByLabel("Exercise").first().inputValue();
  // Today shows "Done today" once Sam has trained, so the workout links are on Train
  await phone.goto("/app/train");
  const templateId = (await phone.locator('a[href^="/app/workout/"]').first().getAttribute("href"))!.split("/").pop()!;
  const at = new Date(Date.now() - 3 * 86_400_000).toISOString();
  const sid = randomUUID();
  const sync = await phone.request.post("/api/sync", {
    headers: { origin: new URL(phone.url()).origin },
    data: {
      op: { opId: randomUUID(), kind: "session.finish", sessionId: sid, payload: {} },
      session: { id: sid, workoutId: templateId, prescriptionVersion: 1, title: "Upper A", status: "finished", startedAt: at, finishedAt: at, notes: "", rev: 1,
        sets: [{ id: `${exerciseId}#0`, exerciseId, setIndex: 0, type: "straight", loadKg: 30, reps: 8, completedAt: at }] },
    },
  });
  expect(sync.status()).toBe(200);

  // Rhys: a count on Today, then the suggestion on Reviews & wins (under Set up)
  await rhys.goto("/rhys");
  await expect(rhys.getByRole("link", { name: /Reviews & wins.*worth making/ })).toBeVisible();
  await rhys.getByRole("link", { name: "Set up", exact: true }).click();
  await rhys.getByRole("link", { name: /^Reviews & wins/ }).click();
  await expect(rhys.getByRole("heading", { name: "Reviews & wins", exact: true })).toBeVisible();
  // Set up stays lit in the rail, and the way back is top left
  await expect(rhys.getByRole("complementary", { name: "Coach navigation" }).getByRole("link", { name: "Set up", exact: true })).toHaveAttribute("aria-current", "true");
  await expect(rhys.locator("main [data-back]")).toHaveText("Set up");
  const bank = rhys.getByRole("region", { name: "Proof bank" });
  await expect(bank.getByText(/Heaviest yet\. Was 30kg\./)).toBeVisible();
  await rhys.getByLabel("Link", { exact: true }).fill("http://g.page/r/abc/review");
  await rhys.getByRole("region", { name: "Google review link" }).getByRole("button", { name: "Save" }).click();
  await expect(rhys.getByRole("status").filter({ hasText: "https" })).toBeVisible();
  await rhys.getByLabel("Link", { exact: true }).fill("https://g.page/r/abc/review");
  await rhys.getByRole("region", { name: "Google review link" }).getByRole("button", { name: "Save" }).click();
  await expect(rhys.getByText("Ask Sam for a Google review?")).toBeVisible();
  const ask = rhys.locator(".pf-row").filter({ hasText: "Ask Sam for a few words?" });
  await ask.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(rhys.getByRole("status").filter({ hasText: "Asked" })).toBeVisible();
  await expect(rhys.getByRole("region", { name: "Your asks" })).toContainText("Sam, A few words");

  // Sam answers on the phone, with first-name consent
  await phone.goto("/app");
  await phone.getByRole("link", { name: /Rhys has asked you something/ }).click();
  await expect(phone.getByRole("heading", { name: "What Rhys can use" })).toBeVisible();
  await phone.getByLabel("What's changed since you started?").fill("I actually look forward to training now.");
  await phone.getByRole("radio", { name: "5 stars" }).click();
  await phone.getByRole("radio", { name: "Rhys can use this with my first name" }).click();
  await phone.getByRole("button", { name: "Send to Rhys" }).click();
  await expect(phone.getByRole("status").filter({ hasText: "Sent to Rhys" })).toBeVisible();

  await rhys.reload();
  const ready = rhys.getByRole("region", { name: "Ready to use" });
  await expect(ready).toContainText("I actually look forward to training now.");
  await expect(ready).toContainText("with their first name");

  // Rhys asks to use the PR; Sam says yes
  await bank.getByRole("button", { name: "Ask to use this" }).first().click();
  await expect(rhys.getByRole("status").filter({ hasText: "Asked" })).toBeVisible();
  await phone.goto("/app/proof");
  await expect(phone.getByRole("heading", { name: "Can Rhys share this?" })).toBeVisible();
  await expect(phone.locator(".pfc-win")).toContainText("Heaviest yet. Was 30kg.");
  await phone.getByRole("radio", { name: "With your first name" }).click();
  await phone.getByRole("button", { name: "Send answer" }).click();
  await expect(phone.getByRole("status").filter({ hasText: "Sent to Rhys" })).toBeVisible();

  // the story graphic downloads as a 1080×1920 PNG
  await rhys.reload();
  const card = rhys.getByRole("article", { name: "Sam: win" });
  await card.getByRole("button", { name: "Make story and caption" }).click();
  await expect(card.getByRole("img", { name: /Story preview/ })).toBeVisible();
  await expect(card.getByLabel("Caption, yours to edit")).toHaveValue(/Sam hit .* Heaviest yet\./);
  const download = rhys.waitForEvent("download");
  await card.getByRole("button", { name: "Download story" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("rdh-win-sam-light.png");
  const png = await readFile(await file.path());
  expect(png.subarray(1, 4).toString()).toBe("PNG");
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1080, 1920]);
  // Rhys picked rose for his own screens, but the picture is RDH blue: the solid accent rule is
  // brand blue (#6A93D5) and nothing in it is his rose (#E6A6BD)
  const colours = await rhys.evaluate(async (b64) => {
    const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const c = new OffscreenCanvas(img.width, img.height).getContext("2d")!;
    c.drawImage(img, 0, 0);
    const d = c.getImageData(0, 0, img.width, img.height).data;
    let blue = 0, rose = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i] === 0x6a && d[i + 1] === 0x93 && d[i + 2] === 0xd5) blue++;
      if (d[i] === 0xd6 && d[i + 1] === 0x8a && d[i + 2] === 0xa4) rose++;
    }
    return { blue, rose };
  }, png.toString("base64"));
  expect(await accentOf(rhys)).toBe("#E6A6BD");
  expect(colours.blue).toBeGreaterThan(12 * 120);
  expect(colours.rose).toBe(0);
  await rhys.screenshot({ path: "test-results/live-proof.png", fullPage: true });

  // Sam changes their mind about the words: they're off Rhys's list straight away
  await phone.goto("/app/proof");
  await phone.getByLabel("What Rhys can do with your words").selectOption({ label: "Just for Rhys" });
  await expect(phone.getByRole("status").filter({ hasText: "Changed" })).toBeVisible();
  await rhys.reload();
  await expect(rhys.getByRole("region", { name: "Ready to use" })).not.toContainText("I actually look forward to training now.");
  await expect(rhys.getByRole("region", { name: "Your asks" })).toContainText("Withdrawn");
});

test("Sam adds a PB to Team wins; Bo sees it with no name and no numbers; Rhys can hide it", async ({ browser }) => {
  test.skip(!rhys || !phone);
  // a second client, Bo
  await rhys.goto("/rhys/clients");
  // since coach-ui the form opens from the Add client link
  await rhys.getByRole("link", { name: "Add client" }).click();
  await rhys.getByLabel("First name").fill("Bo");
  await rhys.getByLabel("Email").fill("bo@example.test");
  await rhys.getByRole("button", { name: "Add client" }).click();
  await expect(rhys.getByRole("heading", { name: "Bo" })).toBeVisible();
  await rhys.getByRole("button", { name: "Make invite link" }).click();
  const boInvite = (await rhys.locator(".lv-copy").innerText()).trim();
  const bo = await mobile(browser);
  await bo.goto(new URL(boInvite).pathname);
  await bo.getByRole("button", { name: "Join" }).click();
  await expect(bo).toHaveURL(/\/app\/welcome$/);

  // Sam adds today's PR from Team wins, linked from Today
  await phone.goto("/app");
  await phone.getByRole("link", { name: /^Team wins/ }).click();
  await expect(phone.getByRole("heading", { name: "Team wins" })).toBeVisible();
  const win = phone.getByRole("article", { name: "Your win: Incline Barbell Press" }).first();
  await win.getByRole("button", { name: "Add to Team wins" }).click();
  await expect(phone.getByRole("status").filter({ hasText: "Added to Team wins" })).toBeVisible();
  await expect(win.getByText("In Team wins", { exact: true })).toBeVisible();
  await expect(phone.getByRole("region", { name: "Recent team wins" })).toContainText("Yours");

  // Bo sees it: no name, no numbers, not theirs
  await bo.goto("/app/team");
  const feed = bo.getByRole("region", { name: "Recent team wins" });
  await expect(feed).toContainText("A client hit an incline barbell press PB today");
  await expect(feed).not.toContainText("Sam");
  await expect(feed).not.toContainText("kg");
  await expect(feed).not.toContainText("Yours");

  // Sam chooses to show the numbers
  await win.getByLabel("Show the numbers in Team wins").check();
  await expect(phone.getByRole("status").filter({ hasText: "Numbers showing" })).toBeVisible();
  await bo.reload();
  await expect(feed).toContainText("40kg × 8");
  await expect(feed).not.toContainText("Sam");

  // Lifting Lab is Sam's own tap, with the story and the lift
  await win.getByRole("button", { name: "Share…" }).click();
  await expect(win.getByRole("img", { name: /Story: New PR/ })).toBeVisible();
  await expect(win.getByRole("button", { name: "Share to Lifting Lab" })).toBeVisible();
  await expect(win).toContainText("New PB on incline barbell press: 40kg × 8.");

  // Rhys sees who (they're his clients), and can hide it from everyone
  await rhys.goto("/rhys/proof");
  const team = rhys.getByRole("region", { name: "Team wins" });
  await expect(team).toContainText("Sam, they added it");
  await expect(rhys.getByRole("article", { name: "Sam: win" })).toBeVisible();
  await team.getByRole("button", { name: "Hide" }).click();
  await expect(rhys.getByRole("status").filter({ hasText: "Hidden" })).toBeVisible();
  await bo.reload();
  await expect(bo.getByText("Nothing in the last two weeks yet.")).toBeVisible();
  await team.getByRole("button", { name: "Show" }).click();
  await expect(rhys.getByRole("status").filter({ hasText: "Showing again" })).toBeVisible();
  await bo.reload();
  await expect(feed).toContainText("A client hit an incline barbell press PB today");
});

test("Rhys makes a programme template, publishes it to Sam, and Sam's Train screen shows it", async () => {
  test.skip(!phone);
  const back = rhys.url();
  await rhys.goto("/rhys/templates");
  await rhys.getByRole("link", { name: "New template" }).click();
  await rhys.getByLabel("Name").fill("Hybrid – 4 day");
  await rhys.getByRole("button", { name: "Make template" }).click();
  await expect(rhys).toHaveURL(/\/rhys\/templates\/programme\//);
  await rhys.getByRole("button", { name: "+ Add workout" }).click();
  await rhys.getByLabel("Workout name").fill("Full body T");
  await rhys.getByRole("button", { name: "+ Add exercise" }).click();
  const sel = rhys.getByLabel("Exercise", { exact: true }).first();
  const opts = await sel.locator("option").allInnerTexts();
  await sel.selectOption({ label: opts.find((o) => /incline barbell press/i.test(o))! });
  // the weekly sets panel counts it as it's written: 3 working sets for upper chest, so low
  const sets = rhys.getByRole("complementary", { name: "Sets a week per muscle" });
  await expect(sets.locator('tr[data-muscle="upper_chest"]')).toContainText(/Upper chest\s*3\s*Low/);
  await expect(sets.locator('tr[data-muscle="triceps"]')).toContainText(/Triceps\s*1\.5\s*Low/);
  await rhys.getByRole("button", { name: "Save as v1" }).click();
  await expect(rhys.getByRole("status").filter({ hasText: "Saved as v1" })).toBeVisible();

  await rhys.getByRole("link", { name: "Apply to clients" }).click();
  const apply = rhys.getByRole("region", { name: "Apply to clients" });
  await apply.getByLabel("Pick Sam").check();
  // the preview says what happens to Sam before anything's saved
  await expect(apply.getByRole("region", { name: "What happens" })).toContainText(/Replaces Programme, v\d+/);
  await apply.getByRole("radio", { name: /Publish to each now/ }).check();
  await apply.getByRole("button", { name: "Publish to 1 client" }).click();
  // publishing to clients asks first, in the app
  await rhys.getByRole("alertdialog", { name: "Publish to 1 client?" }).getByRole("button", { name: "Publish to 1 client" }).click();
  await expect(rhys.getByRole("status").filter({ hasText: "Published to 1 client" })).toBeVisible();
  await expect(rhys.getByRole("region", { name: "Who's on it" })).toContainText(/Sam\s*On v1/);

  await phone.goto("/app/train");
  await expect(phone.getByRole("tab", { name: /Full body T/ })).toBeVisible();
  // Sam's programme remembers where it came from
  await rhys.goto("/rhys/clients");
  await rhys.getByRole("link", { name: /^Sam/ }).first().click();
  await rhys.getByRole("link", { name: "Programme", exact: true }).click();
  await expect(rhys.getByText("From Hybrid – 4 day, v1")).toBeVisible();
  await rhys.goto(back);
});

test("Rhys archives a client; they're on Past clients with a hello ready, and Rhys can note it or hide them", async () => {
  test.skip(!rhys);
  await rhys.goto("/rhys/clients");
  // brought across from the spreadsheet: Rhys sees the full name, Kit Lane
  await rhys.getByRole("link", { name: /^Kit\b/ }).click();
  await rhys.getByLabel("Status").selectOption("archived");
  // a clear confirm first: Escape keeps them, the named button archives
  const ask = rhys.getByRole("alertdialog", { name: "Archive Kit Lane?" });
  await expect(ask).toBeVisible();
  await rhys.keyboard.press("Escape");
  await expect(ask).toBeHidden();
  await expect(rhys.getByLabel("Status")).not.toHaveValue("archived");
  await rhys.getByLabel("Status").selectOption("archived");
  await ask.getByRole("button", { name: "Archive Kit Lane" }).click();
  await expect(rhys.getByText("Saved.")).toBeVisible();
  await rhys.goto("/rhys");
  await expect(rhys.getByRole("region", { name: "Past clients" })).toContainText("1 person you could say hello to");
  await rhys.goto("/rhys/clients?past");
  const list = rhys.getByRole("region", { name: "Past clients" });
  await expect(list).toContainText(/^Kit/);
  await expect(list).toContainText(/Archived .*, with you/);
  const wa = list.getByRole("link", { name: "Message Kit on WhatsApp" });
  const href = (await wa.getAttribute("href"))!;
  expect(href.startsWith("https://wa.me/?text=")).toBe(true);
  expect(decodeURIComponent(href.split("text=")[1]!)).toMatch(/^Hi Kit, it's Rhys\. [^\d]*$/);
  await list.getByRole("button", { name: "Mark as contacted" }).click();
  await list.getByLabel("Note about getting in touch with Kit").fill("Said maybe in January");
  await list.getByRole("button", { name: "Save" }).click();
  await expect(list).toContainText("Said maybe in January");
  await list.getByRole("button", { name: "Not now" }).click();
  await expect(list).not.toContainText(/^Kit/);
});

test("Today shows At risk and Patterns from real logs, and Rhys can say he's spoken to them", async () => {
  // needs the database to set up weeks of history in one go
  const url = process.env.LIVE_DATABASE_URL;
  test.skip(!rhys || !url, "set LIVE_DATABASE_URL to run this");
  const db = new pg.Client({ connectionString: url });
  await db.connect();
  try {
    const sam = (await db.query("select id from client where preferred_name = 'Sam'")).rows[0].id as string;
    // Sam's been with Rhys two months, hasn't opened the app for ten days, and walked less this month
    await db.query("update client set started_on = current_date - 60, created_at = now() - interval '60 days', last_seen_at = now() - interval '10 days' where id = $1", [sam]);
    await db.query("update client_invite set used_at = now() - interval '60 days' where client_id = $1 and used_at is not null", [sam]);
    await db.query(`insert into body_metric (client_id, day, steps)
      select $1, d::date, case when d >= current_date - 27 then 5000 else 9000 end
        from generate_series(current_date - 50, current_date - 1, interval '1 day') d
      on conflict (client_id, day) do update set steps = excluded.steps`, [sam]);
  } finally {
    await db.end();
  }
  await rhys.goto("/rhys");
  const risk = rhys.getByRole("region", { name: "At risk" });
  await expect(risk).toContainText("Sam");
  await expect(risk).toContainText("Hasn't opened the app for 10 days.");
  // Sam's patterns sit under the At risk row, not in a second list
  await expect(risk).toContainText(/Steps are down \d+% on the 4 weeks before/);
  await expect(rhys.getByRole("region", { name: "Patterns" })).toHaveCount(0);
  const wa = risk.getByRole("link", { name: "Message Sam on WhatsApp" });
  expect(await wa.getAttribute("href")).toBe(`https://wa.me/?text=${encodeURIComponent("Hi Sam, how's things?")}`);
  await risk.getByRole("button", { name: "Spoke to Sam" }).click();
  await expect(rhys.getByRole("status").filter({ hasText: "Sam's off At risk for 2 weeks." })).toBeVisible();
  await expect(rhys.getByRole("region", { name: "At risk" })).toHaveCount(0);
  // snoozed, so Sam's patterns show on their own; Got it hides one
  const pats = rhys.getByRole("region", { name: "Patterns" });
  await expect(pats).toContainText(/Steps are down/);
  await pats.getByRole("button", { name: /^Got it: Steps are down/ }).click();
  await expect(rhys.getByText(/Steps are down/)).toHaveCount(0);
});

test("Rhys opens Numbers: real counts from the app, a period switch, a tier price and an export", async () => {
  test.skip(!rhys);
  await rhys.goto("/rhys");
  await rhys.getByRole("link", { name: "Numbers" }).click();
  await expect(rhys).toHaveURL(/\/rhys\/insights$/);
  await expect(rhys.getByRole("heading", { name: "Numbers", level: 1 })).toBeVisible();
  // Sam joined and trains, so someone's active; Sam's check-in got a reply
  const clients = rhys.getByRole("region", { name: "Clients" });
  await expect(clients).toContainText(/Active now\s*[1-9]/);
  await expect(rhys.getByRole("region", { name: "Check-ins" })).toContainText(/Your reply time\s*[\d.]+h\s*Median [\d.]+h, and 9 in 10 within [\d.]+h/);
  await expect(rhys.getByRole("region", { name: "Proof and referrals" })).toContainText("Referrals aren't tracked in the app yet");
  // charts carry their numbers as text too
  await expect(rhys.getByRole("img", { name: /^New each month, .* Latest \d+ so far\./ })).toBeVisible();
  // the period switch
  await rhys.getByRole("navigation", { name: "Period" }).getByRole("link", { name: "12 months" }).click();
  await expect(rhys).toHaveURL(/p=12m/);
  await expect(rhys.getByRole("link", { name: "12 months" })).toHaveAttribute("aria-current", "page");
  // a tier price turns on the estimate, labelled as one
  const money = rhys.getByRole("region", { name: "Money" });
  await expect(money).toContainText("Estimate from each client's price, or their tier's");
  await money.getByRole("textbox").first().fill("120");
  await money.getByRole("button", { name: "Save" }).first().click();
  await expect(money.getByText("Saved.")).toBeVisible();
  await rhys.reload();
  await expect(rhys.getByRole("region", { name: "Money" })).toContainText(/A month, estimated\s*£[\d,]+/);
  // the export is Rhys's: a spreadsheet of names and dates, no emails
  const res = await rhys.request.get("/api/rhys/insights?table=clients");
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toMatch(/text\/csv/);
  const csv = await res.text();
  expect(csv).toContain('"Sam"');
  expect(csv).not.toMatch(/@/);
});

test("Sam's More tab reaches the rest with a way back; Rhys's Set up reaches his", async () => {
  test.skip(!phone || !rhys);
  // client: five tabs, More last; its rows go places, and those pages come back to More
  await phone.goto("/app");
  const tabs = phone.getByRole("navigation", { name: "Main" });
  await tabs.getByRole("link", { name: "More", exact: true }).click();
  await expect(phone).toHaveURL(/\/app\/more$/);
  await expect(tabs.getByRole("link", { name: "More", exact: true })).toHaveAttribute("aria-current", "page");
  const rows = phone.locator(".app-main");
  for (const name of ["Weekly check-in", "Book a session", "From Rhys", "Goals", "Team wins", "Library", "Reminders", "Payments", "Your account"]) {
    await expect(rows.getByRole("link", { name: new RegExp(`^${name}`) })).toBeVisible();
  }
  await rows.getByRole("link", { name: /^Weekly check-in/ }).click();
  await expect(phone).toHaveURL(/\/app\/check-in$/);
  await expect(phone.locator("[data-back]").first()).toBeVisible();
  await phone.goto("/app/account");
  await expect(phone.locator("[data-back]")).toHaveText("More");
  await phone.locator("[data-back]").click();
  await expect(phone).toHaveURL(/\/app\/more$/);
  // Rhys: seven places and Settings, and Set up lists the rest as tiles
  await rhys.goto("/rhys");
  const rail = rhys.getByRole("complementary", { name: "Coach navigation" });
  for (const name of ["Today", "Clients", "Check-ins", "Bookings", "Goals", "Numbers", "Set up", "Settings"]) await expect(rail.getByRole("link", { name: new RegExp(`^${name}`) })).toBeVisible();
  await rail.getByRole("link", { name: "Set up", exact: true }).click();
  await expect(rhys.getByRole("heading", { name: "Set up", level: 1 })).toBeVisible();
  await rhys.getByRole("link", { name: /^Programme templates/ }).click();
  await expect(rhys.getByRole("heading", { name: "Programme templates", level: 1 })).toBeVisible();
  await rhys.locator("main [data-back]").click();
  await expect(rhys).toHaveURL(/\/rhys\/set-up$/);

  // Set up has Rhys's walkthrough again, and the switch for clients' (on unless Rhys turns it off)
  await expect(rhys.getByRole("switch", { name: "Show clients round the app" })).toHaveAttribute("aria-checked", "true");
  await rhys.getByRole("link", { name: "Show me round again" }).click();
  await expect(rhys).toHaveURL(/\/rhys\?tour=1$/);
  const walk = walkthrough(rhys);
  await expect(walk).toContainText("1 of 5");
  for (let i = 0; i < 4; i++) await walk.getByRole("button", { name: "Next" }).click();
  await expect(walk).toContainText("Set up");
  await expect(walk).toContainText("Your questions, habits, programmes and reminders");
  // the ring is round the rail's Set up, down the left
  const ring = await rhys.locator(".tour-ring").boundingBox();
  expect(ring!.x).toBeLessThan(300);
  await walk.getByRole("button", { name: "Done" }).click();
  await expect(walk).toHaveCount(0);
  await expect(rhys).toHaveURL(/\/rhys$/);
  // on a phone the rail's Set up isn't there: the More button is the last step instead
  await rhys.setViewportSize({ width: 390, height: 844 });
  await rhys.goto("/rhys?tour=1");
  await expect(walk).toContainText("1 of 5");
  for (let i = 0; i < 4; i++) await rhys.keyboard.press("ArrowRight");
  await expect(walk).toContainText("5 of 5");
  await expect(walk).toContainText("Set up's in here");
  await rhys.keyboard.press("Escape");
  await expect(walk).toHaveCount(0);
  await rhys.setViewportSize({ width: 1280, height: 900 });
});

test("Rhys sets the rules for moving up, sees where Sam stands, ticks, and moves Sam up and back; Sam's told once", async () => {
  test.skip(!rhys || !phone);
  // Set up has Moving up: the switch is on, the rules are Rhys's starting numbers
  await rhys.goto("/rhys/set-up");
  await rhys.getByRole("link", { name: /^Moving up/ }).click();
  await expect(rhys.getByRole("heading", { name: "Moving up", level: 1 })).toBeVisible();
  await expect(rhys.getByRole("switch", { name: "Move people up on their own" })).toHaveAttribute("aria-checked", "true");
  await expect(rhys.getByLabel("Weeks on their tier")).toHaveValue("8");
  await expect(rhys.getByText("That's 7 of the last 8.")).toBeVisible();
  await rhys.getByLabel("Check-ins looked at").fill("10");
  await expect(rhys.getByText("That's 9 of the last 10.")).toBeVisible();
  await rhys.getByLabel("Check-ins looked at").fill("8");
  // the starter adherence question is picked on the tiers that ask it
  await expect(rhys.getByRole("checkbox", { name: /How close were you to your numbers/ }).first()).toBeChecked();
  await rhys.getByLabel("Weeks on their tier").fill("0");
  await rhys.getByRole("button", { name: "Save", exact: true }).click();
  await expect(rhys.locator(".lv-msg.err")).toContainText("Weeks on their tier should be a whole number from 1 to 52.");
  await rhys.getByLabel("Weeks on their tier").fill("8");
  await rhys.getByRole("button", { name: "Save", exact: true }).click();
  await expect(rhys.locator(".toast").last()).toContainText("Saved");

  // Sam's page: the tier, a line per rule worked out from Sam's logs, and not ready (new to the tier, not ticked)
  await rhys.goto("/rhys/clients");
  await rhys.getByRole("region", { name: "Your clients" }).getByRole("link", { name: /^Sam/ }).first().click();
  const sec = rhys.getByRole("region", { name: "Moving up" });
  await expect(sec).toBeVisible();
  const tier = (await sec.locator(".ld-now b").innerText()).trim();
  await expect(sec.locator("[data-rule=time]")).toContainText(`Time on ${tier}: 0 weeks. Needs 8.`);
  await expect(sec.locator("[data-rule=checkins]")).toContainText("Check-ins on time");
  await expect(sec.locator("[data-rule=understands]")).toContainText("Understands this level: not ticked yet.");
  await expect(sec.getByTestId("ladder-verdict")).toContainText("Not ready yet.");

  await sec.getByRole("checkbox", { name: "Understands this level" }).check();
  await expect(rhys.locator(".toast").last()).toContainText("Ticked");
  await rhys.reload();
  await expect(sec.locator("[data-rule=understands]")).toContainText("Understands this level: ticked.");

  // Move up: one tier, logged as Rhys's, and the tick comes off with the new tier
  const up = sec.getByRole("button", { name: /^Move up to / });
  const next = (await up.innerText()).replace("Move up to ", "").trim();
  await up.click();
  await expect(rhys.locator(".toast").last()).toContainText(`Sam's on ${next} now.`);
  await expect(sec.locator(".ld-now b")).toHaveText(next);
  await expect(sec.getByRole("checkbox", { name: "Understands this level" })).not.toBeChecked();
  await expect(sec.getByRole("list", { name: "Tier changes" })).toContainText(`${tier} to ${next}, by you.`);

  // Sam sees one plain line on Today, once
  await phone.goto("/app");
  await expect(phone.getByRole("status").filter({ hasText: `You've moved up to ${next}.` })).toBeVisible();
  await phone.waitForTimeout(800);
  await phone.reload();
  await expect(phone.getByText(`You've moved up to ${next}.`)).toHaveCount(0);

  // and back down, so Sam's on the tier the other tests set up
  await sec.getByRole("button", { name: `Move down to ${tier}` }).click();
  await expect(sec.locator(".ld-now b")).toHaveText(tier);
  // Rhys's own moves never show on his Today as "Moved up"
  await rhys.goto("/rhys");
  await expect(rhys.getByRole("region", { name: "Moved up" })).toHaveCount(0);
});

test("a new client gets the walkthrough on their first two logins, not a third, and can open it again from More", async ({ browser }) => {
  test.skip(!rhys);
  await rhys.goto("/rhys/clients");
  await rhys.getByRole("link", { name: "Add client" }).click();
  await rhys.getByLabel("First name").fill("Wren");
  await rhys.getByLabel("Email").fill("wren@example.test");
  await rhys.getByRole("button", { name: "Add client" }).click();
  await expect(rhys.getByRole("heading", { name: "Wren" })).toBeVisible({ timeout: 20_000 });
  await rhys.getByRole("button", { name: "Make invite link" }).click();
  const link = (await rhys.locator(".lv-copy").innerText()).trim();
  const codeFrom = async (p: Page) => {
    await p.goto("/app/account");
    await p.getByRole("button", { name: "Get a sign-in code" }).click();
    return (await p.locator(".lv-code").innerText()).trim();
  };
  const signInWith = async (p: Page, code: string) => {
    await p.goto("/signin");
    await p.getByLabel("Sign-in code").fill(code);
    await p.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(p).toHaveURL(/\/app$/);
  };

  // login 1, on a phone: after the colour and the welcome, Today, and it starts by itself. Wren leaves it open
  const one = await mobile(browser, { walk: true });
  await one.goto(new URL(link).pathname);
  await one.getByRole("button", { name: "Join" }).click();
  await expect(one).toHaveURL(/\/app\/welcome$/);
  await one.getByRole("button", { name: "Skip for now" }).click();
  await expect(one.getByRole("heading", { name: "Welcome, Wren." })).toBeVisible();
  // nothing on the welcome screen: it only starts on Today
  await expect(walkthrough(one)).toHaveCount(0);
  await one.getByRole("link", { name: "Skip for now" }).click();
  await expect(one).toHaveURL(/\/app$/);
  await expect(walkthrough(one)).toContainText("Today's session");
  await walkthrough(one).getByRole("button", { name: "Next" }).click();
  // a reload is the same login: it's still there, from the start
  await one.reload();
  await expect(walkthrough(one)).toContainText("1 of");

  // login 2, on a laptop: it's back, and the tabs it points at are the side nav
  const code1 = await codeFrom(one);
  const two = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await signInWith(two, code1);
  const walk2 = walkthrough(two);
  await expect(walk2).toContainText("Today's session");
  const total = Number((await walk2.locator(".tour-n").innerText()).match(/of (\d+)/i)![1]);
  for (let i = 1; i < total; i++) await walk2.getByRole("button", { name: "Next" }).click();
  await expect(walk2).toContainText("Your weekly check-in, bookings, Rhys's files and your account live here.");
  await expect(walk2.getByRole("button", { name: "Done" })).toBeVisible();
  await expect(walk2.getByRole("button", { name: "Skip", exact: true })).toHaveCount(0);
  const ring = await two.locator(".tour-ring").boundingBox();
  const more = await two.locator(".tabbar [data-tour=tab-more]").boundingBox();
  expect(Math.abs(ring!.x - more!.x)).toBeLessThan(12);
  expect(ring!.x).toBeLessThan(300);
  // closed without finishing (the tab's closed)
  const code2 = await codeFrom(two);

  // login 3: not by itself any more, on any device
  const three = await mobile(browser, { walk: true });
  await signInWith(three, code2);
  await expect(three.locator("[data-tour=today]")).toBeVisible();
  await three.waitForTimeout(1500);
  await expect(walkthrough(three)).toHaveCount(0);
  await one.goto("/app");
  await one.waitForTimeout(1500);
  await expect(walkthrough(one)).toHaveCount(0);

  // "Show me round again" on More opens it on Today; the arrow keys move it; Done closes it
  await three.goto("/app/more");
  await three.getByRole("link", { name: /^Show me round again/ }).click();
  await expect(three).toHaveURL(/\/app\?tour=1$/);
  const walk3 = walkthrough(three);
  await expect(walk3).toContainText("Today's session");
  await three.keyboard.press("ArrowRight");
  await expect(walk3).toContainText(/2 of \d/);
  await three.keyboard.press("ArrowLeft");
  await expect(walk3).toContainText(/1 of \d/);
  for (let i = 1; i < total; i++) await walk3.getByRole("button", { name: "Next" }).click();
  await walk3.getByRole("button", { name: "Done" }).click();
  await expect(walk3).toHaveCount(0);
  await expect(three).toHaveURL(/\/app$/);
  // and the page works again straight away
  await three.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Food", exact: true }).click();
  await expect(three).toHaveURL(/\/app\/food$/);
});

test("Rhys sets Sam's own price and Stripe link; Sam sees them, gives a month's notice, sees the end date and withdraws it; Rhys sees it; paying another way hides the links", async () => {
  test.skip(!phone || !rhys);
  // no Stripe sync on this server, so notice is a calendar month from today (London)
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
  const [y, m, d] = today.split("-").map(Number) as [number, number, number];
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const ends = new Date(Date.UTC(y, m, Math.min(d, last))).toISOString().slice(0, 10);
  const words = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  const endsForSam = `${words(ends)}${ends.slice(0, 4) === today.slice(0, 4) ? "" : ` ${ends.slice(0, 4)}`}`;

  // Sam, before Rhys has set a price: no price, no Pay button, only how to give notice
  await phone.goto("/app/payments");
  await expect(phone.getByRole("heading", { name: "Payments" })).toBeVisible();
  await expect(phone.getByRole("region", { name: "Ending your coaching" })).toBeVisible();
  await expect(phone.getByRole("region", { name: "Your plan" })).toHaveCount(0);
  await expect(phone.getByRole("link", { name: "Pay with Stripe" })).toHaveCount(0);
  await expect(phone.getByRole("link", { name: "Change card or bank details" })).toHaveCount(0);

  // Rhys: Set up, Payments. Every client has a row; Sam gets a price and a Stripe link; anything not Stripe's is turned away
  await rhys.setViewportSize({ width: 1280, height: 900 });
  await rhys.goto("/rhys/set-up");
  await rhys.getByRole("link", { name: /^Payments/ }).click();
  await expect(rhys.getByRole("heading", { name: "Payments", level: 1 })).toBeVisible();
  await expect(rhys.getByRole("region", { name: "Given notice" })).toContainText("Nobody's given notice.");
  const prices = rhys.getByRole("region", { name: "Prices and links" });
  await expect(prices).toContainText(/0 of \d+ have a price\./);
  const sam = prices.getByRole("form", { name: "Sam", exact: true });
  await sam.getByLabel("Stripe payment link").fill("https://example.test/pay");
  await sam.getByRole("button", { name: "Save" }).click();
  await expect(sam.getByRole("status")).toContainText("buy.stripe.com");
  await sam.getByLabel("A month").fill("120");
  await sam.getByLabel("Stripe payment link").fill("https://buy.stripe.com/test_sam");
  await sam.getByRole("button", { name: "Save" }).click();
  await expect(sam.getByRole("status")).toHaveText("Saved.");
  const portal = rhys.getByRole("region", { name: "Customer portal" });
  await portal.getByLabel("Customer portal link").fill("https://buy.stripe.com/not-the-portal");
  await portal.getByRole("button", { name: "Save" }).click();
  await expect(portal.getByRole("status")).toContainText("billing.stripe.com");
  await portal.getByLabel("Customer portal link").fill("https://billing.stripe.com/p/login/test_portal");
  await portal.getByRole("button", { name: "Save" }).click();
  await expect(portal.getByRole("status")).toHaveText("Saved.");

  // Sam: More, Payments. The price, the pay link with Sam's id on it, and Stripe's portal
  await phone.goto("/app/more");
  await phone.locator(".app-main").getByRole("link", { name: /^Payments/ }).click();
  await expect(phone).toHaveURL(/\/app\/payments$/);
  await expect(phone.getByRole("region", { name: "Your plan" })).toContainText(/£120\s*a month/);
  await expect(phone.getByRole("link", { name: "Pay with Stripe" })).toHaveAttribute("href", /^https:\/\/buy\.stripe\.com\/test_sam\?client_reference_id=[0-9a-f-]{36}$/);
  await expect(phone.getByRole("link", { name: "Change card or bank details" })).toHaveAttribute("href", "https://billing.stripe.com/p/login/test_portal");
  // the end date before the tap
  await expect(phone.getByTestId("notice-preview")).toHaveText(`${endsForSam}.`);
  await phone.getByRole("button", { name: "Give notice" }).click();
  // and after it, with a way to take it back
  await expect(phone.getByTestId("notice-given")).toContainText(`Your coaching ends on ${endsForSam}.`);
  await expect(phone.locator(".toast").last()).toContainText("Notice given");
  await expect(phone.getByRole("button", { name: "Withdraw notice" })).toBeVisible();
  // no card or bank numbers anywhere
  expect(await phone.locator("body").innerText()).not.toMatch(/ending \d{4}|\d{4} \d{4}|sort code/i);

  // Rhys: on Today, with the end date, and on Sam's page
  await rhys.goto("/rhys");
  const notice = rhys.getByRole("region", { name: "Given notice" });
  await expect(notice).toContainText("Sam");
  await expect(notice).toContainText(`Coaching ends on ${words(ends)}.`);
  await expect(notice).toContainText("Stop their payment in Stripe yourself.");
  await notice.getByRole("link").first().click();
  await expect(rhys).toHaveURL(/\/rhys\/clients\/[0-9a-f-]{36}#payments$/);
  await expect(rhys.getByRole("region", { name: "Payments" })).toContainText(`Coaching ends on ${words(ends)}.`);
  const samPage = rhys.url();

  // Sam changes their mind
  await phone.getByRole("button", { name: "Withdraw notice" }).click();
  await expect(phone.locator(".toast").last()).toContainText("Notice withdrawn");
  await expect(phone.getByRole("button", { name: "Give notice" })).toBeVisible();
  await rhys.goto("/rhys");
  await expect(rhys.getByRole("heading", { name: "Today", exact: true })).toBeVisible();
  await expect(rhys.getByRole("region", { name: "Given notice" })).toHaveCount(0);
  await rhys.goto("/rhys/payments");
  await expect(rhys.getByRole("region", { name: "Given notice" })).toContainText("Nobody's given notice.");
  await expect(rhys.locator(".pay-past")).toContainText("withdrew it");
  await expect(rhys.getByRole("region", { name: "Prices and links" })).toContainText(/1 of \d+ have a price\./);

  // Sam pays by bank transfer: Rhys ticks it on Sam's page. Sam sees the price with no Pay button and
  // no portal link, and notice works the same
  await rhys.goto(samPage);
  const pay = rhys.getByRole("region", { name: "Payments" });
  await pay.getByLabel("Pays another way").check();
  await pay.getByRole("button", { name: "Save" }).click();
  await expect(pay.getByRole("status").first()).toHaveText("Saved.");
  await phone.reload();
  await expect(phone.getByRole("region", { name: "Your plan" })).toContainText(/£120\s*a month/);
  await expect(phone.getByRole("region", { name: "Your plan" })).toContainText("bank transfer or cash");
  await expect(phone.getByRole("link", { name: "Pay with Stripe" })).toHaveCount(0);
  await expect(phone.getByRole("link", { name: "Change card or bank details" })).toHaveCount(0);
  await phone.getByRole("button", { name: "Give notice" }).click();
  await expect(phone.getByTestId("notice-given")).toContainText(`Your coaching ends on ${endsForSam}.`);
  await expect(phone.getByTestId("notice-given")).toContainText("Pay Rhys as normal until then.");
  await rhys.goto("/rhys");
  await expect(rhys.getByRole("region", { name: "Given notice" })).toContainText("They pay you another way, so there's nothing to stop in Stripe.");
});
