import { describe, expect, it } from "vitest";
import { estimateSeconds, fitToTime, type FitExercise, type FitSet } from "../training/time-fit";
import { bestBasis, loadForReps, loadTable } from "../training/load-calc";
import { embedSrc, parseDemoUrl } from "../content/demo";
import { bestsFromHistory, detectRecords } from "../training/records";

const S = (type: FitSet["type"], repsMin: number, repsMax: number, restSeconds: number, src: number, rir = 1): FitSet => ({ type, repsMin, repsMax, restSeconds, src, rir });
const session = (): FitExercise[] => [
  { id: "incline", name: "Incline Press", pattern: "push", compound: true, techniques: ["cluster"], sets: [S("warmup", 8, 8, 60, 0), S("warmup", 4, 4, 90, 1), S("top", 6, 8, 180, 2), S("backoff", 8, 10, 150, 3), S("backoff", 8, 10, 150, 4)] },
  { id: "dbpress", name: "DB Press", pattern: "push", compound: true, sets: [S("straight", 8, 10, 120, 0), S("straight", 8, 10, 120, 1), S("straight", 8, 10, 120, 2)] },
  { id: "row", name: "T-Bar Row", pattern: "pull", compound: true, techniques: ["rest_pause"], sets: [S("straight", 8, 10, 120, 0), S("straight", 8, 10, 120, 1), S("straight", 8, 10, 120, 2)] },
  { id: "lat", name: "Lateral", pattern: "delts", compound: false, techniques: ["rest_pause"], supersetGroup: "A", sets: [S("straight", 12, 15, 0, 0), S("straight", 12, 15, 0, 1), S("straight", 12, 15, 0, 2)] },
  { id: "push", name: "Pushdown", pattern: "arms", compound: false, techniques: ["rest_pause"], supersetGroup: "A", sets: [S("straight", 10, 12, 90, 0), S("straight", 10, 12, 90, 1), S("straight", 10, 12, 90, 2)] },
  { id: "pull", name: "Pull-up", pattern: "pull", compound: true, techniques: ["cluster"], sets: [S("amrap", 6, 12, 120, 0), S("amrap", 6, 12, 120, 1)] },
];

describe("time fit", () => {
  it("estimates a realistic full session (45–60 min)", () => {
    const m = estimateSeconds(session()) / 60;
    expect(m).toBeGreaterThan(45);
    expect(m).toBeLessThan(60);
  });

  it("changes nothing when the full session already fits", () => {
    const r = fitToTime(session(), 70);
    expect(r.changes).toEqual([]);
    expect(r.fits).toBe(true);
    expect(r.exercises).toEqual(session());
  });

  it("uses the least change first: a 45 min target is met with a superset only", () => {
    const r = fitToTime(session(), 45);
    expect(r.fits).toBe(true);
    expect(r.changes.map((c) => c.method)).toEqual(["superset"]);
    expect(r.exercises.find((e) => e.id === "dbpress")!.supersetGroup).toBe(r.exercises.find((e) => e.id === "row")!.supersetGroup);
  });

  it("never supersets two pushes or anything with a top set", () => {
    const r = fitToTime(session(), 20);
    const inc = r.exercises.find((e) => e.id === "incline")!;
    expect(inc.supersetGroup).toBeUndefined();
  });

  it("keeps warm-ups and the top set at any target, and at least two working sets per exercise", () => {
    const r = fitToTime(session(), 15);
    const inc = r.exercises.find((e) => e.id === "incline")!;
    expect(inc.sets.filter((s) => s.type === "warmup")).toHaveLength(2);
    expect(inc.sets.filter((s) => s.type === "top")).toHaveLength(1);
    for (const e of r.exercises) expect(e.sets.filter((s) => s.type !== "warmup").length).toBeGreaterThanOrEqual(2);
  });

  it("only uses methods the client chose and the coach allowed", () => {
    const r = fitToTime(session(), 35, ["shorter_rest"]);
    expect(new Set(r.changes.map((c) => c.method))).toEqual(new Set(["shorter_rest"]));
    const top = r.exercises[0]!.sets.find((s) => s.type === "top")!;
    expect(top.restSeconds).toBeGreaterThanOrEqual(120);
    const noTech = fitToTime(session().map((e) => ({ ...e, techniques: [] })), 25, ["rest_pause", "cluster"]);
    expect(noTech.changes).toEqual([]);
    expect(noTech.fits).toBe(false);
  });

  it("rest-pause folds the remaining straight sets into one technique set that keeps a history link", () => {
    const r = fitToTime(session(), 30, ["rest_pause"]);
    const row = r.exercises.find((e) => e.id === "row")!;
    const rp = row.sets.find((s) => s.type === "restpause")!;
    expect(rp.technique).toEqual({ kind: "restpause", miniSets: 2, pauseSeconds: 15 });
    expect(row.sets.filter((s) => s.type === "straight")).toHaveLength(1);
    expect(rp.src).toBe(1);
  });

  it("cluster keeps total reps at least equal to the minimum prescribed", () => {
    const r = fitToTime(session(), 30, ["cluster"]);
    const inc = r.exercises.find((e) => e.id === "incline")!;
    const cl = inc.sets.find((s) => s.type === "cluster")!;
    expect(cl.technique?.kind).toBe("cluster");
    if (cl.technique?.kind === "cluster") expect(cl.technique.clusters * cl.technique.repsPerCluster).toBeGreaterThanOrEqual(16);
    expect(inc.sets.some((s) => s.type === "top")).toBe(true);
  });

  it("each change reports a positive time saving and the estimate only goes down", () => {
    const r = fitToTime(session(), 25);
    expect(r.changes.length).toBeGreaterThan(1);
    for (const c of r.changes) expect(c.savedSec).toBeGreaterThan(0);
    expect(r.estimateSec).toBeLessThan(r.originalSec);
  });
});

describe("load calculator", () => {
  it("80kg × 8 at 1 RIR suggests about 75–77.5 for 10 reps at 1 RIR, rounded down", () => {
    const b = bestBasis([{ loadKg: 80, reps: 8, rir: 1 }])!;
    expect(b.e1rm).toBeCloseTo(104, 0);
    const l = loadForReps(b.e1rm, 10, 1, 2.5);
    expect(l).toBe(75);
    expect(l % 2.5).toBe(0);
  });

  it("same reps and RIR as the basis returns the basis load", () => {
    const b = bestBasis([{ loadKg: 80, reps: 8, rir: 1 }])!;
    expect(loadForReps(b.e1rm, 8, 1, 2.5)).toBe(80);
  });

  it("ignores sets above 12 reps and empty sets as a basis", () => {
    expect(bestBasis([{ loadKg: 40, reps: 20 }, { loadKg: 0, reps: 10 }])).toBeNull();
    expect(bestBasis([{ loadKg: 40, reps: 20 }, { loadKg: 60, reps: 10 }])!.loadKg).toBe(60);
  });

  it("table gets lighter as reps go up and respects odd increments", () => {
    const t = loadTable(100, 1, 1.25);
    for (let i = 1; i < t.length; i++) expect(t[i]!.loadKg).toBeLessThan(t[i - 1]!.loadKg);
    for (const r of t) expect((r.loadKg * 100) % 125).toBe(0);
  });
});

describe("technique sets and records", () => {
  it("a rest-pause set with many total reps never registers a PR", () => {
    const ex = { id: "row", name: "Row", loading: "bilateral_total" as const };
    const bests = bestsFromHistory([{ id: "h", exerciseId: "row", setIndex: 0, type: "straight", loadKg: 40, reps: 10, completedAt: "2026-11-01" }], ex);
    const rp = { id: "x", exerciseId: "row", setIndex: 1, type: "restpause" as const, loadKg: 40, reps: 17, completedAt: "2026-12-05" };
    expect(detectRecords(rp, ex, bests)).toEqual([]);
  });
});

describe("demo links", () => {
  it("recognises YouTube watch, short, shorts and embed links, with a start time", () => {
    expect(parseDemoUrl("https://www.youtube.com/watch?v=abcdefghijk&t=42s")).toMatchObject({ kind: "youtube", id: "abcdefghijk", start: 42 });
    expect(parseDemoUrl("https://youtu.be/abcdefghijk")).toMatchObject({ kind: "youtube", id: "abcdefghijk" });
    expect(parseDemoUrl("https://youtube.com/shorts/abcdefghijk")).toMatchObject({ kind: "youtube" });
    expect(embedSrc(parseDemoUrl("https://youtu.be/abcdefghijk")!)).toContain("youtube-nocookie.com/embed/abcdefghijk");
  });

  it("treats other sites as plain links and refuses non-https", () => {
    expect(parseDemoUrl("https://www.rdhcoaching.com/4-form-fix-checklist.html")).toMatchObject({ kind: "link", host: "rdhcoaching.com" });
    expect(parseDemoUrl("http://example.com/x")).toBeNull();
    expect(parseDemoUrl("javascript:alert(1)")).toBeNull();
    expect(parseDemoUrl("https://cdn.example.com/demo.mp4")).toMatchObject({ kind: "video" });
  });
});
