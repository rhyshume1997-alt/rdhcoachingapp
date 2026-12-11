import { describe, expect, it } from "vitest";
import { finishMarks, sessionNumber } from "../engagement/session-marks";
import { platesPerSide } from "../engagement/hooks";

// Monday 7 Dec 2026 to Sunday 13 Dec; Friday the 11th is "today" unless a test says otherwise
const base = { planned: 3, startedOn: "2026-11-02", today: "2026-12-11" };

describe("finish marks: Session complete, Session 01, Week done", () => {
  it("a client's first ever planned session is Session 01 and counts", () => {
    const m = finishMarks({ ...base, trainedDays: [] });
    expect(m).toMatchObject({ counts: true, first: true, weekDone: false });
    expect(m.week).toEqual([{ day: "2026-12-11", label: "Fri" }]);
  });

  it("isn't Session 01 once a planned session has been done before", () => {
    expect(finishMarks({ ...base, trainedDays: ["2026-11-20"] }).first).toBe(false);
  });

  it("the session that makes the week's planned number is Week done, with every day on the line", () => {
    const m = finishMarks({ ...base, trainedDays: ["2026-11-20", "2026-12-07", "2026-12-09"] });
    expect(m).toMatchObject({ counts: true, first: false, weekDone: true });
    expect(m.week.map((w) => w.label)).toEqual(["Mon", "Wed", "Fri"]);
  });

  it("the sessions before the last one aren't Week done", () => {
    expect(finishMarks({ ...base, trainedDays: ["2026-12-07"] }).weekDone).toBe(false);
  });

  it("rest days never count against the week: two sessions on a 2-a-week plan, days apart, is done", () => {
    const m = finishMarks({ ...base, planned: 2, trainedDays: ["2026-12-07"] });
    expect(m.weekDone).toBe(true);
    expect(m.week).toHaveLength(2);
  });

  it("over plan: a session past the week's planned number gets no mark at all", () => {
    const m = finishMarks({ ...base, today: "2026-12-12", trainedDays: ["2026-12-07", "2026-12-09", "2026-12-11"] });
    expect(m).toMatchObject({ counts: false, first: false, weekDone: false, week: [] });
  });

  it("a second session on a day already counted gets nothing", () => {
    expect(finishMarks({ ...base, trainedDays: ["2026-12-11"] }).counts).toBe(false);
  });

  it("off-plan sessions earn nothing: no Session complete, no Session 01, no Week done", () => {
    const first = finishMarks({ ...base, trainedDays: [], offPlan: true });
    expect(first).toMatchObject({ counts: false, first: false, weekDone: false, week: [] });
    const last = finishMarks({ ...base, trainedDays: ["2026-12-07", "2026-12-09"], offPlan: true });
    expect(last.weekDone).toBe(false);
  });

  it("no planned sessions means nothing counts", () => {
    expect(finishMarks({ ...base, planned: 0, trainedDays: [] }).counts).toBe(false);
  });

  it("before the client's start date nothing counts", () => {
    expect(finishMarks({ ...base, startedOn: "2026-12-14", trainedDays: [] }).counts).toBe(false);
  });

  it("last week's sessions don't fill this week's line", () => {
    const m = finishMarks({ ...base, trainedDays: ["2026-12-01", "2026-12-02", "2026-12-03"] });
    expect(m.week).toHaveLength(1);
    expect(m.weekDone).toBe(false);
  });

  it("numbers sessions with two figures", () => {
    expect(sessionNumber(1)).toBe("Session 01");
    expect(sessionNumber(12)).toBe("Session 12");
    expect(sessionNumber(0)).toBe("Session 01");
  });
});

describe("plate maths for the calculator", () => {
  it("takes the bar off a barbell and halves the rest, heaviest plate first", () => {
    expect(platesPerSide(100, "barbell")).toEqual({ plates: [20, 20], perSideKg: 40, barKg: 20 });
    expect(platesPerSide(82.5, "barbell")).toEqual({ plates: [20, 10, 1.25], perSideKg: 31.25, barKg: 20 });
  });

  it("a plate-loaded machine's number is already per side", () => {
    expect(platesPerSide(45, "plate_loaded")).toEqual({ plates: [20, 20, 5], perSideKg: 45, barKg: 0 });
  });

  it("nothing for an empty bar, or a weight plates can't make exactly", () => {
    expect(platesPerSide(20, "barbell")).toBeNull();
    expect(platesPerSide(15, "barbell")).toBeNull();
    expect(platesPerSide(81, "barbell")).toBeNull();
  });
});
