import { expect, test } from "@playwright/test";
import { clearLocal, freshWorkout, makePng, outboxKinds } from "./helpers";

test("rest changes survive a reload and skipped rests stay dismissed", async ({ page }) => {
  await freshWorkout(page);
  await page.locator(".log-btn").click();
  const timer = page.locator(".dock .rest");
  await expect(timer).toBeVisible();
  const deadline = () => page.evaluate(() => {
    const key = Object.keys(sessionStorage).find(k => k.startsWith("rdh:rest:"));
    return key ? JSON.parse(sessionStorage.getItem(key)!).endsAt : null;
  });
  const original = await deadline();
  await timer.getByText("+15", { exact: true }).click();
  expect(await deadline()).toBe(original + 15000);
  await page.reload();
  await expect(timer).toBeVisible();
  expect(await deadline()).toBe(original + 15000);
  await timer.getByText("Skip", { exact: true }).click();
  await page.reload();
  await expect(page.locator(".log-btn")).toBeVisible();
  await expect(timer).toHaveCount(0);
  expect(await deadline()).toBeNull();
});

test("short on time: a 35 minute version adapts the plan and says what changed", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await clearLocal(page, "/client/workout");
  const shorter = page.getByRole("button", { name: "Short on time?" });
  await expect(shorter).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const bounds = (await shorter.boundingBox())!;
  expect(bounds.height).toBeGreaterThanOrEqual(44);
  // Tap above the label, inside the extended hit area.
  await shorter.click({ position: { x: bounds.width / 2, y: 3 } });
  await page.getByRole("radio", { name: "35 min", exact: true }).click();
  await expect(page.getByText(/become a superset/).first()).toBeVisible();
  await page.getByRole("button", { name: "Use this version" }).click();
  await expect(page.getByRole("button", { name: "35-min version" })).toBeVisible();
  await expect(page.locator(".tech-hint").first()).toBeVisible();
  // the chosen version survives a reload
  await page.reload();
  await expect(page.getByRole("button", { name: "35-min version" })).toBeVisible();
});

test("methods Rhys hasn't allowed can't be switched on, and too little time is flagged", async ({ page }) => {
  await clearLocal(page, "/client/workout");
  await page.getByRole("button", { name: "Short on time?" }).click();
  await page.getByRole("radio", { name: "25 min", exact: true }).click();
  await page.getByRole("checkbox", { name: /Rest-pause sets/ }).click();
  await page.getByRole("checkbox", { name: /Cluster sets/ }).click();
  await expect(page.getByText(/Still about \d+ min over/)).toBeVisible();
});

test("calculator fills the next set and the client can still overwrite it", async ({ page }) => {
  await freshWorkout(page);
  await page.locator(".ex-more").first().click();
  await page.getByRole("button", { name: "Calculator", exact: true }).first().click();
  const sheet = page.getByRole("dialog", { name: /load calculator/ });
  await sheet.getByLabel("Load in kg").fill("80");
  await sheet.getByLabel("Reps", { exact: true }).fill("8");
  await sheet.getByLabel("Reps in reserve").fill("1");
  await expect(sheet.getByRole("table", { name: "Suggested loads" })).toBeVisible();
  await sheet.getByRole("button", { name: /^Use for/ }).first().click();
  await expect(sheet).toBeHidden();
  const entered = page.locator(".set .cell.entered").first();
  await expect(entered).toBeVisible();
  await entered.click();
  await page.locator(".key").filter({ hasText: /^9$/ }).dispatchEvent("pointerdown");
  await page.locator(".key.go").dispatchEvent("pointerdown");
  await expect(page.locator(".set .cell.entered").filter({ hasText: /^9$/ }).first()).toBeVisible();
});

test("exercise note is kept on the device and shown next time", async ({ page }) => {
  await freshWorkout(page);
  await page.locator(".ex-more").first().click();
  await page.getByRole("button", { name: "Add note" }).first().click();
  await page.locator(".note-input").fill("Seat 4, pin 3");
  await page.getByRole("button", { name: "Save note" }).click();
  await expect(page.locator(".ex-mynote").first()).toContainText("Seat 4, pin 3");
  await page.reload();
  await expect(page.locator(".ex-mynote").first()).toContainText("Seat 4, pin 3");
});

test("exercise tools show the cues and guide", async ({ page }) => {
  await freshWorkout(page);
  await page.locator(".ex-more").first().click();
  await expect(page.locator(".info ol li").first()).toBeVisible();
  await expect(page.getByRole("dialog").getByRole("link", { name: /Form fix checklist/ })).toBeVisible();
});

test("check-in: required answers, photos, then sent and queued", async ({ page }) => {
  await clearLocal(page, "/client/check-in");
  await page.getByRole("button", { name: /Send to Rhys/ }).click();
  await expect(page.getByText("Fill this one in").first()).toBeVisible();

  for (const g of await page.getByRole("radiogroup").all()) {
    const r = g.getByRole("radio");
    await ((await r.count()) === 10 ? r.nth(6) : r.first()).click();
  }
  await page.locator("#in-win").fill("Hit all four sessions");
  await page.getByLabel("Add front photo").setInputFiles({ name: "front.png", mimeType: "image/png", buffer: await makePng(page) });
  await page.getByLabel("Attach images").setInputFiles({ name: "meal.png", mimeType: "image/png", buffer: await makePng(page, "#efe6d6", "#c98d5d") });
  await expect(page.locator(".ci img")).toHaveCount(2);

  // draft survives a reload
  await page.reload();
  await expect(page.locator(".ci img")).toHaveCount(2);
  await expect(page.locator("#in-win")).toHaveValue("Hit all four sessions");

  await page.getByRole("button", { name: /Send to Rhys/ }).click();
  await expect(page.getByRole("heading", { name: "Sent to Rhys" })).toBeVisible();
  const kinds = await outboxKinds(page);
  expect(kinds.filter((k) => k === "media.upload")).toHaveLength(2);
  expect(kinds).toContain("checkin.submit");
});

test("check-in images are re-encoded (no EXIF survives)", async ({ page }) => {
  await clearLocal(page, "/client/check-in");
  await page.getByLabel("Add side photo").setInputFiles({ name: "side.png", mimeType: "image/png", buffer: await makePng(page) });
  await expect(page.locator(".ci img")).toHaveCount(1);
  const info = await page.evaluate(async () => {
    const name = (await indexedDB.databases()).find((d) => d.name?.startsWith("rdh-offline"))!.name!;
    const db: IDBDatabase = await new Promise((res) => { const q = indexedDB.open(name); q.onsuccess = () => res(q.result); });
    const [m]: { blob: Blob; width: number; height: number }[] = await new Promise((res) => { const q = db.transaction("media").objectStore("media").getAll(); q.onsuccess = () => res(q.result); });
    const head = new Uint8Array(await m!.blob.slice(0, 4096).arrayBuffer());
    const hasExif = Array.from(head).some((_, i) => head[i] === 0xff && head[i + 1] === 0xe1);
    return { type: m!.blob.type, w: m!.width, h: m!.height, hasExif };
  });
  expect(info.type).toBe("image/jpeg");
  expect(Math.max(info.w, info.h)).toBeLessThanOrEqual(1600);
  expect(info.hasExif).toBe(false);
});

test("kit taken: swap uses the other exercise's own numbers, survives a reload and is queued for Rhys", async ({ page }) => {
  await freshWorkout(page);
  await page.locator(".ex-more").first().click();
  await page.getByRole("button", { name: "Swap Incline Smith Press" }).click();
  const sheet = page.getByRole("dialog", { name: "Swap Incline Smith Press" });
  await expect(sheet.getByText("Rhys's picks")).toBeVisible();
  await expect(sheet.getByRole("button", { name: /Incline DB Press/ })).toContainText("Last time 32kg × 9");
  await sheet.getByRole("button", { name: /Incline DB Press/ }).click();

  const first = page.locator(".ex").first();
  await expect(first.locator(".ex-name")).toHaveText("Incline DB Press");
  await expect(first).toContainText("Swapped from Incline Smith Press");
  await expect(first.locator(".ex-aim")).toContainText("34kg × 6"); // from its own history, not the Smith's 80kg
  await expect(page.locator(".dock-next")).toContainText("Incline DB Press");
  expect(await outboxKinds(page)).toContain("session.swap");

  await page.reload();
  await expect(page.locator(".ex").first().locator(".ex-name")).toHaveText("Incline DB Press");

  // swap back
  await page.locator(".ex-more").first().click();
  await page.getByRole("button", { name: "Swap Incline DB Press" }).click();
  await page.getByRole("dialog", { name: "Swap Incline DB Press" }).getByRole("button", { name: /Incline Smith Press/ }).click();
  await expect(page.locator(".ex").first().locator(".ex-name")).toHaveText("Incline Smith Press");
});

test("a swap to something never done asks for a weight instead of logging 0kg", async ({ page }) => {
  await freshWorkout(page);
  await page.getByRole("button", { name: "Tools for Chest Supported T-Bar Row" }).click();
  await page.getByRole("button", { name: "Swap Chest Supported T-Bar Row" }).click();
  await page.getByRole("dialog", { name: "Swap Chest Supported T-Bar Row" }).getByRole("button", { name: /Machine Row/ }).click();
  const row = page.locator(".ex").nth(2);
  await expect(row.locator(".ex-aim")).toContainText("First time");
  await expect(row.getByRole("button", { name: "Load, not set yet" }).first()).toBeVisible();
});

test("swapping mid-exercise keeps the logged sets as they were", async ({ page }) => {
  await freshWorkout(page);
  await page.locator(".log-btn").click(); // W1 on the Smith
  await page.locator(".ex-more").first().click();
  await page.getByRole("button", { name: "Swap Incline Smith Press" }).click();
  const sheet = page.getByRole("dialog", { name: "Swap Incline Smith Press" });
  await expect(sheet).toContainText("Your 1 logged set stays as Incline Smith Press.");
  await sheet.getByRole("button", { name: /Incline Machine Press/ }).click();
  await expect(page.locator(".ex").first().locator(".ex-name")).toHaveText("Incline Machine Press");
  const sets = await page.evaluate(async () => {
    const name = (await indexedDB.databases()).find((d) => d.name?.startsWith("rdh-offline"))!.name!;
    const db: IDBDatabase = await new Promise((res) => { const q = indexedDB.open(name); q.onsuccess = () => res(q.result); });
    const all: { sets: { exerciseId: string; completedAt: string | null; performedExerciseId?: string }[] }[] = await new Promise((res) => { const q = db.transaction("sessions").objectStore("sessions").getAll(); q.onsuccess = () => res(q.result); });
    db.close();
    return all[0]!.sets.filter((s) => s.exerciseId === "ex_incline_smith").map((s) => [!!s.completedAt, s.performedExerciseId ?? null]);
  });
  expect(sets[0]).toEqual([true, null]);
  expect(sets.slice(1).every(([done, perf]) => !done && perf === "ex_incline_machine")).toBe(true);
});

test("exercise history opens from the name without changing the workout", async ({page}) => {
  await page.goto("/client/workout");
  const button = page.getByRole("button", {name: "History for Incline Smith Press"});
  await button.click();
  const sheet = page.getByRole("dialog", {name: "Exercise history"});
  await expect(sheet).toContainText("80 kg ×");
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(button).toBeVisible();
});

test("a workout reflection keeps the note and can be changed or removed",async ({page})=>{
  await page.goto("/client/workout");
  const field=page.locator("#wk-notes");
  await field.fill("Bench on pin 3");
  await page.getByRole("button",{name:"On plan",exact:true}).click();
  await expect(field).toHaveValue("On plan.\nBench on pin 3");
  await page.getByRole("button",{name:"Felt strong",exact:true}).click();
  await expect(field).toHaveValue("Felt strong.\nBench on pin 3");
  await page.getByRole("button",{name:"Felt strong",exact:true}).click();
  await expect(field).toHaveValue("Bench on pin 3");
});
