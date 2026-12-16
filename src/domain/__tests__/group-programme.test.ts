import { describe, expect, it } from "vitest";
import { SHRED8, callProblem, programmeProblem, programmeWhere, spacesLeft, whatsappProblem, zoomProblem } from "../coaching/group-programme";

describe("group programme", () => {
  it("Shred 8 dates fall on the right weekdays", () => {
    const dow = (s: string) => new Date(`${s}T12:00:00Z`).getUTCDay();
    expect(dow(SHRED8.startsOn)).toBe(1); // Monday
    expect(dow(SHRED8.endsOn)).toBe(0); // Sunday
    for (const c of SHRED8.calls) expect(dow(c.day)).toBe(2); // Tuesday
  });
  it("works out the week", () => {
    expect(programmeWhere("2027-02-08", "2027-04-04", "2027-02-01")).toEqual({ state: "before", days: 7 });
    expect(programmeWhere("2027-02-08", "2027-04-04", "2027-02-08")).toEqual({ state: "on", week: 1, weeks: 8 });
    expect(programmeWhere("2027-02-08", "2027-04-04", "2027-03-29")).toEqual({ state: "on", week: 8, weeks: 8 });
    expect(programmeWhere("2027-02-08", "2027-04-04", "2027-04-04")).toMatchObject({ week: 8 });
    expect(programmeWhere("2027-02-08", "2027-04-04", "2027-04-05")).toEqual({ state: "after" });
  });
  it("checks the settings", () => {
    const ok = { startsOn: "2027-02-08", endsOn: "2027-04-04", cap: 20, whatsappUrl: "", eatOutGuide: "" };
    expect(programmeProblem(ok)).toBeNull();
    expect(programmeProblem({ ...ok, cap: 31 })).toMatch(/30/);
    expect(programmeProblem({ ...ok, endsOn: "2027-02-08" })).toMatch(/after/);
    expect(programmeProblem({ ...ok, whatsappUrl: "http://chat.whatsapp.com/x" })).not.toBeNull();
    expect(programmeProblem({ ...ok, whatsappUrl: "https://chat.whatsapp.com/AbC123" })).toBeNull();
  });
  it("checks links and calls", () => {
    expect(zoomProblem("https://us02web.zoom.us/j/123")).toBeNull();
    expect(zoomProblem("http://zoom.us/j/1")).not.toBeNull();
    expect(whatsappProblem("https://wa.me/123")).not.toBeNull();
    expect(callProblem({ day: "2027-02-09", atTime: "18:30", title: "Kick off call", zoomUrl: "" })).toBeNull();
    expect(callProblem({ day: "2027-02-09", atTime: "6.30pm", title: "x", zoomUrl: "" })).not.toBeNull();
  });
  it("never goes below zero spaces", () => {
    expect(spacesLeft(20, 14)).toBe(6);
    expect(spacesLeft(20, 25)).toBe(0);
  });
});
