import { expect, test } from "vitest";
import { macroWeek } from "../nutrition/macro-week";

const training = { proteinG: 160, carbsG: 250, fatG: 70, daysPerWeek: 4 };
const rest = { ...training, carbsG: 180, daysPerWeek: 3 };
const targets = { training, rest };
const monday = { ...training, day: "2026-12-14", trained: false, complete: true };

test("empty, incomplete and calories-only days have no accuracy score", () => {
  expect(macroWeek([{ ...monday, complete: false }, { ...monday, carbsG: null }], targets, [1]).percent).toBeNull();
});
test("a scheduled or recorded session uses training macros and exact tolerances count", () => {
  expect(macroWeek([monday, { ...monday, day: "2026-12-15", trained: true, proteinG: 150, carbsG: 265, fatG: 65 },
    { ...monday, day: "2026-12-16", ...rest, fatG: 76 }], targets, [1]))
    .toEqual({ count: 3, hits: 2, percent: 67, protein: 3, carbs: 3, fat: 2 });
});
