import { describe, expect, it } from "vitest";
import { canonUnit, linkedQuestions, sameThing } from "../coaching/linked-habit";
import type { HabitDef, Question } from "../coaching/plans";

const habit = (id: string, label: string, kind: HabitDef["kind"], unit?: string, target?: number): HabitDef => ({ id, label, kind, unit, target, days: [] });
const num = (id: string, label: string, unit?: string): Question => ({ id, kind: "number", label, required: false, unit });

describe("one box for the same thing", () => {
  const sleepH = habit("h_sleep", "Sleep · 7 hours", "target", "hours", 7);
  const water = habit("h_water", "Water", "target", "litres", 3);
  const steps = habit("h_steps", "Steps", "target", "steps", 8000);
  const tick = habit("h_walk", "Sleep routine", "tick");

  it("links the sleep habit to the hours-of-sleep question", () => {
    expect(sameThing(sleepH, num("dq_hours", "Hours of sleep last night", "hrs"))).toBe(true);
    expect([...linkedQuestions([water, sleepH], [num("dq_hours", "Hours of sleep last night", "hours")]).entries()].map(([q, h]) => [q, h.id])).toEqual([["dq_hours", "h_sleep"]]);
  });

  it("never links unrelated pairs or ones that only share a unit", () => {
    expect(sameThing(water, num("dq_hours", "Hours of sleep last night", "hours"))).toBe(false);
    expect(sameThing(sleepH, num("dq_nap", "Hours on your feet", "hours"))).toBe(false);
    expect(sameThing(sleepH, num("dq_sleep_l", "Litres of sleep juice", "litres"))).toBe(false);
    expect(sameThing(steps, num("dq_s", "Steps yesterday", "hours"))).toBe(false);
  });

  it("needs a number question, a number habit and a unit on both", () => {
    expect(sameThing(tick, num("q", "Sleep", "hours"))).toBe(false);
    expect(sameThing(sleepH, { kind: "scale", label: "How did you sleep?", unit: undefined })).toBe(false);
    expect(sameThing({ ...sleepH, unit: undefined }, num("q", "Hours of sleep", "hours"))).toBe(false);
    expect(sameThing(sleepH, num("q", "Hours of sleep"))).toBe(false);
  });

  it("links a habit to one question and a question to one habit", () => {
    const m = linkedQuestions([sleepH, habit("h_sleep2", "Sleep again", "log", "h")], [num("a", "Hours of sleep", "hours"), num("b", "Sleep hours", "hours")]);
    expect([...m.entries()].map(([q, h]) => [q, h.id])).toEqual([["a", "h_sleep"], ["b", "h_sleep2"]]);
  });

  it("spells units one way", () => {
    expect(["h", "Hours", "hrs."].map(canonUnit)).toEqual(["h", "h", "h"]);
    expect(canonUnit(" ")).toBeNull();
    expect(canonUnit("litres")).toBe(canonUnit("L"));
  });
});
