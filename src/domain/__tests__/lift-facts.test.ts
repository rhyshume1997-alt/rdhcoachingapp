import { describe, expect, it } from "vitest";
import { LIFT_FACTS, factLabel, factPool, factSlot, pickFact, pickPrFact, pubmedUrl, type FactSlot, type FactWhen } from "../engagement/lift-facts";
import { LIBRARY } from "@/prototype/library";

const BANNED = [/calorie/i, /\bburn/i, /weight loss/i, /lose weight/i, /fat loss/i, /you will/i, /guaranteed/i];

describe("the fact list", () => {
  it("has short, plain, sourced facts", () => {
    expect(LIFT_FACTS.length).toBeGreaterThan(0);
    for (const f of LIFT_FACTS) {
      expect(f.text.length, f.id).toBeLessThanOrEqual(140);
      expect(f.text, f.id).not.toContain("!");
      expect(f.pmid, f.id).toMatch(/^\d+$/);
      expect(f.doi.startsWith("10."), f.id).toBe(true);
      expect(f.source.trim(), f.id).not.toBe("");
      for (const b of BANNED) expect(f.text, `${f.id} ${b}`).not.toMatch(b);
    }
  });

  it("never talks about this person's own numbers (no you/your, no session health readings)", () => {
    for (const f of LIFT_FACTS) {
      expect(f.text, f.id).not.toMatch(/\byou(r|'ve|'re|'ll)?\b/i);
      expect(f.text, f.id).not.toMatch(/\b(kcal|bpm|heart rate|today|this session|your)\b/i);
      // nothing about bodyweight or doing extra
      expect(f.text, f.id).not.toMatch(/bodyweight|body weight|\bBMI\b|extra (sets|volume|sessions)/i);
    }
  });

  it("has unique ids and facts for every slot", () => {
    expect(new Set(LIFT_FACTS.map((f) => f.id)).size).toBe(LIFT_FACTS.length);
    for (const w of ["any", "lower", "grip", "end"] as FactWhen[]) expect(LIFT_FACTS.some((f) => f.when === w), w).toBe(true);
  });

  it("links to PubMed", () => {
    expect(pubmedUrl("28975661")).toBe("https://pubmed.ncbi.nlm.nih.gov/28975661/");
  });
});

describe("factSlot", () => {
  const ex = (name: string, extra: Partial<Parameters<typeof factSlot>[0]> = {}) => factSlot({ name, primary: [], movement: "row", pattern: "pull", ...extra });
  it("puts grip work first", () => {
    expect(ex("Farmer's walk")).toBe("grip");
    expect(ex("Suitcase carry")).toBe("grip");
    expect(ex("Trap bar deadlift", { pattern: "hinge", movement: "hinge", primary: ["glutes"] })).toBe("grip");
    expect(ex("Wrist curl", { pattern: "arms" })).toBe("grip");
  });
  it("knows legs and hips by pattern, movement or main muscle", () => {
    expect(ex("Hack squat", { pattern: "legs", movement: "squat", primary: ["quads"] })).toBe("lower");
    expect(ex("Hip thrust", { pattern: "hinge", movement: "hinge", primary: ["glutes"] })).toBe("lower");
    expect(ex("Seated calf raise", { pattern: "legs", movement: "calf_raise", primary: ["calves"] })).toBe("lower");
    expect(ex("Odd one", { pattern: "core", movement: "lunge" })).toBe("lower");
    expect(ex("Odd two", { pattern: "core", primary: ["hamstrings"] })).toBe("lower");
  });
  it("gives everything else the general facts", () => {
    expect(ex("Seated cable row", { primary: ["lats"] })).toBe("any");
    expect(ex("Incline dumbbell press", { pattern: "push", movement: "incline_press", primary: ["upper_chest"] })).toBe("any");
  });
  it("works on the whole demo library", () => {
    for (const e of Object.values(LIBRARY)) expect(["lower", "grip", "any"]).toContain(factSlot(e));
  });
});

describe("pickFact", () => {
  const slots: FactSlot[] = ["lower", "grip", "any"];

  it("is deterministic: same seed, slot and shown list give the same fact", () => {
    for (const slot of [...slots, "end" as const]) {
      for (let i = 0; i < 20; i++) {
        const a = pickFact({ seed: `s1#ex${i}`, slot, shown: [] });
        const b = pickFact({ seed: `s1#ex${i}`, slot, shown: [] });
        expect(a?.id).toBe(b?.id);
      }
    }
  });

  it("rests never get finish-screen facts, and the finish screen only gets them", () => {
    for (const slot of slots) {
      let shown: string[] = [];
      for (let i = 0; i < 60; i++) {
        const f = pickFact({ seed: `sess#${i}`, slot, shown })!;
        expect(f.when, f.id).not.toBe("end");
        expect([slot, "any"]).toContain(f.when);
        shown = [...shown, f.id];
      }
    }
    for (let i = 0; i < 30; i++) expect(pickFact({ seed: `x${i}`, slot: "end" })!.when).toBe("end");
    expect(factPool("lower").some((f) => f.when === "end")).toBe(false);
  });

  it("prefers a fact that fits the exercise", () => {
    expect(pickFact({ seed: "a", slot: "grip" })!.when).toBe("grip");
    expect(pickFact({ seed: "a", slot: "lower" })!.when).toBe("lower");
  });

  it("doesn't repeat in a session until the pool runs out", () => {
    for (const slot of [...slots, "end" as const]) {
      const pool = factPool(slot);
      const shown: string[] = [];
      for (let i = 0; i < pool.length; i++) shown.push(pickFact({ seed: `run#${i}`, slot, shown })!.id);
      expect(new Set(shown).size, slot).toBe(pool.length);
      // then it starts again, but not with the one just shown
      const again = pickFact({ seed: "run#again", slot, shown })!;
      expect(again.id).not.toBe(shown.at(-1));
    }
  });

  it("mixes slots in one session without repeats", () => {
    const shown: string[] = [];
    const order: FactSlot[] = ["lower", "lower", "any", "grip", "grip", "grip", "lower", "any", "lower", "any"];
    order.forEach((slot, i) => shown.push(pickFact({ seed: `mix#${i}`, slot, shown })!.id));
    expect(new Set(shown).size).toBe(order.length);
  });

  it("spreads different seeds over the pool", () => {
    const ids = new Set(Array.from({ length: 50 }, (_, i) => pickFact({ seed: `session-${i}`, slot: "end" })!.id));
    expect(ids.size).toBeGreaterThan(3);
  });
});

describe("PB facts", () => {
  it("only ever picks facts about strength itself, never an end-of-session one", () => {
    for (const slot of ["lower", "grip", "any"] as FactSlot[]) {
      for (let i = 0; i < 40; i++) {
        const f = pickPrFact({ seed: `s#${i}`, slot })!;
        expect(f.pr, f.id).toBe(true);
        expect(f.when).not.toBe("end");
      }
    }
  });
  it("puts the exercise's own facts first: grip PBs get grip facts, leg PBs get leg facts", () => {
    expect(pickPrFact({ seed: "a", slot: "grip" })!.when).toBe("grip");
    expect(pickPrFact({ seed: "a", slot: "lower" })!.when).toBe("lower");
    expect(pickPrFact({ seed: "a", slot: "any" })!.when).toBe("any");
  });
  it("is the same for the same seed, and skips what was already shown", () => {
    expect(pickPrFact({ seed: "x", slot: "lower" })).toEqual(pickPrFact({ seed: "x", slot: "lower" }));
    const first = pickPrFact({ seed: "x", slot: "grip" })!;
    expect(pickPrFact({ seed: "x", slot: "grip", shown: [first.id] })!.id).not.toBe(first.id);
  });
  it("labels a PB fact differently from a plain one", () => {
    expect(factLabel("pr")).toBe("Why stronger matters");
    expect(factLabel("plain")).toBe("Did you know");
  });
  it("every slot has at least one strength fact", () => {
    for (const slot of ["lower", "grip", "any"]) expect(LIFT_FACTS.some((f) => f.pr && f.when === slot), slot).toBe(true);
  });
});

describe("plain words (Rhys's rule: nothing that reads like AI)", () => {
  const AI_WORDS = /\b(quietly|whole job|testament|crucial|pivotal|delve|vital|key role|landscape|journey|unlock|game[- ]changer|powerful reminder|truly|incredible|amazing|hence|the takeaway|here's the thing|bottom line)\b/i;
  it("uses none of the words that give AI away", () => {
    for (const f of LIFT_FACTS) expect(f.text, f.id).not.toMatch(AI_WORDS);
  });
  it("has no em or en dashes and no catchy closing tagline", () => {
    for (const f of LIFT_FACTS) {
      expect(f.text, f.id).not.toMatch(/[—–]/);
      // a short last sentence after a full stop reads like a slogan ("Rest days matter.")
      const parts = f.text.split(/(?<=\.)\s+/);
      if (parts.length > 1) expect(parts.at(-1)!.split(/\s+/).length, f.id).toBeGreaterThan(4);
    }
  });
  it("doesn't open with a 'thing: point' setup", () => {
    for (const f of LIFT_FACTS) expect(f.text, f.id).not.toMatch(/^[^.]{0,60}:\s/);
  });
});
