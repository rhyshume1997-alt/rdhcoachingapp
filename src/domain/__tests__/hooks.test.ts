import { describe, expect, it } from "vitest";
import {
  agoText, lastMonth, monthlyWrapped, nextTargets, nextText, plannedIn, plateKind, platesText, plateTalk, plateTalks,
  thenAndNow, thenText, nowText, thenVsNowRecent, thenVsNowToday, wrappedOnToday, type HookRef,
} from "../engagement/hooks";
import type { GameFacts } from "../engagement/game";
import type { DatedSet, RecordEvent } from "../engagement/motivation";
import type { LoggedSet, SetPrescription } from "../training/types";

// Thursday 10 December 2026
const TODAY = "2026-12-10";
const refs: Record<string, HookRef> = {
  squat: { id: "squat", name: "Barbell Back Squat", loading: "bilateral_total", incrementKg: 2.5, equipment: "Squat rack" },
  hack: { id: "hack", name: "Hack Squat", loading: "plate_loaded_per_side", incrementKg: 2.5, equipment: "Plate loaded" },
  ext: { id: "ext", name: "Leg Extension", loading: "bilateral_total", incrementKg: 5, equipment: "Machine" },
  row: { id: "row", name: "Seated Cable Row", loading: "bilateral_total", incrementKg: 2.5, equipment: "Cable" },
  dip: { id: "dip", name: "Dip", loading: "bodyweight", incrementKg: 2.5, equipment: "Bodyweight" },
  noinc: { id: "noinc", name: "Odd Lift", loading: "bilateral_total", equipment: "Machine" },
};
const set = (date: string, exerciseId: string, loadKg: number, reps: number, type: DatedSet["type"] = "straight", extra: Partial<DatedSet> = {}): DatedSet =>
  ({ id: `${date}-${exerciseId}-${loadKg}-${reps}-${type}-${extra.setIndex ?? 0}`, exerciseId, setIndex: 0, type, loadKg, reps, completedAt: `${date}T10:00:00Z`, date, ...extra });
const presc = (type: SetPrescription["type"], repsMin: number, repsMax: number): SetPrescription => ({ type, repsMin, repsMax });
const logged = (exerciseId: string, loadKg: number, reps: number, p: SetPrescription, extra: Partial<LoggedSet> = {}): LoggedSet =>
  ({ id: `${exerciseId}-${loadKg}-${reps}-${p.type}`, exerciseId, setIndex: 0, type: p.type, loadKg, reps, completedAt: "2026-12-10T10:00:00Z", prescription: p, ...extra });

describe("next time", () => {
  it("uses Rhys's rep range and the lift's increment: top of the range adds load", () => {
    const sets = [
      logged("squat", 50, 5, presc("warmup", 5, 5)),
      logged("squat", 100, 8, presc("top", 6, 8)),
      logged("squat", 90, 8, presc("backoff", 8, 10)),
      logged("ext", 60, 12, presc("straight", 10, 12)),
    ];
    const t = nextTargets(sets, refs);
    expect(t).toEqual([{ exerciseId: "squat", name: "Barbell Back Squat", loadKg: 102.5, reps: 6, reason: "add_load" }]);
    expect(nextText(t[0]!)).toBe("Next session: 102.5kg × 6 on Barbell Back Squat");
  });

  it("inside the range adds a rep at the same load", () => {
    expect(nextTargets([logged("squat", 100, 6, presc("top", 6, 8))], refs)[0]).toMatchObject({ loadKg: 100, reps: 7, reason: "add_rep" });
  });

  it("with no top set, it's the first exercise done", () => {
    const t = nextTargets([logged("ext", 60, 12, presc("straight", 10, 12)), logged("row", 50, 10, presc("straight", 8, 12))], refs);
    expect(t.map((x) => [x.exerciseId, x.loadKg, x.reps])).toEqual([["ext", 65, 10]]);
  });

  it("comes from the exercise actually done after a swap", () => {
    const t = nextTargets([logged("squat", 80, 8, presc("top", 6, 8), { performedExerciseId: "hack" })], refs);
    expect(t[0]).toMatchObject({ exerciseId: "hack", name: "Hack Squat", loadKg: 82.5 });
  });

  it("shows nothing rather than make up a load", () => {
    expect(nextTargets([logged("squat", 100, 8, presc("top", 6, 8), { completedAt: null })], refs)).toEqual([]);
    expect(nextTargets([{ ...logged("squat", 100, 8, presc("top", 6, 8)), prescription: undefined }], refs)).toEqual([]);
    expect(nextTargets([logged("dip", 0, 10, presc("top", 8, 10))], refs)).toEqual([]);
    expect(nextTargets([logged("noinc", 40, 12, presc("top", 8, 12))], refs)).toEqual([]);
    expect(nextTargets([logged("squat", 100, 20, presc("restpause", 15, 20))], refs)).toEqual([]);
  });
});

describe("then vs now", () => {
  it("picks the best set 8–16 weeks ago by a fixed rule", () => {
    const pts = [
      { date: "2026-08-01", loadKg: 90, reps: 5 }, // 18 weeks: outside
      { date: "2026-09-10", loadKg: 80, reps: 5 }, // 13 weeks
      { date: "2026-09-17", loadKg: 82.5, reps: 5 }, // best inside
      { date: "2026-11-20", loadKg: 95, reps: 5 }, // 3 weeks: outside
    ];
    expect(thenAndNow(pts, { date: TODAY, loadKg: 100, reps: 5 }, TODAY)).toMatchObject({ then: { loadKg: 82.5 }, ago: "3 months ago" });
  });

  it("only when it's moved meaningfully, with no less on the bar", () => {
    const pts = [{ date: "2026-10-01", loadKg: 100, reps: 5 }];
    expect(thenAndNow(pts, { date: TODAY, loadKg: 102.5, reps: 5 }, TODAY)).toBeNull(); // +2.5%
    expect(thenAndNow(pts, { date: TODAY, loadKg: 95, reps: 10 }, TODAY)).toBeNull(); // lighter
    expect(thenAndNow(pts, { date: TODAY, loadKg: 110, reps: 5 }, TODAY)).not.toBeNull();
    expect(agoText(70)).toBe("10 weeks ago");
  });

  it("on the finish screen, today's best set on the exercise done; warm-ups, technique and bodyweight don't count", () => {
    const history = [set("2026-09-17", "squat", 80, 5), set("2026-09-17", "squat", 120, 5, "warmup"), set("2026-09-17", "hack", 100, 15, "restpause"), set("2026-09-17", "dip", 20, 8)];
    const today = [set(TODAY, "squat", 100, 5, "top"), set(TODAY, "squat", 60, 5, "warmup"), set(TODAY, "dip", 30, 8), set(TODAY, "row", 70, 8, "straight", { exerciseId: "x", performedExerciseId: "squat" })];
    const x = thenVsNowToday(history, today, refs, TODAY);
    expect(x).toHaveLength(1);
    expect(thenText(x[0]!)).toBe("3 months ago: Barbell Back Squat 80kg × 5.");
    expect(nowText(x[0]!)).toBe("Today: 100kg × 5.");
  });

  it("on Progress, the best set in the last four weeks", () => {
    const sets = [set("2026-09-17", "squat", 80, 5), set("2026-11-26", "squat", 95, 5), set("2026-10-01", "ext", 50, 10), set("2026-12-03", "ext", 52, 10)];
    expect(thenVsNowRecent(sets, refs, TODAY).map((x) => [x.exerciseId, x.then.loadKg, x.now.loadKg])).toEqual([["squat", 80, 95]]);
  });
});

describe("plate talk", () => {
  it("is only for bars and plate-loaded machines", () => {
    expect(plateKind(refs.squat)).toBe("barbell");
    expect(plateKind(refs.hack)).toBe("plate_loaded");
    expect(plateKind(refs.ext)).toBeNull();
    expect(plateKind(refs.row)).toBeNull();
    expect(plateKind(refs.dip)).toBeNull();
  });

  it("is plain plate maths", () => {
    expect(platesText(20)).toBe("a 20kg plate");
    expect(platesText(40)).toBe("two 20kg plates");
    expect(platesText(25)).toBe("a 20kg and a 5kg plate");
    expect(platesText(2.5)).toBeNull(); // too small to talk about
    expect(platesText(6)).toBeNull(); // not a plate
    expect(platesText(100)).toBeNull(); // more than four plates a side isn't plain any more
  });

  it("a barbell splits the difference across both sides", () => {
    const pts = [{ date: "2026-08-31", loadKg: 60, reps: 8 }, { date: "2026-12-03", loadKg: 100, reps: 8 }];
    expect(plateTalk(pts, refs.squat!, TODAY)?.text).toBe("That's a 20kg plate each side on Barbell Back Squat since you started.");
    const hack = [{ date: "2026-08-31", loadKg: 40, reps: 10 }, { date: "2026-12-03", loadKg: 60, reps: 10 }];
    expect(plateTalk(hack, refs.hack!, TODAY)?.text).toBe("That's a 20kg plate each side on Hack Squat since you started.");
  });

  it("then is the best set in their first two weeks, the same as the Since you started table", () => {
    const pts = [{ date: "2026-08-31", loadKg: 35, reps: 8 }, { date: "2026-09-14", loadKg: 40, reps: 8 }, { date: "2026-12-03", loadKg: 75, reps: 8 }];
    expect(plateTalk(pts, refs.squat!, TODAY)).toMatchObject({ then: { loadKg: 35 }, now: { loadKg: 75 }, text: "That's a 20kg plate each side on Barbell Back Squat since you started." });
  });

  it("only when it's true: same reps or more, recent, and a real gain", () => {
    expect(plateTalk([{ date: "2026-08-31", loadKg: 60, reps: 8 }, { date: "2026-12-03", loadKg: 100, reps: 3 }], refs.squat!, TODAY)).toBeNull();
    expect(plateTalk([{ date: "2026-08-31", loadKg: 60, reps: 8 }, { date: "2026-10-01", loadKg: 100, reps: 8 }], refs.squat!, TODAY)).toBeNull();
    expect(plateTalk([{ date: "2026-08-31", loadKg: 100, reps: 8 }, { date: "2026-12-03", loadKg: 90, reps: 8 }], refs.squat!, TODAY)).toBeNull();
    expect(plateTalks([set("2026-08-31", "ext", 40, 10), set("2026-12-03", "ext", 80, 10)], refs, TODAY)).toEqual([]);
  });
});

describe("monthly wrapped", () => {
  const ev = (date: string, exerciseId: string, name: string, loadKg: number, reps: number): RecordEvent =>
    ({ exerciseId, name, date, record: { kind: "heaviest", exerciseId, setId: "s", loadKg, reps, value: loadKg, previous: null } });
  const facts = (p: Partial<GameFacts> = {}): GameFacts => ({
    today: TODAY, startedOn: "2026-09-01", planned: 3, trainedDays: [], checkins: [], habits: [], records: [], sets: [], refs, goals: [], ...p,
  });

  it("covers last month, from the 1st", () => {
    expect(lastMonth(TODAY)).toMatchObject({ month: "2026-11", from: "2026-11-01", to: "2026-11-30", name: "November" });
    expect(lastMonth("2027-01-01")).toMatchObject({ month: "2026-12", name: "December" });
    expect(wrappedOnToday("2026-12-01")).toBe(true);
    expect(wrappedOnToday(TODAY)).toBe(false);
    expect(plannedIn("2026-11-01", "2026-11-30", 3, null)).toBe(13);
    expect(plannedIn("2026-11-01", "2026-11-30", 3, "2026-11-16")).toBe(6);
  });

  it("caps sessions at the plan each week, and leaves out anything they didn't do", () => {
    // w/c 9 Nov: five days trained, three planned
    const days = ["2026-11-09", "2026-11-10", "2026-11-11", "2026-11-12", "2026-11-13", "2026-11-17"];
    const w = monthlyWrapped(facts({ trainedDays: days }))!;
    expect(w.cards[0]).toEqual({ kind: "sessions", done: 4, planned: 13 });
    // the only other card is the badges they earned that month: no zeros for PRs or check-ins
    expect(w.cards.slice(1)).toEqual([{ kind: "badges", titles: ["First session", "Week on plan"] }]);
  });

  it("shows PRs, the biggest jump, badges and check-ins from the month", () => {
    const sets = [set("2026-10-05", "squat", 80, 5), set("2026-11-20", "squat", 90, 5), set("2026-10-05", "ext", 50, 10), set("2026-11-20", "ext", 60, 10)];
    const w = monthlyWrapped(facts({
      trainedDays: ["2026-10-05", "2026-11-20"], sets, checkins: ["2026-11-08", "2026-11-15", "2026-12-06"],
      records: [ev("2026-11-20", "squat", "Barbell Back Squat", 90, 5), ev("2026-11-20", "ext", "Leg Extension", 60, 10), ev("2026-10-05", "squat", "Barbell Back Squat", 80, 5)],
    }))!;
    expect(w.cards.map((c) => c.kind)).toEqual(["sessions", "prs", "jump", "badges", "checkins"]);
    expect(w.cards[1]).toEqual({ kind: "prs", count: 2, top: [{ name: "Barbell Back Squat", text: "90kg × 5" }, { name: "Leg Extension", text: "60kg × 10" }] });
    expect(w.cards[2]).toMatchObject({ kind: "jump", name: "Leg Extension", then: { loadKg: 50 }, now: { loadKg: 60 } });
    expect(w.cards[4]).toEqual({ kind: "checkins", count: 2 });
  });

  it("is nothing when the month was empty or before they started", () => {
    expect(monthlyWrapped(facts())).toBeNull();
    expect(monthlyWrapped(facts({ startedOn: "2026-12-01", trainedDays: ["2026-12-02"] }))).toBeNull();
  });

  it("never mentions volume or bodyweight", () => {
    const w = monthlyWrapped(facts({ trainedDays: ["2026-11-20"], sets: [set("2026-11-20", "dip", 40, 10)], checkins: ["2026-11-08"] }))!;
    expect(JSON.stringify(w)).not.toMatch(/volume|bodyweight|Dip/i);
  });
});
