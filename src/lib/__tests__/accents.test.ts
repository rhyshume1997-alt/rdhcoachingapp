import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ACCENT_DEFS, ACCENTS, accentCss, contrast, DEFAULT_ACCENT, over, prefProblem, SURFACES, WASH } from "@/lib/accents";

const THEMES = ["light", "dark"] as const;
const TEXT = 4.5; // WCAG AA, normal text
const GRAPHIC = 3; // WCAG AA, large text and graphical objects

/** Every pairing an accent is used in, with the floor it has to clear. */
function pairs(a: (typeof ACCENTS)[number], t: (typeof THEMES)[number]) {
  const d = ACCENT_DEFS[a], x = d[t], s = SURFACES[t];
  const wash = over(x.accent, WASH[t][0], s.bg), wash2 = over(x.accent, WASH[t][1], s.bg);
  return [
    // text on accent fills: buttons, the done day, selection
    { what: "on-accent on accent", ratio: contrast(x.onAccent, x.accent), min: TEXT },
    { what: "on-accent on accent-hi (hover)", ratio: contrast(x.onAccent, x.hi), min: TEXT },
    // accent-ink as text on the page surfaces
    { what: "accent-ink on --bg", ratio: contrast(x.ink, s.bg), min: TEXT },
    { what: "accent-ink on --bg-2", ratio: contrast(x.ink, s.bg2), min: TEXT },
    { what: "accent-ink on --raise", ratio: contrast(x.ink, s.raise), min: TEXT },
    { what: "accent-ink on --raise-2", ratio: contrast(x.ink, s.raise2), min: TEXT },
    // chips and selected rows: accent-ink or ink on the wash
    { what: "accent-ink on accent-wash", ratio: contrast(x.ink, wash), min: TEXT },
    { what: "ink on accent-wash-2", ratio: contrast(s.ink, wash2), min: TEXT },
    // reading moments are on paper, which is light in both themes
    { what: "paper-accent on --paper", ratio: contrast(d.paper, s.paper), min: TEXT },
    // graphical: the button's pressable edge and accent strokes (icons, focus ring, rules) on the page
    { what: "accent-edge on --bg (graphic)", ratio: contrast(x.edge, s.bg), min: GRAPHIC },
    { what: "accent-ink stroke on --raise-2 (graphic)", ratio: contrast(x.ink, s.raise2), min: GRAPHIC },
  ];
}

describe("accent colours", () => {
  for (const a of ACCENTS) {
    for (const t of THEMES) {
      it(`${a} in ${t} clears WCAG AA on every pairing`, () => {
        const low = pairs(a, t).filter((p) => p.ratio < p.min).map((p) => `${p.what}: ${p.ratio.toFixed(2)} < ${p.min}`);
        expect(low).toEqual([]);
      });
    }
  }

  it("prints the table (for the design doc)", () => {
    const rows = ACCENTS.flatMap((a) => THEMES.map((t) => {
      const p = pairs(a, t);
      return `${a.padEnd(6)} ${t.padEnd(5)} ${p.map((x) => x.ratio.toFixed(1)).join(" ")}`;
    }));
    expect(rows).toHaveLength(ACCENTS.length * 2);
  });

  it("keeps the default the same as globals.css, and the surfaces the same as the tokens", () => {
    const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");
    const block = (sel: RegExp) => css.slice(css.search(sel), css.indexOf("}", css.search(sel)));
    const light = block(/:root\{/), dark = block(/:root\[data-theme="dark"\]\{/);
    const val = (b: string, name: string) => b.match(new RegExp(`--${name}:([^;]+);`))?.[1]?.trim().toUpperCase();
    const blue = ACCENT_DEFS[DEFAULT_ACCENT];
    for (const [b, x, s] of [[light, blue.light, SURFACES.light], [dark, blue.dark, SURFACES.dark]] as const) {
      expect(val(b, "accent")).toBe(x.accent);
      expect(val(b, "accent-hi")).toBe(x.hi);
      expect(val(b, "accent-edge")).toBe(x.edge);
      expect(val(b, "accent-ink")).toBe(x.ink);
      expect(val(b, "on-accent")).toBe(x.onAccent);
      expect(val(b, "bg")).toBe(s.bg);
      expect(val(b, "bg-2")).toBe(s.bg2);
      expect(val(b, "raise")).toBe(s.raise);
      expect(val(b, "raise-2")).toBe(s.raise2);
      expect(val(b, "paper")).toBe(s.paper);
      expect(val(b, "ink")).toBe(s.ink);
    }
    expect(val(light, "paper-accent")).toBe(blue.paper);
  });

  it("never touches the fixed colours", () => {
    const css = accentCss();
    for (const fixed of ["--ok", "--on-ok", "--rag-", "--attention", "--calm", "--warm", "--sand", "--paper:", "--paper-ink", "--ink:", "--bg"]) {
      expect({ fixed, found: css.includes(fixed) }).toEqual({ fixed, found: false });
    }
    for (const a of ACCENTS.filter((x) => x !== DEFAULT_ACCENT)) expect(css).toContain(`:root[data-accent="${a}"]`);
  });

  it("stays clear of the success green and the RAG colours", () => {
    // hue distance in degrees from the colours an accent must never be mistaken for
    const hue = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
      if (d === 0) return 0;
      const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
      return (h * 60 + 360) % 360;
    };
    const dist = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
    const avoid = { ok: "#5E9E78", ragRed: "#A8432F", ragAmber: "#8A5A00", attention: "#A84F2A" };
    for (const a of ACCENTS) {
      for (const [name, c] of Object.entries(avoid)) {
        expect({ a, name, far: dist(hue(ACCENT_DEFS[a].light.accent), hue(c)) >= 25 }).toEqual({ a, name, far: true });
      }
      // and nothing purple (roughly 260 to 320 degrees)
      const h = hue(ACCENT_DEFS[a].light.accent);
      expect({ a, purple: h > 255 && h < 325 }).toEqual({ a, purple: false });
    }
  });

  it("matches the list Postgres allows", () => {
    const sql = readFileSync(join(process.cwd(), "db/migrations/0030_user_prefs.sql"), "utf8");
    const list = sql.match(/accent in \(([^)]+)\)/)?.[1]?.split(",").map((s) => s.trim().replace(/'/g, ""));
    expect(list).toEqual([...ACCENTS]);
  });
});

describe("pref validation", () => {
  it("takes a colour, a theme or both", () => {
    expect(prefProblem({ accent: "teal" })).toBeNull();
    expect(prefProblem({ theme: "dark" })).toBeNull();
    expect(prefProblem({ accent: "rose", theme: "system" })).toBeNull();
  });
  it("turns away anything else", () => {
    expect(prefProblem({ accent: "purple" })).toMatch(/isn't one of the choices/);
    expect(prefProblem({ accent: "#6A93D5" })).toMatch(/isn't one of the choices/);
    expect(prefProblem({ theme: "sepia" })).toMatch(/light, dark/);
    expect(prefProblem({})).toBeTruthy();
    expect(prefProblem(null)).toBeTruthy();
    expect(prefProblem("teal")).toBeTruthy();
    expect(prefProblem({ accent: "teal", userId: "someone-else" })).toBeTruthy();
  });
});
