import { describe, expect, it } from "vitest";
import { exerciseCsvTemplate, exercisesToCsv, importable, parseCsv, previewExerciseCsv } from "../training/exercise-csv";
import { blankExercise, type ExerciseInput } from "../training/exercise-input";

const lib: ExerciseInput[] = [
  { ...blankExercise(), id: "00000000-0000-4000-8000-000000000001", name: "Back squat", equipment: "Barbell", pattern: "legs", movement: "squat", kit: "squat_rack", primary: ["quads"], cues: ["Brace"], compound: true },
];

describe("parseCsv", () => {
  it("reads quotes, doubled quotes, CRLF and a BOM", () => {
    expect(parseCsv('﻿Name,Cues\r\n"Squat, high bar","Say ""brace""\nthen go"\r\n')).toEqual([["Name", "Cues"], ["Squat, high bar", 'Say "brace"\nthen go']]);
  });
  it("reads semicolon and tab files from Excel and copied sheets", () => {
    expect(parseCsv("Name;Pattern\nRow;pull")).toEqual([["Name", "Pattern"], ["Row", "pull"]]);
    expect(parseCsv("Name\tPattern\nRow\tpull")).toEqual([["Name", "Pattern"], ["Row", "pull"]]);
  });
});

describe("previewExerciseCsv", () => {
  it("adds new names, updates known ones, and keeps what's there when a cell is blank", () => {
    const p = previewExerciseCsv("Name,Pattern,Weight counted as,Cues,Demo link\nGoblet squat,legs,total,Elbows in | Sit down,\nback squat,,,,https://youtu.be/abcdefghijk\n", lib);
    expect(p.rows.map((r) => [r.name, r.action, r.problems])).toEqual([["Goblet squat", "add", []], ["back squat", "update", []]]);
    const [add, upd] = importable(p);
    expect(add).toMatchObject({ name: "Goblet squat", pattern: "legs", loading: "bilateral_total", cues: ["Elbows in", "Sit down"], incrementKg: 2.5 });
    expect(add!.id).toBeUndefined();
    expect(upd).toMatchObject({ id: lib[0]!.id, name: "Back squat", pattern: "legs", cues: ["Brace"], demoUrl: "https://youtu.be/abcdefghijk", compound: true });
  });

  it("says when a known exercise wouldn't change", () => {
    const p = previewExerciseCsv("Name,Equipment\nBack squat,Barbell", lib);
    expect(p.rows[0]!.action).toBe("same");
    expect(importable(p)).toEqual([]);
  });

  it("explains bad rows and leaves them out", () => {
    const p = previewExerciseCsv("Name,Pattern,Weight counted as,Smallest jump (kg),Compound,Demo link\nA,legs,lots,2,yes,\nB,chest,total,2,yes,\nC,legs,total,abc,maybe,\nD,push,total,2,no,http://x.test\n,legs\nA,legs", []);
    const probs = Object.fromEntries(p.rows.map((r) => [`${r.line}:${r.name}`, r.problems.join(" ")]));
    expect(probs["2:A"]).toMatch(/Weight counted as "lots"/);
    expect(probs["3:B"]).toMatch(/Pattern "chest"/);
    expect(probs["4:C"]).toMatch(/isn't a number/);
    expect(probs["4:C"]).toMatch(/Compound should be yes or no/);
    expect(probs["5:D"]).toMatch(/https/);
    expect(probs["6:"]).toMatch(/No name/);
    expect(probs["7:A"]).toMatch(/already on line 2/);
    expect(importable(p)).toEqual([]);
  });

  it("only takes muscle names the app knows, in any case or spacing", () => {
    const [ok] = importable(previewExerciseCsv("Name,Pattern,Main muscles,Other muscles\nFly,push,Chest,Front delts; Upper chest", []));
    expect(ok).toMatchObject({ primary: ["chest"], secondary: ["front_delts", "upper_chest"] });
    expect(previewExerciseCsv("Name,Pattern,Main muscles\nCrunch,core,abs", []).rows[0]!.problems.join()).toMatch(/Not "abs"/);
  });

  it("needs a pattern for a new exercise", () => {
    expect(previewExerciseCsv("Name\nFace pull", []).rows[0]!.problems.join()).toMatch(/Add a pattern/);
  });

  it("turns techniques on and off", () => {
    const withRp: ExerciseInput[] = [{ ...lib[0]!, techniques: ["rest_pause"] }];
    const [e] = importable(previewExerciseCsv("Name,Rest-pause OK,Cluster OK\nBack squat,no,yes", withRp));
    expect(e!.techniques).toEqual(["cluster"]);
  });

  it("refuses a file with no Name column, or too many rows", () => {
    expect(previewExerciseCsv("Exercise title,Pattern\nX,legs", []).problem).toMatch(/Name column/);
    expect(previewExerciseCsv("Name,Pattern\n" + "X,legs\n".repeat(501), []).problem).toMatch(/500/);
    expect(previewExerciseCsv("", []).problem).toMatch(/empty/);
  });

  it("lists columns it doesn't know", () => {
    expect(previewExerciseCsv("Name,Pattern,Colour\nX,legs,red", []).ignoredColumns).toEqual(["Colour"]);
  });
});

describe("writing", () => {
  it("never imports the template's example rows", () => {
    const p = previewExerciseCsv(exerciseCsvTemplate(), []);
    expect(p.rows.every((r) => r.action === "skip" && !r.problems.length)).toBe(true);
    expect(p.ignoredColumns).toEqual([]);
  });

  it("round-trips the library: download, upload, no changes", () => {
    const full: ExerciseInput[] = [{ ...lib[0]!, name: 'Squat, "paused"', cues: ["=sit", "Brace"], techniques: ["rest_pause"], demoUrl: "https://youtu.be/abcdefghijk" }];
    const csv = exercisesToCsv(full);
    expect(csv).toContain("'=sit");
    const p = previewExerciseCsv(csv, full);
    expect(p.rows.map((r) => r.action)).toEqual(["same"]);
  });
});
