import { describe, expect, it } from "vitest";
import { contrast, prefProblem, type Palette } from "../accents";
import { colours, paletteCss, paletteTokens, templates } from "../palettes";

const cases: Palette[] = [
  ...templates.map(([, value]) => value),
  "p-FFFFFF-FFFFFF-FFFFFF", "p-000000-000000-000000", "p-777777-777777-777777",
  "p-00FFFF-FFFF00-FF00FF", "p-FFFFFF-000000-757575",
];

describe("personal colour templates", () => {
  it("only accepts complete hex triples", () => {
    for (const invalid of ["p-FFFFFF-FFFFFF", "p-FFFFFF-000000-ABCDEF;", "p-000000-ZZZZZZ-FFFFFF", "p-000000-FFFFFF-123456\n"]) {
      expect(prefProblem({ accent: invalid })).not.toBeNull();
      expect(paletteCss(invalid as Palette)).toBe("");
    }
  });
  for (const id of cases) {
    it("keeps button and text colours readable for " + id, () => {
      expect(prefProblem({ accent: id })).toBeNull();
      for (const dark of [false, true]) {
        const t = paletteTokens(id, dark);
        expect(t.accent).toBe(colours(id)[2]);
        for (const bg of [t.bg, t.raise, t["raise-2"], t["accent-wash"]]) {
          for (const text of [t.ink, t.muted, t.dim, t["accent-ink"]]) {
            expect(contrast(text, bg)).toBeGreaterThanOrEqual(4.5);
          }
        }
        for (const bg of [t.accent, t["accent-hi"]]) {
          expect(contrast(t["on-accent"], bg)).toBeGreaterThanOrEqual(4.5);
        }
      }
    });
  }
});
