import { expect, type Page } from "@playwright/test";

export async function clearLocal(page: Page, path: string) {
  await page.goto(path);
  await page.evaluate(async () => {
    const dbs = await indexedDB.databases();
    await Promise.all(dbs.map((d) => new Promise((r) => { const q = indexedDB.deleteDatabase(d.name!); q.onsuccess = q.onerror = q.onblocked = () => r(null); })));
    sessionStorage.clear();
  });
  await page.reload();
}

/** Fresh session: it opens straight on the full workout; "Short on time?" picks a shorter one. */
export async function freshWorkout(page: Page, minutes?: number) {
  await clearLocal(page, "/client/workout");
  await expect(page.locator(".log-btn")).toBeVisible();
  if (minutes) {
    await page.getByRole("button", { name: "Short on time?" }).click();
    await page.getByRole("radio", { name: `${minutes} min`, exact: true }).click();
    await page.getByRole("button", { name: "Use this version" }).click();
    await expect(page.locator(".log-btn")).toBeVisible();
  }
}

/** A real PNG drawn in the page (a plain shape, not a photo of anyone). */
export async function makePng(page: Page, a = "#d9cfc0", b = "#8d7b67") {
  const data = await page.evaluate(([c1, c2]) => {
    const c = document.createElement("canvas");
    c.width = 900; c.height = 1200;
    const x = c.getContext("2d")!;
    x.fillStyle = c1!; x.fillRect(0, 0, 900, 1200);
    x.fillStyle = c2!; x.beginPath(); x.ellipse(450, 520, 190, 420, 0, 0, 7); x.fill();
    return c.toDataURL("image/png").split(",")[1]!;
  }, [a, b]);
  return Buffer.from(data, "base64");
}

export async function outboxKinds(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    const name = (await indexedDB.databases()).find((d) => d.name?.startsWith("rdh-offline"))!.name!;
    const db: IDBDatabase = await new Promise((res, rej) => { const q = indexedDB.open(name); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
    const all: { kind: string }[] = await new Promise((res) => { const q = db.transaction("outbox").objectStore("outbox").getAll(); q.onsuccess = () => res(q.result); });
    db.close();
    return all.map((o) => o.kind);
  });
}

/** Headless Chromium always reports notifications as blocked, so tests stand in a browser that asks and gets a yes. */
export async function allowNotifications(page: Page) {
  await page.addInitScript(() => {
    let perm: NotificationPermission = "default";
    class FakeNotification { static get permission() { return perm; } static async requestPermission() { perm = "granted"; return perm; } }
    Object.defineProperty(window, "Notification", { value: FakeNotification, configurable: true });
  });
}
