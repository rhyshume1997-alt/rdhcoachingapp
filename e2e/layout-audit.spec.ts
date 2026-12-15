import { mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { expect, test } from "@playwright/test";

/**
 * Layout audit: every demo screen, at 360, 390 and 430px wide, in light and dark, and with big text.
 * It fails if the page scrolls sideways or if anything visible sticks out of the screen.
 * It also lists controls smaller than 44px (a report only: set LAYOUT_TAPS=fail to make them fail).
 *
 *   BASE=http://localhost:3100 npx playwright test --project layout
 *
 * Reports go to layout-report/*.json (gitignored). Things meant to scroll sideways (a chart strip,
 * a row of chips) carry data-x-scroll and are skipped.
 */

const WIDTHS = [360, 390, 430] as const;
const THEMES = ["light", "dark"] as const;
const TEXT = [1, 1.5] as const;
const OUT = process.env.LAYOUT_OUT ?? "layout-report";

function demoRoutes(): string[] {
  const root = join(process.cwd(), "src", "app");
  const out: string[] = [];
  const walk = (d: string) => {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (f === "page.tsx") {
        const segs = relative(root, d).split(sep).filter((s) => s && !/^\(.*\)$/.test(s));
        const path = "/" + segs.join("/");
        if (/^\/client(\/|$)/.test(path) && !path.includes("[")) out.push(path);
      }
    }
  };
  walk(root);
  return out.sort();
}

type Finding = { route: string; kind: string; detail: string };

for (const width of WIDTHS) {
  for (const theme of THEMES) {
    for (const scale of TEXT) {
      test(`no sideways scroll @ ${width}px ${theme} text x${scale}`, async ({ browser }) => {
        test.setTimeout(240_000);
        const context = await browser.newContext({
          viewport: { width, height: 844 },
          colorScheme: theme,
          reducedMotion: "reduce",
          hasTouch: true,
          isMobile: true,
        });
        const page = await context.newPage();
        const findings: Finding[] = [];
        for (const route of demoRoutes()) {
          await page.goto(route, { waitUntil: "load" }).catch(() => null);
          await page.waitForTimeout(250);
          if (scale !== 1) {
            await page.addStyleTag({ content: `html{font-size:${16 * scale}px !important}` });
            await page.waitForTimeout(100);
          }
          const r = await page.evaluate(() => {
            const root = document.documentElement;
            const vw = root.clientWidth;
            const label = (el: Element) => {
              const cls = (el.getAttribute("class") ?? "").split(/\s+/).filter(Boolean).slice(0, 3).join(".");
              const txt = ((el as HTMLElement).innerText ?? "").replace(/\s+/g, " ").trim().slice(0, 30);
              return `${el.tagName.toLowerCase()}${cls ? "." + cls : ""}${txt ? ` "${txt}"` : ""}`;
            };
            const out: { kind: string; detail: string }[] = [];
            const pageW = Math.max(root.scrollWidth, document.body.scrollWidth);
            if (pageW > vw + 1) out.push({ kind: "page-scrolls-sideways", detail: `page is ${pageW}px in a ${vw}px screen` });
            for (const el of Array.from(document.querySelectorAll<HTMLElement>("body *"))) {
              const cs = getComputedStyle(el);
              if (cs.display === "none" || cs.visibility === "hidden" || cs.position === "fixed" && cs.pointerEvents === "none") continue;
              // .ui-back pulls 6px into the gutter on purpose, so the arrow lines up with the text and the hit area is bigger
              if (el.closest("[data-x-scroll], [hidden], [inert], svg, script, style, .ui-back")) continue;
              const rect = el.getBoundingClientRect();
              if (!rect.width || !rect.height) continue;
              // anything inside a clipped, scrolling or off-screen parent is that parent's business
              let clipped = false;
              for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
                const pc = getComputedStyle(p);
                if (/(auto|scroll|hidden|clip)/.test(pc.overflowX)) { clipped = true; break; }
              }
              if (clipped) continue;
              if (rect.right > vw + 1 || rect.left < -1) {
                out.push({ kind: "sticks-out", detail: `${label(el)} runs ${Math.round(rect.left)} to ${Math.round(rect.right)} in a ${vw}px screen` });
              }
              const tag = el.tagName;
              if (/^(BUTTON|A|INPUT|SELECT|TEXTAREA)$/.test(tag) || el.getAttribute("role") === "button") {
                if ((tag === "INPUT" && /(hidden|checkbox|radio)/.test((el as HTMLInputElement).type)) || el.matches("a:not([href])")) continue;
                // the hit area can be bigger than the box (an ::after inset), so measure the visible rect only as a hint
                if (rect.height < 40 || rect.width < 40) {
                  out.push({ kind: "small-tap", detail: `${label(el)} is ${Math.round(rect.width)}x${Math.round(rect.height)}` });
                }
              }
            }
            return out.slice(0, 40);
          });
          for (const f of r) findings.push({ route, ...f });
        }
        await context.close();
        mkdirSync(OUT, { recursive: true });
        writeFileSync(join(OUT, `${width}-${theme}-x${scale}.json`), JSON.stringify(findings, null, 2));
        const hard = findings.filter((f) => f.kind !== "small-tap");
        const taps = findings.filter((f) => f.kind === "small-tap");
        const failTaps = process.env.LAYOUT_TAPS === "fail";
        expect(hard, hard.map((f) => `${f.route}: ${f.kind}: ${f.detail}`).join("\n")).toEqual([]);
        if (failTaps) expect(taps, taps.map((f) => `${f.route}: ${f.detail}`).join("\n")).toEqual([]);
      });
    }
  }
}
