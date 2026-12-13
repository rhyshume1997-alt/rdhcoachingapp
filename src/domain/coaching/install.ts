/**
 * Putting the app on a phone's home screen. Pure: works out from the browser's user agent which
 * steps to show, and whether the page is inside another app's browser (Instagram, Facebook...),
 * which can't add apps, so the client has to open it in Safari or Chrome first.
 */

export type InstallPlatform = "ios" | "android" | "other";
export type InstallBrowser = "safari" | "chrome" | "samsung" | "firefox" | "edge" | "other";

export interface InstallContext {
  platform: InstallPlatform;
  browser: InstallBrowser;
  /** the app whose built-in browser this is, in words ("Instagram"), or null in a normal browser */
  inApp: string | null;
}

/** `touch` is navigator.maxTouchPoints > 1: iPads say "Macintosh" in their user agent. */
export function installContext(ua: string, touch = false): InstallContext {
  const platform: InstallPlatform = /iPhone|iPad|iPod/i.test(ua) || (touch && /Macintosh/i.test(ua)) ? "ios" : /Android/i.test(ua) ? "android" : "other";
  return { platform, browser: browserOf(ua, platform), inApp: inAppOf(ua, platform) };
}

function browserOf(ua: string, platform: InstallPlatform): InstallBrowser {
  if (platform === "ios") {
    if (/CriOS/.test(ua)) return "chrome";
    if (/FxiOS/.test(ua)) return "firefox";
    if (/EdgiOS/.test(ua)) return "edge";
    return /Safari\//.test(ua) && /Version\//.test(ua) ? "safari" : "other";
  }
  if (/SamsungBrowser/.test(ua)) return "samsung";
  if (/Firefox\//.test(ua)) return "firefox";
  if (/EdgA?\//.test(ua)) return "edge";
  if (/Chrome\//.test(ua)) return "chrome";
  return "other";
}

const IN_APP: [RegExp, string][] = [
  [/\bInstagram\b/, "Instagram"],
  [/FBAN|FBAV|FB_IAB|FBIOS/, "Facebook"],
  [/musical_ly|BytedanceWebview|TikTok/i, "TikTok"],
  [/Snapchat/, "Snapchat"],
  [/LinkedInApp/, "LinkedIn"],
  [/\bGSA\//, "the Google app"],
  [/GmailiOS|\bGmail\b/, "Gmail"],
  [/WhatsApp/i, "WhatsApp"],
];

function inAppOf(ua: string, platform: InstallPlatform): string | null {
  if (platform === "other") return null;
  for (const [re, name] of IN_APP) if (re.test(ua)) return name;
  // an Android WebView ("; wv)") is always some other app's browser
  if (platform === "android" && /;\s?wv\)/.test(ua)) return "another app";
  return null;
}

export type StepIcon = "share" | "dots" | "dots-v" | "menu" | "add" | "tick";
export interface InstallStep { icon: StepIcon; text: string }

export type InstallAdvice =
  /** add it from this browser, with these taps */
  | { kind: "steps"; where: string; steps: InstallStep[]; hint?: string }
  /** this browser can't add apps: open the same page in Safari or Chrome first */
  | { kind: "open"; browser: "Safari" | "Chrome"; why: string }
  /** a laptop: do it on the phone */
  | { kind: "phone" };

export function installAdvice(c: InstallContext): InstallAdvice {
  if (c.platform === "other") return { kind: "phone" };
  const browser = c.platform === "ios" ? "Safari" : "Chrome";
  if (c.inApp) return { kind: "open", browser, why: `You've opened this inside ${c.inApp}, which can't add apps to your home screen.` };
  if (c.platform === "ios") {
    if (c.browser === "safari") return {
      kind: "steps", where: "On iPhone, in Safari",
      steps: [
        { icon: "share", text: "Tap the Share button, the square with an arrow pointing up. Can't see it? Tap the three dots at the bottom first." },
        { icon: "add", text: "Scroll down and tap Add to Home Screen." },
        { icon: "tick", text: "Tap Add. If there's an Open as Web App switch, leave it on." },
      ],
      hint: "No Add to Home Screen? You might be in another app's browser. Tap Open in Safari or the compass, then try again.",
    };
    if (c.browser === "chrome") return {
      kind: "steps", where: "On iPhone, in Chrome",
      steps: [
        { icon: "share", text: "Tap the Share button at the top, next to the address." },
        { icon: "add", text: "Tap Add to Home Screen. You might need to scroll down to find it." },
        { icon: "tick", text: "Tap Add." },
      ],
    };
    return { kind: "open", browser, why: "This browser can't always add apps to an iPhone's home screen. Safari can." };
  }
  if (c.browser === "samsung") return {
    kind: "steps", where: "On Android, in Samsung Internet",
    steps: [
      { icon: "menu", text: "Tap the menu, the three lines at the bottom." },
      { icon: "add", text: "Tap Add page to, then Home screen." },
      { icon: "tick", text: "Tap Add." },
    ],
  };
  if (c.browser === "chrome" || c.browser === "edge" || c.browser === "firefox") return {
    kind: "steps", where: `On Android, in ${c.browser === "chrome" ? "Chrome" : c.browser === "edge" ? "Edge" : "Firefox"}`,
    steps: [
      { icon: "dots-v", text: "Tap the three dots in the top corner." },
      { icon: "add", text: "Tap Install app, or Add to home screen." },
      { icon: "tick", text: "Tap Install." },
    ],
  };
  return { kind: "open", browser, why: "This browser can't add apps to your home screen. Chrome can." };
}

/**
 * A link that opens `href` in the phone's main browser from inside another app's browser:
 * Safari's own scheme on iPhone (iOS 17 and later), an intent for Chrome on Android. Only https.
 */
export function openInBrowserHref(platform: InstallPlatform, href: string): string | null {
  let u: URL;
  try { u = new URL(href); } catch { return null; }
  if (u.protocol !== "https:") return null;
  if (platform === "ios") return `x-safari-${u.href}`;
  if (platform === "android") return `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(u.href)};end`;
  return null;
}
