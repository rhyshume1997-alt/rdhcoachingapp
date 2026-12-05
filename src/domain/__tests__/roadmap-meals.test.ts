import { describe, expect, it } from "vitest";
import { assessAim, assessPhase, overall, position, roadmapProblems, type Phase, type WeekData } from "../coaching/roadmap";
import { checkPlan, compareToTarget, dayTotals, foodSwaps, labelFoodProblems, withSwaps, swapKey } from "../nutrition/meal-plans";
import { COFID_FOODS, foodIndex } from "../nutrition/foods";
import { LIFT_HISTORY } from "@/prototype/from-rhys";
import { MEAL_PLANS, ROADMAPS, WEEKS } from "@/prototype/plans";
import { nutrition, TODAY } from "@/prototype/fixtures";
import raw from "@/data/cofid-foods.json";

const foods = foodIndex();
const jamie = ROADMAPS.c1!;
const growth = jamie.phases.find((p) => p.id === "p5")!;
const wk = (o: Partial<WeekData>): WeekData => ({ weekStart: "2026-01-05", sessionsPlanned: 4, sessionsDone: 4, nutritionDays: 6, stepsAvg: 10000, weightAvg: 80, checkinIn: true, ...o });

describe("roadmap", () => {
  it("knows where today is: Growth block 2, week 6", () => {
    const pos = position(jamie, TODAY);
    expect(pos.phase!.title).toBe("Growth block 2");
    expect(pos.week).toBe(6);
  });

  it("Jamie: mostly on track (one missed session, steps a bit short)", () => {
    const rs = assessPhase(growth, WEEKS.c1!, { today: TODAY, lifts: LIFT_HISTORY, showWeight: true, forClient: true });
    const s = Object.fromEntries(rs.map((r) => [r.aim.kind, r.status]));
    expect(s).toEqual({ sessions: "close", nutrition: "on", steps: "close", weight: "on", checkins: "on", lift: "on" });
    expect(overall(rs)).toBe("mostly");
  });

  it("Callum: needs a look (sessions, steps and a stalled scale)", () => {
    const p = ROADMAPS.c2!.phases[0]!;
    const rs = assessPhase(p, WEEKS.c2!, { today: TODAY, showWeight: true, forClient: false });
    expect(rs.find((r) => r.aim.kind === "sessions")!.status).toBe("off");
    expect(rs.find((r) => r.aim.kind === "weight")!.status).toBe("off");
    expect(overall(rs)).toBe("look");
  });

  it("extra sessions never count: 6 done of 4 planned is the same as 4 of 4", () => {
    const r = assessAim({ id: "s", kind: "sessions" }, [wk({ sessionsDone: 6 }), wk({ sessionsDone: 6 })], { phase: growth, today: TODAY });
    expect(r.headline).toBe("8 of 8 planned sessions, last 2 weeks");
    expect(r.status).toBe("on");
  });

  it("losing weight faster than planned is flagged, never praised", () => {
    const fast = [wk({ weightAvg: 90 }), wk({ weightAvg: 88.6 }), wk({ weightAvg: 87.2 })]; // ~1.6% a week
    const r = assessAim({ id: "w", kind: "weight", minPctPerWeek: -1, maxPctPerWeek: -0.5 }, fast, { phase: growth, today: TODAY });
    expect(r.status).toBe("off");
    expect(r.detail).toMatch(/faster than planned/);
  });

  it("nothing is judged in the first two weeks", () => {
    const rs = assessPhase(growth, [wk({ sessionsDone: 0 })], { today: TODAY, showWeight: true, forClient: true });
    expect(rs.every((r) => r.status === "early" || r.aim.kind === "checkins")).toBe(true);
  });

  it("Rhys can hide the weight aim from a client", () => {
    const rs = assessPhase(growth, WEEKS.c1!, { today: TODAY, lifts: LIFT_HISTORY, showWeight: false, forClient: true });
    expect(rs.map((r) => r.aim.kind)).not.toContain("weight");
  });

  it("catches phases that overlap", () => {
    const a: Phase = { id: "a", title: "Cut", kind: "fat_loss", startsOn: "2027-01-04", weeks: 8, goal: "", aims: [] };
    const b: Phase = { ...a, id: "b", title: "Bulk", kind: "growth", startsOn: "2027-02-01" };
    expect(roadmapProblems({ showWeight: true, phases: [a, b] })).toEqual(["Cut runs into Bulk."]);
  });
});

describe("meal plans", () => {
  it("every food has a CoFID code and values straight from the file", () => {
    expect(COFID_FOODS.length).toBe(60);
    for (const f of COFID_FOODS) {
      expect(f.source).toBe("CoFID 2021");
      expect(f.sourceRef).toMatch(/^\d{2}-\d{3,4}$/);
    }
    expect(raw.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(foods["cofid:11-788"]!.per100g).toMatchObject({ protein: 10.9, fat: 8.1, carbs: 70.7, kcal: 381 }); // porridge oats, CoFID 11-788
  });

  it("Jamie's plan lands within tolerance of the targets on both days", () => {
    const plan = MEAL_PLANS.c1!;
    for (const day of plan.days) {
      const target = nutrition.find((t) => t.id === day.dayType)!;
      expect(compareToTarget(dayTotals(day, foods), target).every((c) => c.ok)).toBe(true);
    }
    expect(checkPlan(plan, foods, nutrition)).toEqual({ errors: [], warnings: [] });
  });

  it("flags a plan that's off target, and blocks one that's broken", () => {
    const plan = structuredClone(MEAL_PLANS.c1!);
    plan.days[0]!.meals.splice(3, 1); // drop dinner
    const c = checkPlan(plan, foods, nutrition);
    expect(c.errors).toEqual([]);
    expect(c.warnings[0]).toMatch(/^Training day: protein is \d+g under target/);
    plan.days[0]!.meals[0]!.items.push({ foodId: "made-up", grams: 0 });
    expect(checkPlan(plan, foods, nutrition).errors.length).toBe(2);
  });

  it("swaps keep the main macro and say what else changes", () => {
    const oats = { foodId: "cofid:11-788", grams: 90 }; // 63.6g carbs
    const swaps = foodSwaps(oats, foods);
    expect(swaps.every((s) => s.food.group === "carb")).toBe(true);
    const rice = swaps.find((s) => s.food.id === "cofid:11-857")!;
    expect(rice.grams).toBe(75); // 63.6 / 83.7 * 100 = 76, to the nearest 5g
    expect(Math.abs(rice.change.carbs)).toBeLessThan(3);
    const chicken = foodSwaps({ foodId: "cofid:18-290", grams: 200 }, foods);
    expect(chicken.find((s) => s.food.id === "cofid:16-416")!.grams).toBe(195); // tuna in brine for 48g protein
  });

  it("a client's swap replaces just that item", () => {
    const day = MEAL_PLANS.c1!.days[0]!;
    const swapped = withSwaps(day, { [swapKey("training", "m_dinner", 1)]: { foodId: "cofid:11-857", grams: 65 } });
    expect(swapped.meals[3]!.items[1]!.foodId).toBe("cofid:11-857");
    expect(swapped.meals[3]!.items[0]).toEqual(day.meals[3]!.items[0]);
  });

  it("label foods must add up, so a typo doesn't go into a plan", () => {
    const ok = { name: "Whey, vanilla", sourceRef: "Brand X 1kg tub, label read 2026-12-05", per100g: { protein: 78, carbs: 6, fat: 6, kcal: 390, fibre: null } };
    expect(labelFoodProblems(ok)).toEqual([]);
    expect(labelFoodProblems({ ...ok, per100g: { ...ok.per100g, kcal: 39 } })[0]).toMatch(/kcal don't match/);
    expect(labelFoodProblems({ ...ok, sourceRef: "" })).toContain("Say which product it is, so anyone can check the label.");
  });
});
