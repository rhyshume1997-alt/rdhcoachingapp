import { describe, expect, it } from "vitest";
import { installAdvice, installContext, openInBrowserHref } from "@/domain/coaching/install";

const UA = {
  iosSafari: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
  iosChrome: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1",
  iosFirefox: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/132.0 Mobile/15E148 Safari/605.1.15",
  iosInstagram: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 357.0.0.25.101 (iPhone15,2; iOS 18_1; en_GB; en-GB; scale=3.00; 1179x2556; 659259866)",
  iosFacebook: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/490.0.0.50.106;FBBV/1;FBDV/iPhone15,2]",
  iosGoogle: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) GSA/345.0.690384417 Mobile/15E148 Safari/604.1",
  ipad: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
  androidChrome: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.81 Mobile Safari/537.36",
  androidSamsung: "Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36",
  androidWebView: "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.81 Mobile Safari/537.36",
  androidInstagram: "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.81 Mobile Safari/537.36 Instagram 357.0.0.25.101 Android",
  laptop: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
};

describe("installContext", () => {
  it("reads the phone and browser", () => {
    expect(installContext(UA.iosSafari)).toEqual({ platform: "ios", browser: "safari", inApp: null });
    expect(installContext(UA.iosChrome)).toEqual({ platform: "ios", browser: "chrome", inApp: null });
    expect(installContext(UA.androidChrome)).toEqual({ platform: "android", browser: "chrome", inApp: null });
    expect(installContext(UA.androidSamsung).browser).toBe("samsung");
    expect(installContext(UA.laptop).platform).toBe("other");
  });

  it("spots other apps' built-in browsers", () => {
    expect(installContext(UA.iosInstagram).inApp).toBe("Instagram");
    expect(installContext(UA.iosFacebook).inApp).toBe("Facebook");
    expect(installContext(UA.iosGoogle).inApp).toBe("the Google app");
    expect(installContext(UA.androidInstagram).inApp).toBe("Instagram");
    expect(installContext(UA.androidWebView).inApp).toBe("another app");
    expect(installContext(UA.laptop).inApp).toBeNull();
  });

  it("treats a touch Mac as an iPad", () => {
    expect(installContext(UA.ipad, true).platform).toBe("ios");
    expect(installContext(UA.ipad, false).platform).toBe("other");
  });
});

describe("installAdvice", () => {
  it("gives Safari's taps on iPhone, starting with Share", () => {
    const a = installAdvice(installContext(UA.iosSafari));
    expect(a.kind).toBe("steps");
    if (a.kind !== "steps") return;
    expect(a.steps.map((s) => s.icon)).toEqual(["share", "add", "tick"]);
    expect(a.steps[1]?.text).toContain("Add to Home Screen");
  });

  it("gives Chrome's menu taps on Android", () => {
    const a = installAdvice(installContext(UA.androidChrome));
    expect(a.kind === "steps" && a.steps[0]?.icon).toBe("dots-v");
  });

  it("sends in-app browsers to Safari or Chrome", () => {
    expect(installAdvice(installContext(UA.iosInstagram))).toMatchObject({ kind: "open", browser: "Safari" });
    expect(installAdvice(installContext(UA.androidWebView))).toMatchObject({ kind: "open", browser: "Chrome" });
    expect(installAdvice(installContext(UA.iosFirefox))).toMatchObject({ kind: "open", browser: "Safari" });
  });

  it("tells laptops to use the phone", () => {
    expect(installAdvice(installContext(UA.laptop))).toEqual({ kind: "phone" });
  });

  it("never uses em dashes or exclamation marks", () => {
    for (const ua of Object.values(UA)) {
      const a = installAdvice(installContext(ua));
      const words = JSON.stringify(a);
      expect(words).not.toMatch(/—|!/);
    }
  });
});

describe("openInBrowserHref", () => {
  const page = "https://app.example.test/invite/abc?x=1";
  it("uses Safari's scheme on iPhone", () => {
    expect(openInBrowserHref("ios", page)).toBe("x-safari-https://app.example.test/invite/abc?x=1");
  });
  it("uses a Chrome intent on Android, falling back to the same page", () => {
    const h = openInBrowserHref("android", page)!;
    expect(h.startsWith("intent://app.example.test/invite/abc?x=1#Intent;scheme=https;package=com.android.chrome;")).toBe(true);
    expect(h).toContain(`S.browser_fallback_url=${encodeURIComponent(page)}`);
  });
  it("refuses anything that isn't https", () => {
    expect(openInBrowserHref("ios", "http://app.example.test/")).toBeNull();
    expect(openInBrowserHref("android", "javascript:alert(1)")).toBeNull();
    expect(openInBrowserHref("other", page)).toBeNull();
  });
});
