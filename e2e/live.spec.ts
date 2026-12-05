import { createHmac } from "node:crypto";
import { expect, test, type Browser, type Page } from "@playwright/test";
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

const mobile = async (browser: Browser) => (await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true })).newPage();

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
  await expect(rhys).toHaveURL(/\/rhys$/);
  await expect(rhys.getByRole("heading", { name: "Clients" })).toBeVisible();
  // demo screens are shut in live mode
  await rhys.goto("/coach");
  await expect(rhys).toHaveURL(/\/rhys$/);
});

test("Rhys adds a client, writes a programme and targets, and makes an invite", async () => {
  test.skip(!rhys);
  await rhys.getByLabel("First name").fill("Sam");
  await rhys.getByLabel("Email").fill("sam@example.test");
  await rhys.getByRole("button", { name: "Add client" }).click();
  await expect(rhys.getByRole("heading", { name: "Sam" })).toBeVisible();

  await rhys.getByRole("link", { name: "Write programme" }).click();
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

test("Sam joins, trains, and the session reaches Rhys", async ({ browser }) => {
  test.skip(!invite);
  phone = await mobile(browser);
  await phone.goto(new URL(invite).pathname);
  await expect(phone.getByRole("heading", { name: "Hi Sam." })).toBeVisible();
  await phone.getByRole("button", { name: "Join" }).click();
  await expect(phone).toHaveURL(/\/app\/welcome$/);
  // the link is spent
  const other = await mobile(browser);
  await other.goto(new URL(invite).pathname);
  await expect(other.getByRole("heading", { name: /no good/ })).toBeVisible();

  await phone.goto("/app");
  await expect(phone.getByRole("heading", { name: "Upper A" })).toBeVisible();
  await phone.getByRole("link", { name: /Start workout/ }).click();
  await expect(phone.getByRole("heading", { name: "How long have you got?" })).toBeVisible();
  await phone.getByRole("button", { name: /Start workout/ }).click();
  const log = phone.locator(".log-btn");
  await expect(log).toBeVisible();
  // first time on these: the app asks for a weight rather than log 0kg
  const ask = phone.getByRole("dialog", { name: "Enter set values" });
  for (let guard = 0; guard < 20 && (await phone.locator(".set.done").count()) < 3; guard++) {
    if (await ask.isVisible()) {
      for (const k of ["4", "0"]) await phone.locator(".key").filter({ hasText: new RegExp(`^${k}$`) }).dispatchEvent("pointerdown");
      await phone.locator(".key.go").dispatchEvent("pointerdown"); // Next: on to reps
      await expect(phone.locator(".key.go")).toHaveText("Done");
      await phone.locator(".key.go").dispatchEvent("pointerdown");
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
    return rhys.locator(".lv-card").filter({ hasText: "Upper A" }).locator("tr").count();
  }, { timeout: 20_000 }).toBe(3);

  // no signal in the gym: sets keep saving on the phone and go up when it's back
  await phone.context().setOffline(true);
  for (let guard = 0; guard < 20 && (await phone.locator(".set.done").count()) < 5; guard++) {
    if (await ask.isVisible()) {
      for (const k of ["2", "0"]) await phone.locator(".key").filter({ hasText: new RegExp(`^${k}$`) }).dispatchEvent("pointerdown");
      await phone.locator(".key.go").dispatchEvent("pointerdown");
      await expect(phone.locator(".key.go")).toHaveText("Done");
      await phone.locator(".key.go").dispatchEvent("pointerdown");
      await expect(ask).toBeHidden();
    } else {
      await log.click();
    }
    await phone.waitForTimeout(400);
  }
  await expect(phone.locator(".set.done")).toHaveCount(5);
  await expect(phone.getByText(/No signal\. \d+ changes? saved on this phone/)).toBeVisible({ timeout: 10_000 });
  await rhys.reload();
  await expect(rhys.locator(".lv-card").filter({ hasText: "Upper A" }).locator("tr")).toHaveCount(3);
  await phone.context().setOffline(false);
  await expect.poll(async () => {
    await rhys.reload();
    return rhys.locator(".lv-card").filter({ hasText: "Upper A" }).locator("tr").count();
  }, { timeout: 30_000 }).toBe(5);
  await expect(phone.getByText(/No signal/)).toBeHidden();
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
  if (await front.count()) await front.setInputFiles({ name: "front.png", mimeType: "image/png", buffer: await makePng(phone) });
  await phone.getByRole("button", { name: /Send to Rhys/ }).click();
  await expect(phone.getByRole("heading", { name: "Sent to Rhys" })).toBeVisible();

  await rhys.goto("/rhys/check-ins");
  await expect.poll(async () => { await rhys.reload(); return rhys.locator(".lv-card").count(); }, { timeout: 20_000 }).toBe(1);
  if (await front.count()) {
    const img = rhys.locator(".lv-photos img").first();
    await expect(img).toBeVisible();
    expect(await img.evaluate((e: HTMLImageElement) => e.naturalWidth)).toBeGreaterThan(100);
  }
  await rhys.getByLabel("Reply").fill("Strong week, Sam. Keep it going.");
  await rhys.getByRole("button", { name: "Send reply" }).click();
  await expect(rhys.getByText("Sent.")).toBeVisible();

  await phone.goto("/app");
  await expect(phone.getByText("Strong week, Sam. Keep it going.")).toBeVisible();
});

test("a sign-in code puts Sam on a second phone, once; other people's photos stay shut", async ({ browser }) => {
  test.skip(!phone);
  await phone.goto("/app/account");
  await phone.getByRole("button", { name: "Get a sign-in code" }).click();
  const code = (await phone.locator(".lv-code").innerText()).trim();
  const second = await mobile(browser);
  await second.goto("/signin");
  await second.getByLabel("Sign-in code").fill(code);
  await second.getByRole("button", { name: "Sign in" }).click();
  await expect(second).toHaveURL(/\/app$/);
  const third = await mobile(browser);
  await third.goto("/signin");
  await third.getByLabel("Sign-in code").fill(code);
  await third.getByRole("button", { name: "Sign in" }).click();
  await expect(third.locator(".auth-err")).toBeVisible();
  // signed out: the API and photos say nothing
  const r = await third.request.get("/api/media/00000000-0000-4000-8000-000000000000");
  expect(r.status()).toBe(404);
  const s = await third.request.post("/api/sync", { data: { op: { opId: "x", kind: "session.start" } }, headers: { origin: new URL(third.url()).origin } });
  expect(s.status()).toBe(401);
  // and a client can't open Rhys's pages
  await second.goto("/rhys");
  await expect(second).not.toHaveURL(/\/rhys/);
});
