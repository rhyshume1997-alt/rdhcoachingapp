import { describe, expect, it } from "vitest";
import { groupProblem, planBulkAdd, MAX_GROUP_MEMBERS } from "../coaching/groups";

describe("groupProblem", () => {
  it("needs a name and keeps the words a sensible length", () => {
    expect(groupProblem({ name: " ", welcome: "", focus: "" })).toMatch(/name/);
    expect(groupProblem({ name: "x".repeat(61), welcome: "", focus: "" })).toMatch(/name/);
    expect(groupProblem({ name: "Spring block", welcome: "x".repeat(2001), focus: "" })).toMatch(/welcome/);
    expect(groupProblem({ name: "Spring block", welcome: "", focus: "x".repeat(1001) })).toMatch(/focus/);
    expect(groupProblem({ name: "Spring block", welcome: "Welcome in.", focus: "Slow lowers." })).toBeNull();
  });
});

describe("planBulkAdd", () => {
  it("adds each picked person once and says who was already in", () => {
    const r = planBulkAdd(["a", "b"], ["b", "c", "c", "d"]);
    expect(r.add).toEqual(["c", "d"]);
    expect(r.already).toEqual(["b"]);
    expect(r.tooMany).toBe(false);
  });
  it("flags a group that would go past the limit", () => {
    const current = Array.from({ length: MAX_GROUP_MEMBERS }, (_, i) => `m${i}`);
    expect(planBulkAdd(current, ["new"]).tooMany).toBe(true);
    expect(planBulkAdd(current, ["m1"]).tooMany).toBe(false);
  });
  it("does nothing for an empty pick", () => {
    expect(planBulkAdd(["a"], [])).toEqual({ add: [], already: [], tooMany: false });
  });
});
