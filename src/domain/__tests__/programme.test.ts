import { describe, expect, it } from "vitest";
import { blankProgramme, fromDbSetType, programmeProblems, toDbSetType, workingSet, type ProgrammeBody } from "../coaching/programme";

const known = (id: string) => ["a", "b"].includes(id);
const prog = (exs: ProgrammeBody["workouts"][number]["exercises"]): ProgrammeBody => ({ ...blankProgramme(), workouts: [{ title: "Upper", exercises: exs }] });

describe("programme problems", () => {
  it("passes a plain programme", () => {
    expect(programmeProblems(prog([{ exerciseId: "a", sets: [workingSet()] }, { exerciseId: "b", sets: [workingSet()] }]), known)).toEqual([]);
  });
  it("needs a workout, known exercises and sets", () => {
    expect(programmeProblems(blankProgramme(), known)).toContain("Add at least one workout.");
    expect(programmeProblems(prog([{ exerciseId: "zzz", sets: [workingSet()] }]), known).join()).toMatch(/library/);
    expect(programmeProblems(prog([{ exerciseId: "a", sets: [] }]), known).join()).toMatch(/no sets/);
  });
  it("won't have the same exercise twice in one workout (the workout screen keys sets by exercise)", () => {
    expect(programmeProblems(prog([{ exerciseId: "a", sets: [workingSet()] }, { exerciseId: "a", sets: [workingSet()] }]), known).join()).toMatch(/already in this workout/);
  });
  it("checks reps, supersets and back-offs", () => {
    expect(programmeProblems(prog([{ exerciseId: "a", sets: [{ type: "straight", repsMin: 10, repsMax: 8 }] }]), known).join()).toMatch(/reps/);
    expect(programmeProblems(prog([{ exerciseId: "a", supersetGroup: "A", sets: [workingSet()] }]), known).join()).toMatch(/superset A needs two/);
    expect(programmeProblems(prog([{ exerciseId: "a", sets: [{ type: "backoff", repsMin: 8, repsMax: 10, loadDropFromTop: -0.1 }] }]), known).join()).toMatch(/need a top set/);
  });
  it("maps the database's working set to the app's straight set", () => {
    expect(toDbSetType("straight")).toBe("working");
    expect(fromDbSetType("working")).toBe("straight");
    expect(fromDbSetType("top")).toBe("top");
  });
});
