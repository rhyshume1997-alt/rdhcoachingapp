import { expect, test } from "@playwright/test";

test("a touch swipe starts exactly once even when no click follows the drag", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => {
    Object.assign(window, { rdhTap: { postMessage: (kind: string) => {
      if (kind === "confirm") sessionStorage.setItem("confirms", String(Number(sessionStorage.getItem("confirms")) + 1));
    } } });
  });
  await page.goto("/client");
  await expect(page.locator(".ann-card")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const start = page.locator(".session-start");
  const cdp = await page.context().newCDPSession(page);
  for (const fraction of [.3, 1]) {
    const r = (await start.boundingBox())!;
    for (let i = 0; i <= 10; i++) {
      await cdp.send("Input.dispatchTouchEvent", {
        type: i ? "touchMove" : "touchStart",
        touchPoints: [{ x: r.x + 30 + (r.width - 60) * fraction * i / 10, y: r.y + 30 }],
      });
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    if (fraction < 1) {
      await expect(page).toHaveURL(/\/client$/);
      await expect.poll(() => start.evaluate(el => Math.round(el.firstElementChild!.getBoundingClientRect().left - el.getBoundingClientRect().left))).toBe(5);
    }
  }
  await expect(page.locator(".log-btn")).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem("confirms"))).toBe("1");
});

test("a first film can be skipped without forwarding the tap or replaying it", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  // Exercise the presentation independently of the test machine's media codecs.
  await page.addInitScript(() => {
    HTMLMediaElement.prototype.play = async function () {
      this.dispatchEvent(new Event("playing"));
    };
  });
  for (const section of ["food", "workout"]) {
    await page.goto("/client/" + section);
    const skip = page.getByRole("button", { name: "Skip intro" });
    await skip.click();
    await expect(skip).toHaveCount(0);
    await expect(page.locator(".set.done")).toHaveCount(0);
    await page.reload();
    await expect(page.locator(".section-intro video")).toHaveCount(1);
    await expect(page.locator(".section-intro video")).not.toHaveAttribute("src", /.+/);
    expect(await page.evaluate(key => localStorage.getItem(key), "rdh:intro:v2:" + section)).toBe("seen");
  }
});

test("less movement skips the download and native taps follow the user's preference", async ({ page }) => {
  const clips: string[] = [];
  page.on("request", req => { if (req.url().endsWith(".mp4")) clips.push(req.url()); });
  await page.addInitScript(() => {
    localStorage.setItem("rdh:feedback-settings:v1", JSON.stringify({ reducedMotion: true, haptics: !location.search }));
    Object.assign(window, { rdhTap: { postMessage: (kind: string) => {
      if (kind === "setComplete") document.body.dataset.pulse = kind;
    } } });
  });
  await page.goto("/client/food");
  await page.goto("/client/workout");
  await page.locator(".log-btn").click();
  await expect(page.locator("body")).toHaveAttribute("data-pulse", "setComplete");
  await page.goto("/client/workout?quiet=1");
  await page.locator(".log-btn").click();
  await expect(page.locator(".set.done")).toHaveCount(2);
  await expect(page.locator("body")).not.toHaveAttribute("data-pulse", "setComplete");
  expect(clips).toEqual([]);
});
