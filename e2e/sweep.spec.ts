import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";

/**
 * The button sweep: visits every route under the role's prefix (found from src/app/**\/page.tsx),
 * presses every button, tab, toggle, select and form on it with safe synthetic input, and records
 * what goes wrong. Runs on a phone (390px) and a laptop (1280px), in light and dark, and for
 * clients on a bigger laptop (1440px) too; on the client side it checks the tabs are along the
 * bottom on a phone and a side nav from 1024px up.
 *
 * Live:  SWEEP_BASE=http://localhost:3211 \
 *          npx playwright test --project sweep          (seed first: scripts/qa/seed-sweep.mjs)
 * Demo:  SWEEP_BASE=http://localhost:3212 SWEEP_MODE=demo npx playwright test --project sweep
 *
 * Reports go to sweep-report/*.json (gitignored). A test fails if its combination found anything.
 */

const BASE = process.env.SWEEP_BASE ?? "";
const MODE = (process.env.SWEEP_MODE ?? "live") as "live" | "demo";
const AUTH = process.env.SWEEP_AUTH ?? join(tmpdir(), "rdh-sweep-auth.json");
const ONLY = process.env.SWEEP_ONLY ? new RegExp(process.env.SWEEP_ONLY) : null; // limit to some routes
const MAX_CONTROLS = Number(process.env.SWEEP_MAX ?? 80);
// not under test-results: Playwright empties that at the start of every run
const OUT = process.env.SWEEP_OUT ?? "sweep-report";

type Finding = { kind: string; route: string; detail: string };
type Auth = { cookieName: string; tokens: Record<string, string>; ids: Record<string, string | null> };

/* ------------------------------ routes from the app folder ------------------------------ */

function pagePatterns(): string[] {
  const root = join(process.cwd(), "src", "app");
  const out: string[] = [];
  const walk = (d: string) => {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (f === "page.tsx") {
        const segs = relative(root, d).split(sep).filter((s) => s && !/^\(.*\)$/.test(s));
        out.push("/" + segs.join("/"));
      }
    }
  };
  walk(root);
  return out.map((p) => (p === "/" ? "/" : p.replace(/\/$/, ""))).sort();
}
const toRegex = (pattern: string) => new RegExp("^" + pattern.replace(/\[[^\]]+\]/g, "[^/]+") + "/?$");
const patternOf = (path: string, patterns: string[]) => {
  // most specific first: fewer dynamic segments wins
  const hits = patterns.filter((p) => toRegex(p).test(path)).sort((a, b) => (a.match(/\[/g)?.length ?? 0) - (b.match(/\[/g)?.length ?? 0));
  return hits[0] ?? null;
};

/* ------------------------------ what each role is ------------------------------ */

const ROLES = MODE === "live"
  ? [
      // the rail's own pages are roots; everything under them needs a back link
      { role: "rhys", prefix: "/rhys", token: "rhys", tabRoots: ["/rhys", "/rhys/clients", "/rhys/check-ins", "/rhys/bookings", "/rhys/goals", "/rhys/templates", "/rhys/updates", "/rhys/library", "/rhys/proof", "/rhys/automations", "/rhys/setup", "/rhys/exercises", "/rhys/volume", "/rhys/insights", "/rhys/settings"] },
      { role: "client", prefix: "/app", token: "sam", tabRoots: ["/app", "/app/train", "/app/food", "/app/progress", "/app/check-in"] },
    ]
  : [
      // every demo coach page sits in the workspace rail
      { role: "coach", prefix: "/coach", token: "", tabRoots: ["/coach", "/coach/automations", "/coach/bookings", "/coach/business", "/coach/content", "/coach/goals", "/coach/integrations", "/coach/library", "/coach/onboarding", "/coach/plans", "/coach/setup", "/coach/updates"] },
      { role: "client", prefix: "/client", token: "", tabRoots: ["/client", "/client/workout", "/client/food", "/client/progress", "/client/coach"] },
    ];
const VIEWS = [
  { name: "phone", width: 390, height: 844, mobile: true },
  { name: "laptop", width: 1280, height: 800, mobile: false },
  // a bigger laptop: the client side only (the coach side is laptop-first and checked at 1280)
  { name: "wide", width: 1440, height: 900, mobile: false },
];
const THEMES = ["light", "dark"] as const;

/** never pressed: they end the session or can't be taken back */
const NEVER = /^(sign out|sign them out|log out|sign out everywhere|remove|forget this phone|delete|give notice|end coaching|turn off notifications)\b/i;
/** sign-in links and other people's pages: not part of a role's sweep */
const SKIP_PATH = /^\/(signin|setup|invite|join|login|api)\b/;

/* ------------------------------ in-page helpers ------------------------------ */

const INIT = (theme: string) => `
  try { localStorage.setItem("rdh:theme:v1", ${JSON.stringify(theme)}); } catch (e) {}
  window.__mut = 0;
  const start = () => new MutationObserver((m) => { window.__mut += m.length; }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
`;

const CONTROL_SEL = [
  "button", "[role=button]", "[role=tab]", "[role=radio]", "[role=switch]", "[role=checkbox]", "[role=menuitem]",
  "input[type=checkbox]", "input[type=radio]", "select", "summary",
].join(",");

async function settle(page: Page, ms = 350) {
  await page.waitForLoadState("domcontentloaded").catch(() => {});
  await page.waitForTimeout(ms);
}

/** Layout checks: overflow at the page's width, cut-off text, small hit areas, covered controls. */
async function layoutChecks(page: Page, phone: boolean) {
  return page.evaluate((phone) => {
    const out: { kind: string; detail: string }[] = [];
    const vw = document.documentElement.clientWidth;
    const desc = (el: Element) => {
      const t = (el.getAttribute("aria-label") || (el as HTMLElement).innerText || el.getAttribute("title") || "").trim().replace(/\s+/g, " ").slice(0, 50);
      return `${el.tagName.toLowerCase()}${el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : ""} "${t}"`;
    };
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return false;
      if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true, contentVisibilityAuto: true })) return false;
      if (el.closest("details:not([open])") && !el.closest("summary")) return false;
      const s = getComputedStyle(el);
      return s.visibility !== "hidden" && s.display !== "none" && Number(s.opacity) > 0.05 && !el.closest("[aria-hidden=true],[inert]");
    };
    const scrollsX = (el: Element | null): boolean => {
      for (let p = el?.parentElement; p; p = p.parentElement) {
        const s = getComputedStyle(p);
        if ((s.overflowX === "auto" || s.overflowX === "scroll" || s.overflowX === "hidden" || s.overflowX === "clip") && p !== document.body && p !== document.documentElement) return true;
      }
      return false;
    };
    if (document.documentElement.scrollWidth > vw + 1) {
      // find the widest offender
      let worst: Element | null = null, right = vw;
      for (const el of document.body.querySelectorAll("*")) {
        const r = el.getBoundingClientRect();
        if (r.right > right + 1 && visible(el) && !scrollsX(el)) { right = r.right; worst = el; }
      }
      out.push({ kind: "overflow", detail: `page is ${document.documentElement.scrollWidth}px wide at ${vw}px${worst ? `; widest: ${desc(worst)} to ${Math.round(right)}px` : ""}` });
    }
    // cut-off text: clipped with no ellipsis
    for (const el of document.body.querySelectorAll("button,a,label,h1,h2,h3,p,span,div,td,th")) {
      const h = el as HTMLElement;
      // .sr-only is the visually hidden label for screen readers: clipped on purpose
      if (!visible(h) || h.children.length > 2 || h.closest(".sr-only")) continue;
      const s = getComputedStyle(h);
      if ((s.overflow === "hidden" || s.overflowX === "hidden") && s.textOverflow !== "ellipsis" && h.scrollWidth > h.clientWidth + 2 && (h.innerText || "").trim().length > 0) {
        out.push({ kind: "cut-off", detail: `${desc(h)} is ${h.scrollWidth}px of text in ${h.clientWidth}px` });
      }
    }
    // hit areas
    // 44px on a phone (fingers); 24px with a mouse, the WCAG 2.5.8 floor
    const MIN = phone ? 44 : 24;
    const ctrls = [...document.querySelectorAll("a[href],button,select,input:not([type=hidden]),textarea,summary,[role=button],[role=tab],[role=radio],[role=switch],[role=checkbox]")];
    for (const el of ctrls) {
      if (!visible(el) || (el as HTMLElement).closest(".proto-bar")) continue;
      // Rhys's previews of a client screen (.cs-phone) copy that screen at a smaller size; the
      // client's own screen is what gets checked, in the client sweep
      if ((el as HTMLElement).closest(".cs-phone")) continue;
      let r = el.getBoundingClientRect();
      const inp = el as HTMLInputElement;
      // a tick box, switch or hidden file picker is pressed through its label too (wrapping it, or for= its id)
      if (inp.type === "checkbox" || inp.type === "radio" || inp.type === "file") {
        const lab = [...(inp.labels ?? [])].map((l) => l.getBoundingClientRect()).sort((a, b) => b.height - a.height)[0];
        if (lab && lab.height > r.height) r = lab;
      }
      // a ::before/::after that stretches the hit area counts
      let w = r.width, h = r.height;
      for (const pse of ["::after", "::before"]) {
        const ps = getComputedStyle(el, pse);
        if (ps.content !== "none" && ps.position === "absolute") {
          const n = (v: string) => (v.endsWith("px") ? -Math.min(0, parseFloat(v)) : 0);
          h = Math.max(h, r.height + n(ps.top) + n(ps.bottom));
          w = Math.max(w, r.width + n(ps.left) + n(ps.right));
        }
      }
      // inline links inside running text are exempt (WCAG 2.5.8)
      // (a text-style button inside a sentence counts as a link here)
      const inText = (el.tagName === "A" && getComputedStyle(el).display === "inline") || (!phone && el.classList.contains("lv-link"));
      if (inText && el.parentElement
        && (/^(P|LI|SPAN|SMALL|DD|TD)$/.test(el.parentElement.tagName) || (el.parentElement.textContent ?? "").length > (el.textContent ?? "").length + 30)) continue;
      // day cells in a week grid can be a little narrower: 7 columns have to fit a phone, and the
      // gaps between them keep each one clear (the spacing exception in WCAG 2.5.8)
      if (w >= 38 && h >= MIN - 0.5 && el.closest("[role=grid]")) continue;
      if (h < MIN - 0.5 || (w < MIN - 0.5 && el.tagName !== "INPUT" && el.tagName !== "TEXTAREA" && el.tagName !== "SELECT")) {
        out.push({ kind: "small-hit", detail: `${desc(el)} ${Math.round(w)}×${Math.round(h)}` });
      }
    }
    // controls in view that something else sits on top of
    for (const el of ctrls) {
      if (!visible(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.bottom <= 0 || r.top >= innerHeight || r.right <= 0 || r.left >= vw) continue;
      // scrolled out of sight inside its own scrolling box (a list with a max height): not covered
      let clipped = false;
      for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
        const s = getComputedStyle(a);
        if (!/(auto|scroll|hidden)/.test(s.overflowY + s.overflowX)) continue;
        const ar = a.getBoundingClientRect();
        const cy = r.top + r.height / 2, cx = r.left + r.width / 2;
        if (cy < ar.top || cy > ar.bottom || cx < ar.left || cx > ar.right) { clipped = true; break; }
      }
      if (clipped) continue;
      const x = Math.min(vw - 1, Math.max(0, r.left + r.width / 2)), y = Math.min(innerHeight - 1, Math.max(0, r.top + r.height / 2));
      const top = document.elementFromPoint(x, y);
      if (!top || el.contains(top) || top.contains(el) || el.closest("label")?.contains(top) || top.closest("label")?.contains(el)) continue;
      // fixed bars cover what scrolls under them; that's only a problem at the end of the page
      // (sticky save bars too: they ride over the editor on purpose, and the bottom-of-page check
      // below still catches anything they'd hide for good)
      let pinned = false;
      for (let e: Element | null = top; e && e !== document.body; e = e.parentElement) { const pos = getComputedStyle(e).position; if (pos === "fixed" || pos === "sticky") { pinned = true; break; } }
      if (pinned || top.closest(".tabbar,.toast-wrap,.live-sync,[role=status]")) continue;
      out.push({ kind: "covered", detail: `${desc(el)} is under ${desc(top)}` });
    }
    void phone;
    return out;
  }, phone);
}

/** Is there a way back or onward: the tab bar, Rhys's rail, or a back link. */
async function hasWayOut(page: Page) {
  return page.evaluate(() => {
    const vis = (el: Element | null) => !!el && el.getBoundingClientRect().width > 0;
    return vis(document.querySelector(".tabbar")) || vis(document.querySelector("[data-back],.ui-back,.back-link"))
      || [...document.querySelectorAll("a")].some((a) => vis(a) && /^(‹|←|back\b)/i.test((a.getAttribute("aria-label") || a.textContent || "").trim()));
  });
}
async function hasRail(page: Page) {
  return page.evaluate(() => [...document.querySelectorAll(".rail,.tabbar,.pn-bar")].some((r) => r.getBoundingClientRect().width > 0));
}

/** Tab through the page: focus must keep moving, and never sit stuck outside a dialog. */
async function focusTrap(page: Page) {
  await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur(); window.scrollTo(0, 0); });
  const seen: string[] = [];
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press("Tab");
    seen.push(await page.evaluate(() => {
      const a = document.activeElement;
      if (!a || a === document.body) return "body";
      const all = [...document.querySelectorAll("*")];
      return `${a.tagName}#${all.indexOf(a)}${a.closest("[role=dialog]") ? "@dialog" : ""}`;
    }));
  }
  const last = seen.slice(-12);
  const uniq = new Set(last);
  const focusables = await page.evaluate(() => document.querySelectorAll("a[href],button:not([disabled]),input:not([type=hidden]):not([disabled]),select,textarea,[tabindex]:not([tabindex='-1'])").length);
  if (uniq.size <= 2 && focusables > 4 && !last.some((s) => s.endsWith("@dialog")) && !last.every((s) => s === "body")) return `focus loops between ${[...uniq].join(", ")} of ${focusables} focusable`;
  return null;
}

/** Fill whatever's empty in a form with safe, made-up values. Returns what was filled. */
async function fillForm(page: Page, formHandle: import("@playwright/test").ElementHandle<Element>) {
  return formHandle.evaluate((form) => {
    const filled: string[] = [];
    const set = (el: HTMLInputElement | HTMLTextAreaElement, v: string) => {
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, v);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      filled.push(el.name || el.getAttribute("aria-label") || el.id || el.type);
    };
    for (const el of form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input,textarea")) {
      if (el.disabled || el.readOnly || el.value || el.getBoundingClientRect().width === 0) continue;
      const t = (el as HTMLInputElement).type;
      if (["hidden", "file", "password", "checkbox", "radio", "submit", "button", "range", "color"].includes(t)) continue;
      const today = new Date().toISOString().slice(0, 10);
      const min = (el as HTMLInputElement).min;
      const v = t === "email" ? "qa.sweep@example.test" : t === "number" ? (min && Number(min) > 1 ? min : "2") : t === "date" ? today : t === "time" ? "10:00"
        : t === "tel" ? "07700900123" : t === "url" ? "https://example.com/qa" : (el as HTMLInputElement).inputMode === "numeric" || (el as HTMLInputElement).inputMode === "decimal" ? "2" : el.tagName === "TEXTAREA" ? "QA sweep note" : "QA sweep";
      set(el, v.slice(0, el.maxLength > 0 ? el.maxLength : 200));
    }
    return filled;
  });
}

/* ------------------------------ the sweep of one page ------------------------------ */

async function sweepPage(page: Page, url: string, route: string, push: (f: Omit<Finding, "route">) => void, posts: { n: number; actions: string[] }, seenChrome: Set<string>) {
  const sig = async () => page.evaluate(() => {
    const w = window as unknown as { __mut: number };
    return { mut: w.__mut, url: location.pathname + location.search, dialogs: document.querySelectorAll("[role=dialog],[role=alertdialog],dialog[open],.sheet").length, focus: document.activeElement?.outerHTML.slice(0, 80) ?? "" };
  });
  const handles = async () => page.$$(CONTROL_SEL);
  let list = await handles();
  const total = Math.min(list.length, MAX_CONTROLS);
  const done = new Set<string>();
  for (let i = 0; i < total; i++) {
    list = await handles();
    const el = list[i];
    if (!el) break;
    const info = await el.evaluate((e) => {
      const r = e.getBoundingClientRect();
      const s = getComputedStyle(e);
      const name = (e.getAttribute("aria-label") || (e as HTMLElement).innerText || (e as HTMLInputElement).value || e.getAttribute("title") || "").trim().replace(/\s+/g, " ").slice(0, 60);
      const form = e.closest("form");
      const type = (e as HTMLButtonElement).type;
      return {
        name, tag: e.tagName, type, role: e.getAttribute("role") ?? "",
        visible: r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none" && !e.closest("[aria-hidden=true],[inert]")
          && e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && !(e.closest("details:not([open])") && !e.closest("summary")),
        disabled: (e as HTMLButtonElement).disabled || e.getAttribute("aria-disabled") === "true",
        submit: !!form && e.tagName === "BUTTON" && type === "submit",
        inForm: !!form, external: !!e.closest("a[target=_blank]"), proto: !!e.closest(".proto-bar,.proto-reset"), // demo scaffolding: reset reloads the page
        chrome: !!e.closest(".rail,.tabbar,.app-top,.cs-rail,.pn-bar,.pn-sheet"),
      };
    }).catch(() => null);
    if (!info || !info.visible || info.disabled || info.proto) continue;
    const key = `${info.tag}:${info.role}:${info.name}`;
    if (done.has(key)) continue; // the same control repeated down a list: once is enough
    done.add(key);
    // the rail and the tab bar are the same on every page: press them once per run
    if (info.chrome) { if (seenChrome.has(key)) continue; seenChrome.add(key); }
    if (NEVER.test(info.name)) continue;
    if (process.env.SWEEP_TRACE) console.log(`[sweep]   ${new Date().toISOString().slice(11, 19)} control ${info.tag} "${info.name}"`);

    if (info.tag === "SELECT") {
      const changed = await el.evaluate((s) => {
        const sel = s as HTMLSelectElement;
        const opts = [...sel.options].filter((o) => !o.disabled);
        const next = opts.find((o) => o.value !== sel.value);
        if (!next) return false;
        sel.value = next.value;
        sel.dispatchEvent(new Event("change", { bubbles: true }));
        return true;
      }).catch(() => false);
      if (changed) await settle(page, 500);
      if (new URL(page.url()).pathname + new URL(page.url()).search !== url) await page.goto(url).then(() => settle(page)).catch(() => {});
      continue;
    }

    let filled: string[] = [];
    if (info.submit) {
      const form = await el.evaluateHandle((e) => e.closest("form")!);
      filled = await fillForm(page, form as import("@playwright/test").ElementHandle<Element>).catch(() => []);
    }
    const before = await sig();
    const p0 = posts.n;
    // a submit gets a quick double tap: the second one must not send it again
    const dbl = info.submit;
    try {
      if (dbl) {
        await el.evaluate((b) => { (b as HTMLElement).click(); setTimeout(() => (b as HTMLElement).click(), 40); });
      } else {
        await el.click({ timeout: 1500 });
      }
    } catch (e) {
      push({ kind: "unclickable", detail: `"${info.name}" (${info.tag.toLowerCase()}): ${(e as Error).message.split("\n")[0]}` });
      continue;
    }
    if (process.env.SWEEP_TRACE) console.log(`[sweep]     ${new Date().toISOString().slice(11, 19)} clicked`);
    await settle(page, 220);
    // busy labels must clear
    const busyText = await el.evaluate((b) => (b as HTMLElement).innerText?.trim() ?? "").catch(() => "");
    if (/(…|\.\.\.)$/.test(busyText)) {
      await page.waitForFunction((b) => !/(…|\.\.\.)$/.test((b as HTMLElement).innerText?.trim() ?? ""), el, { timeout: 6000 }).catch(() => {});
      const still = await el.evaluate((b) => (b as HTMLElement).innerText?.trim() ?? "").catch(() => "");
      if (/(…|\.\.\.)$/.test(still)) push({ kind: "stuck-busy", detail: `"${info.name}" still says "${still}" after 6s` });
    }
    if (process.env.SWEEP_TRACE) console.log(`[sweep]     ${new Date().toISOString().slice(11, 19)} sig`);
    const after = await sig().catch(() => null);
    if (dbl) {
      const sent = posts.actions.slice(p0);
      const dup = sent.find((a, k) => sent.indexOf(a) !== k);
      if (dup) push({ kind: "double-submit", detail: `"${info.name}" sent ${dup} twice on a double tap` });
      // an error shown must keep what was typed
      if (filled.length && after && after.url === before.url) {
        const lost = await page.evaluate((names) => {
          const err = document.querySelector("[role=alert],.err,.lv-err,.auth-err,.lv-msg.err");
          if (!err || !(err.textContent ?? "").trim()) return [];
          return names.filter((n) => { const f = document.querySelector<HTMLInputElement>(`[name="${n}"]`); return f && f.isConnected && f.value === ""; });
        }, filled).catch(() => []);
        if (lost.length) push({ kind: "lost-input", detail: `"${info.name}" showed an error and emptied ${lost.join(", ")}` });
      }
    }
    if (!after) continue;
    const nothing = after.mut === before.mut && after.url === before.url && posts.n === p0 && after.focus === before.focus && after.dialogs === before.dialogs;
    if (nothing && info.tag !== "SUMMARY" && !info.external) push({ kind: "does-nothing", detail: `"${info.name}" (${info.tag.toLowerCase()}${info.role ? ` role=${info.role}` : ""})` });

    // a sheet or dialog opened: it must close with Escape
    if (after.dialogs > before.dialogs) {
      await page.keyboard.press("Escape");
      // a sheet slides away before it leaves the page: give its exit time to finish
      const gone = (n: number) => page.waitForFunction((n) => document.querySelectorAll("[role=dialog],[role=alertdialog],dialog[open],.sheet").length <= n, n, { timeout: 1500 }).then(() => true, () => false);
      if (!(await gone(before.dialogs))) {
        push({ kind: "no-escape", detail: `what "${info.name}" opens doesn't close with Escape` });
        // try a close button, then the backdrop (never wait forever on a control that's leaving)
        const x = page.locator("[role=dialog] button[aria-label^=Close], [role=dialog] button:has-text('×'), .sheet button[aria-label^=Close]").first();
        if (await x.isVisible().catch(() => false)) await x.click({ timeout: 1500 }).catch(() => {});
        else await page.mouse.click(5, 5);
        await gone(before.dialogs);
        const again = await sig().catch(() => null);
        if (again && again.dialogs > before.dialogs) {
          push({ kind: "no-close", detail: `what "${info.name}" opens has no × or backdrop that closes it` });
          await page.goto(url).then(() => settle(page)).catch(() => {});
        }
      }
    }
    if (after.url !== url && (await sig().catch(() => null))?.url !== url) {
      await page.goto(url).then(() => settle(page)).catch(() => {});
    }
  }
}

/* ------------------------------ one role × width × theme ------------------------------ */

async function run(browser: Browser, role: (typeof ROLES)[number], view: (typeof VIEWS)[number], theme: string) {
  const findings: Finding[] = [];
  const patterns = pagePatterns().filter((p) => p === role.prefix || p.startsWith(role.prefix + "/"));
  const ctx: BrowserContext = await browser.newContext({
    baseURL: BASE, viewport: { width: view.width, height: view.height }, isMobile: view.mobile, hasTouch: view.mobile,
    colorScheme: theme === "dark" ? "dark" : "light", serviceWorkers: "block",
  });
  await ctx.addInitScript(INIT(theme));
  // nothing real leaves the machine
  await ctx.route(/^https:\/\/(?!localhost)/, (r) => r.abort());
  if (MODE === "live") {
    const auth = JSON.parse(readFileSync(AUTH, "utf8")) as Auth;
    await ctx.addCookies([{ name: auth.cookieName, value: auth.tokens[role.token]!, url: BASE }]);
  }
  const page = await ctx.newPage();
  page.setDefaultTimeout(5000); // nothing in the sweep waits forever
  page.setDefaultNavigationTimeout(20000);
  let route = "";
  const push = (f: Omit<Finding, "route">) => findings.push({ ...f, route });
  const posts = { n: 0, actions: [] as string[] };
  const seenChrome = new Set<string>();
  const file = join(OUT, `${MODE}-${role.role}-${view.name}-${theme}.json`);
  mkdirSync(OUT, { recursive: true });
  const save = () => writeFileSync(file, JSON.stringify([...new Map(findings.map((f) => [`${f.kind}|${f.route}|${f.detail}`, f])).values()], null, 2));
  page.on("console", (m) => { if (m.type() === "error" && !/supreme-\d+.*woff2|Failed to load resource: the server responded with a status of 404 \(Not Found\)$/.test(m.text() + "")) push({ kind: "console", detail: m.text().slice(0, 300) }); });
  page.on("pageerror", (e) => push({ kind: "page-error", detail: e.message.slice(0, 300) }));
  page.on("dialog", (d) => { push({ kind: "native-dialog", detail: `${d.type()}: ${d.message().slice(0, 120)}` }); void d.dismiss(); });
  page.on("request", (r) => {
    if (r.method() !== "POST") return;
    posts.n++;
    posts.actions.push(`${new URL(r.url()).pathname}#${r.headers()["next-action"] ?? ""}:${(r.postData() ?? "").slice(0, 200)}`);
  });
  page.on("response", (r) => {
    const u = new URL(r.url());
    if (r.status() >= 400 && u.origin === new URL(BASE).origin && !/\/fonts\/supreme-/.test(u.pathname)) push({ kind: "http", detail: `${r.status()} ${r.request().method()} ${u.pathname}` });
  });

  const queue: string[] = patterns.filter((p) => !p.includes("[")).map((p) => p);
  const visited = new Map<string, string>(); // pattern -> url
  const linkChecked = new Set<string>();
  while (queue.length) {
    const url = queue.shift()!;
    const pat = patternOf(url.split("?")[0]!, patterns);
    if (!pat || visited.has(pat)) continue;
    if (ONLY && !ONLY.test(url)) { visited.set(pat, url); continue; }
    visited.set(pat, url);
    route = url;
    if (process.env.SWEEP_TRACE) console.log(`[sweep] ${new Date().toISOString().slice(11, 19)} ${url}`);
    const res = await page.goto(url).catch((e) => { push({ kind: "goto", detail: String(e).slice(0, 200) }); return null; });
    await settle(page, 600);
    if (res && res.status() >= 400) push({ kind: "status", detail: `${res.status()} on open` });
    const landed = new URL(page.url()).pathname;
    if (!landed.startsWith(role.prefix)) { push({ kind: "redirect", detail: `sent to ${landed}` }); continue; }
    if (landed !== url.split("?")[0]) visited.set(patternOf(landed, patterns) ?? landed, landed);

    // links: queue the role's own pages, check the rest answer
    const links = await page.$$eval("a[href]", (as) => as.map((a) => ({ href: (a as HTMLAnchorElement).href, raw: a.getAttribute("href") ?? "", text: (a.textContent ?? "").trim().slice(0, 40), blank: (a as HTMLAnchorElement).target === "_blank" })));
    for (const l of links) {
      if (!l.raw || l.raw === "#" || l.raw.startsWith("javascript:")) { push({ kind: "dead-link", detail: `"${l.text}" goes nowhere (${l.raw || "empty"})` }); continue; }
      const u = new URL(l.href);
      if (u.origin !== new URL(BASE).origin) continue;
      if (u.pathname.startsWith(role.prefix)) {
        const p = patternOf(u.pathname, patterns);
        if (!p) push({ kind: "dead-link", detail: `"${l.text}" points at ${u.pathname}, which isn't a page` });
        else if (!visited.has(p)) queue.push(u.pathname + u.search);
      } else if (!SKIP_PATH.test(u.pathname) && !linkChecked.has(u.pathname) && !u.pathname.startsWith("/api/")) {
        linkChecked.add(u.pathname);
        const r = await page.request.get(u.pathname, { maxRedirects: 0 }).catch(() => null);
        if (r && r.status() >= 400) push({ kind: "dead-link", detail: `"${l.text}" → ${u.pathname} answers ${r.status()}` });
      }
    }

    // a way back or onward
    const isRoot = role.tabRoots.includes(landed) || landed === role.prefix;
    if (!isRoot) {
      const back = await page.evaluate(() => { const v = (el: Element | null) => !!el && el.getBoundingClientRect().width > 0; return v(document.querySelector("[data-back],.ui-back,.back-link")); });
      if (!back) push({ kind: "no-back", detail: "sub-page with no back arrow" });
    } else if (!(await hasWayOut(page)) && !(await hasRail(page))) push({ kind: "dead-end", detail: "no tab bar, rail or back link" });
    // the client's nav: the tabs along the bottom on a phone, a side nav from 1024px up
    // the workout logger is a focused full screen on purpose (no tabs); it has its own way out
    if (role.role === "client" && isRoot && !landed.endsWith("/workout")) {
      const nav = await page.evaluate(() => {
        const n = document.querySelector(".app .tabbar");
        if (!n) return null;
        const r = n.getBoundingClientRect();
        return { left: r.left, top: r.top, bottom: r.bottom, width: r.width, height: r.height, vw: document.documentElement.clientWidth, vh: innerHeight };
      });
      const side = view.width >= 1024;
      const at = nav ? `${Math.round(nav.width)}×${Math.round(nav.height)} at ${Math.round(nav.left)},${Math.round(nav.top)}` : "";
      if (!nav) push({ kind: "nav", detail: "no tabs or side nav" });
      else if (side && !(nav.left <= 0.5 && nav.top <= 0.5 && nav.height >= nav.vh - 1 && nav.width < 320)) push({ kind: "nav", detail: `expected a side nav at ${view.width}px; it's ${at}` });
      else if (!side && !(Math.abs(nav.bottom - nav.vh) <= 1 && nav.width >= Math.min(nav.vw, 430) - 1 && nav.height < 120)) push({ kind: "nav", detail: `expected the tabs along the bottom at ${view.width}px; they're ${at}` });
    }

    for (const f of await layoutChecks(page, view.mobile)) push(f);
    // and again at the end of the page, where fixed bars sit over the last things
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(150);
    for (const f of (await layoutChecks(page, view.mobile)).filter((x) => x.kind === "covered")) push({ ...f, detail: `${f.detail} (at the bottom)` });
    await page.evaluate(() => window.scrollTo(0, 0));

    const trap = await focusTrap(page).catch(() => null);
    if (trap) push({ kind: "focus-trap", detail: trap });

    if (view.mobile) {
      mkdirSync(join(OUT, "shots"), { recursive: true });
      await page.screenshot({ path: join(OUT, "shots", `${MODE}-${role.role}-${theme}-${url.replace(/[^a-z0-9]+/gi, "_")}.png`), fullPage: true }).catch(() => {});
    }
    await page.goto(url).then(() => settle(page, 300)).catch(() => {});
    await sweepPage(page, url, route, push, posts, seenChrome);
    save();
    // pages reached while sweeping (links the buttons revealed)
    const more = await page.$$eval("a[href]", (as) => as.map((a) => (a as HTMLAnchorElement).href)).catch(() => [] as string[]);
    for (const h of more) {
      const u = new URL(h);
      if (u.origin === new URL(BASE).origin && u.pathname.startsWith(role.prefix)) { const p = patternOf(u.pathname, patterns); if (p && !visited.has(p)) queue.push(u.pathname + u.search); }
    }
  }
  route = "(all)";
  for (const p of patterns) if (!visited.has(p) && !ONLY) push({ kind: "unreached", detail: `${p} wasn't linked from anywhere the sweep went` });
  await ctx.close();
  // one line per distinct problem
  save();
  return [...new Map(findings.map((f) => [`${f.kind}|${f.route}|${f.detail}`, f])).values()];
}

test.describe.configure({ mode: "parallel" });
for (const role of ROLES) {
  for (const view of VIEWS.filter((v) => v.name !== "wide" || role.role === "client")) {
    for (const theme of THEMES) {
      test(`sweep ${MODE} ${role.role} ${view.name} ${theme}`, async ({ browser }) => {
        test.skip(!BASE, "set SWEEP_BASE to a running server");
        test.skip(MODE === "live" && !existsSync(AUTH), "seed first: scripts/qa/seed-sweep.mjs");
        test.setTimeout(90 * 60_000);
        const found = await run(browser, role, view, theme);
        const lines = found.map((f) => `${f.kind.padEnd(14)} ${f.route.padEnd(36)} ${f.detail}`);
        console.log(`\n${role.role} ${view.name} ${theme}: ${found.length} findings\n${lines.join("\n")}`);
        expect(lines).toEqual([]);
      });
    }
  }
}
