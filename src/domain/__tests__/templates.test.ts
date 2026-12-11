import { describe, expect, it } from "vitest";
import { workingSet, type ProgrammeBody } from "../coaching/programme";
import {
  applyLine, cleanProgramme, lineSignature, lineWords, programmeShapeProblem, sameProgramme, sameTargets, sourceWords, summarise,
  targetShapeProblem, templateMetaProblem, templateUsage, usageWords, type ClientPlanFacts, type TargetBody,
} from "../coaching/templates";

const body = (reps = 8): ProgrammeBody => ({
  name: "Hybrid – 4 day", timeFit: { allowed: ["superset", "fewer_sets"], minMinutes: 30 },
  workouts: [{ title: "Upper", exercises: [
    { exerciseId: "e1", sets: [{ type: "warmup", repsMin: 8, repsMax: 8 }, { type: "top", repsMin: 5, repsMax: 6, rir: 1 }, { type: "backoff", repsMin: 8, repsMax: 10, loadDropFromTop: -0.1 }] },
    { exerciseId: "e2", sets: [workingSet(reps, reps + 2), workingSet(reps, reps + 2)] },
  ] }],
});

const T = "tpl-1";
const facts = (over: Partial<ClientPlanFacts<ProgrammeBody>> & { name: string }): ClientPlanFacts<ProgrammeBody> => ({
  clientId: over.name.toLowerCase(), tierId: null, tierName: null, published: null, draft: null, ...over,
});
const from = (version: number, mine: ProgrammeBody, src: ProgrammeBody, templateId = T) =>
  ({ version: 3, label: "Hybrid – 4 day, v3", body: mine, source: { templateId, templateName: "Hybrid – 4 day", version }, sourceBody: src });

describe("template checks", () => {
  it("needs a name, and keeps the name and note short", () => {
    expect(templateMetaProblem({ name: "  " })).toMatch(/name/);
    expect(templateMetaProblem({ name: "x".repeat(81) })).toMatch(/80/);
    expect(templateMetaProblem({ name: "Hybrid", note: "x".repeat(501) })).toMatch(/500/);
    expect(templateMetaProblem({ name: "Hybrid", note: "For people who run." })).toBeNull();
  });

  it("only takes something shaped like a programme from the browser", () => {
    expect(programmeShapeProblem(body())).toBeNull();
    expect(programmeShapeProblem(null)).not.toBeNull();
    expect(programmeShapeProblem({ ...body(), workouts: "lots" })).not.toBeNull();
    expect(programmeShapeProblem({ ...body(), timeFit: { allowed: ["skip_it"], minMinutes: 30 } })).not.toBeNull();
    const b = body() as unknown as { workouts: { exercises: { sets: Record<string, unknown>[] }[] }[] };
    b.workouts[0]!.exercises[0]!.sets[0]!.type = "made_up";
    expect(programmeShapeProblem(b)).not.toBeNull();
    // a half-written draft (an exercise not picked yet) is still a programme shape
    expect(programmeShapeProblem({ ...body(), workouts: [{ title: "", exercises: [{ exerciseId: "", sets: [] }] }] })).toBeNull();
  });

  it("only takes whole numbers for targets", () => {
    const t: TargetBody = { training: { proteinG: 160, carbsG: 250, fatG: 70, daysPerWeek: 4 }, rest: { proteinG: 160, carbsG: 180, fatG: 70, daysPerWeek: 3 } };
    expect(targetShapeProblem(t)).toBeNull();
    expect(targetShapeProblem({ ...t, rest: { ...t.rest, fatG: 70.5 } })).not.toBeNull();
    expect(targetShapeProblem({ training: t.training })).not.toBeNull();
    expect(sameTargets(t, JSON.parse(JSON.stringify({ rest: t.rest, training: t.training })))).toBe(true);
    expect(sameTargets(t, { ...t, rest: { ...t.rest, carbsG: 185 } })).toBe(false);
  });

  it("treats a programme as the same whatever the spacing or key order, and sees a real change", () => {
    const a = body();
    const b = JSON.parse(JSON.stringify(a)) as ProgrammeBody;
    b.name = " Hybrid – 4 day ";
    b.timeFit.allowed = ["fewer_sets", "superset"];
    b.workouts[0]!.exercises[1]!.note = "  ";
    expect(sameProgramme(a, b)).toBe(true);
    expect(sameProgramme(a, body(10))).toBe(false);
    // as a client's copy is stored: drop from the top set to 3 places
    expect(cleanProgramme({ ...a, workouts: [{ ...a.workouts[0]!, exercises: [{ exerciseId: "e1", sets: [{ type: "backoff", repsMin: 8, repsMax: 6, loadDropFromTop: -0.12345 }] }] }] }).workouts[0]!.exercises[0]!.sets[0])
      .toEqual({ type: "backoff", repsMin: 8, repsMax: 8, loadDropFromTop: -0.123 });
  });
});

describe("the apply preview", () => {
  const v3 = body(), v2 = body(6);

  it("says who's new, who's replaced, who's on an older version and who's already on it", () => {
    const lines = [
      facts({ name: "Ana" }),
      facts({ name: "Bo", published: { version: 4, label: "Block 1, v4", body: null, source: null, sourceBody: null } }),
      facts({ name: "Cy", published: from(2, v2, v2) }),
      facts({ name: "Di", published: from(3, v3, v3) }),
      facts({ name: "Ed", published: from(1, v3, v3, "another") }),
    ].map((f) => applyLine(f, T, 3, sameProgramme));
    expect(lines.map((l) => [l.name, l.kind, l.skip])).toEqual([
      ["Ana", "new", false], ["Bo", "replace", false], ["Cy", "update", false], ["Di", "same", true], ["Ed", "replace", false],
    ]);
    expect(lineWords(lines[1]!, 3, "publish")).toBe("Replaces Block 1, v4. The old one stays in their history.");
    expect(lineWords(lines[1]!, 3, "draft")).toMatch(/live one stays until you publish/);
    expect(lineWords(lines[2]!, 3, "publish")).toMatch(/^Moves from v2 to v3/);
    expect(lineWords(lines[3]!, 3, "publish")).toBe("Already on v3. Left as it is.");
    expect(summarise(lines)).toEqual({ gets: 4, skipped: 1, replacing: 3, edited: 0, drafts: 0 });
  });

  it("flags a programme that was changed for the client after it was applied", () => {
    const edited = applyLine(facts({ name: "Fi", published: from(2, body(12), v2) }), T, 3, sameProgramme);
    expect(edited).toMatchObject({ kind: "update", editedSince: true, skip: false });
    // on the latest version but changed: not skipped, it goes back to the template
    const same = applyLine(facts({ name: "Gu", published: from(3, body(12), v3) }), T, 3, sameProgramme);
    expect(same).toMatchObject({ kind: "same", editedSince: true, skip: false });
    expect(lineWords(same, 3, "publish")).toMatch(/changed since/);
    // changed after coming from another template still counts as their own changes
    expect(applyLine(facts({ name: "Hu", published: from(1, body(12), v3, "another") }), T, 3, sameProgramme)).toMatchObject({ kind: "replace", editedSince: true });
    expect(summarise([edited, same]).edited).toBe(2);
  });

  it("notes a draft that would be replaced, and the signature changes with it", () => {
    const plain = applyLine(facts({ name: "Io", published: from(2, v2, v2) }), T, 3, sameProgramme);
    const withDraft = applyLine(facts({ name: "Io", published: from(2, v2, v2), draft: { source: null } }), T, 3, sameProgramme);
    expect(withDraft.hasDraft).toBe(true);
    expect(lineSignature(plain)).not.toBe(lineSignature(withDraft));
    expect(lineSignature(plain)).toBe("update:2:-:-");
  });
});

describe("version tracking", () => {
  it("counts who's on a template, who's behind, who's been changed and drafts waiting", () => {
    const v3 = body(), v2 = body(6);
    const all = [
      facts({ name: "Ana", published: from(3, v3, v3) }),
      facts({ name: "Bo", published: from(2, v2, v2) }),
      facts({ name: "Cy", published: from(2, body(12), v2) }),
      facts({ name: "Di", published: from(1, v3, v3, "another") }),
      facts({ name: "Ed", draft: { source: { templateId: T, templateName: "Hybrid – 4 day", version: 3 } } }),
      facts({ name: "Fi" }),
    ];
    const u = templateUsage(all, T, 3, sameProgramme);
    expect(u).toMatchObject({ usedBy: 3, older: 2, edited: 1, drafts: 1 });
    expect(u.clients.map((c) => c.name)).toEqual(["Ana", "Bo", "Cy", "Ed"]);
    expect(usageWords(u)).toBe("Used by 3 clients · 2 on an older version · 1 changed since · 1 draft not published");
    expect(usageWords(templateUsage([], T, 3, sameProgramme))).toBe("Not given to anyone yet");
    expect(sourceWords({ templateId: T, templateName: "Hybrid – 4 day", version: 3 })).toBe("From Hybrid – 4 day, v3");
  });
});
