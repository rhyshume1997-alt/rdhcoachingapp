import { describe, expect, it } from "vitest";
import { addDays, type WinSnapshot } from "../engagement/proof";
import { liftingLabCaption, liftingLabLinkProblem, teamWinLine, teamWinProblem, waShareUrl, whenSaid } from "../engagement/team-wins";

const TODAY = "2026-12-10"; // a Thursday
const row = (o: Partial<Parameters<typeof teamWinLine>[0]>) => ({ kind: "pr" as const, title: "Back squat", numbers: null, from: null, wonOn: TODAY, ...o });

describe("Team wins wording", () => {
  it("says what kind of win and the lift, with no load unless the owner chose to show it", () => {
    expect(teamWinLine(row({}), TODAY)).toEqual({ line: "A client hit a back squat PB today", numbers: null });
    expect(teamWinLine(row({ title: "Incline Barbell Press", wonOn: addDays(TODAY, -1) }), TODAY).line).toBe("A client hit an incline barbell press PB yesterday");
    expect(teamWinLine(row({ numbers: "100kg × 5" }), TODAY)).toEqual({ line: "A client hit a back squat PB today", numbers: "100kg × 5" });
    expect(teamWinLine(row({ kind: "lift", title: "Bench press" }), TODAY)).toEqual({ line: "A client's bench press is up since they started", numbers: null });
    expect(teamWinLine(row({ kind: "lift", title: "Bench press", numbers: "80kg × 8", from: "60kg × 8" }), TODAY).numbers).toBe("60kg × 8 → 80kg × 8");
    // a goal's title can carry a number, so without numbers it isn't there at all
    expect(teamWinLine(row({ kind: "goal", title: null, wonOn: addDays(TODAY, -3) }), TODAY)).toEqual({ line: "A client hit their goal on Monday", numbers: null });
    expect(teamWinLine(row({ kind: "goal", title: "Squat 100kg for 5", numbers: "102.5kg × 5" }), TODAY).numbers).toBe("Squat 100kg for 5: 102.5kg × 5");
    expect(teamWinLine(row({ kind: "weeks", title: "On plan", numbers: "12 weeks" }), TODAY).line).toBe("A client's done 12 weeks on plan");
  });

  it("never names anyone, and never says bodyweight, food, volume or how many sessions", () => {
    const lines = (["pr", "lift", "goal", "weeks"] as const).flatMap((kind) => [row({ kind }), row({ kind, numbers: "90kg × 3", from: "70kg × 3" })].map((r) => JSON.stringify(teamWinLine(r, TODAY))));
    for (const l of lines) {
      expect(l).toMatch(/A client/);
      expect(l).not.toMatch(/body ?weight|lost|kcal|calorie|protein|volume|sessions?|most|streak|!/i);
    }
  });

  it("says when plainly", () => {
    expect(whenSaid(TODAY, TODAY)).toBe("today");
    expect(whenSaid(addDays(TODAY, -2), TODAY)).toBe("on Tuesday");
    expect(whenSaid(addDays(TODAY, -9), TODAY)).toBe("on 1 Dec");
  });
});

describe("what can go in", () => {
  const pr: WinSnapshot = { kind: "pr", title: "Back squat", big: "100kg × 5", detail: "Heaviest yet. Was 95kg.", date: TODAY, text: "Back squat: 100kg × 5" };
  it("takes a real lift from the last two weeks", () => {
    expect(teamWinProblem(pr, TODAY)).toBeNull();
    expect(teamWinProblem({ ...pr, date: addDays(TODAY, -13) }, TODAY)).toBeNull();
    expect(teamWinProblem({ ...pr, date: addDays(TODAY, -14) }, TODAY)).toMatch(/two weeks/);
  });
  it("refuses bodyweight, food, volume, session counts and check-ins", () => {
    expect(teamWinProblem({ ...pr, kind: "bodyweight" as never }, TODAY)).not.toBeNull();
    expect(teamWinProblem({ ...pr, detail: "Down 3kg bodyweight" }, TODAY)).not.toBeNull();
    expect(teamWinProblem({ ...pr, text: "Total volume 10,000kg" }, TODAY)).not.toBeNull();
    expect(teamWinProblem({ ...pr, detail: "Most sessions this month" }, TODAY)).not.toBeNull();
    expect(teamWinProblem({ ...pr, detail: "From my check-in" }, TODAY)).not.toBeNull();
  });
});

describe("Lifting Lab", () => {
  it("shares the lift and the set in plain words", () => {
    const pr: WinSnapshot = { kind: "pr", title: "Back squat", big: "100kg × 5", detail: "Heaviest yet. Was 95kg.", date: TODAY, text: "" };
    expect(liftingLabCaption(pr)).toBe("New PB on back squat: 100kg × 5. Heaviest yet. Was 95kg.");
    expect(liftingLabCaption({ ...pr, kind: "lift", from: "80kg × 5" })).toBe("Back squat: 80kg × 5 when I started, 100kg × 5 now.");
    expect(liftingLabCaption({ ...pr, kind: "weeks", title: "On plan", big: "12 weeks" })).toBe("12 weeks on plan in a row.");
  });
  it("falls back to wa.me with only the words (it can't pick the group)", () => {
    expect(waShareUrl("New PB on back squat: 100kg × 5.")).toBe("https://wa.me/?text=New%20PB%20on%20back%20squat%3A%20100kg%20%C3%97%205.");
  });
  it.each(["https://chat.whatsapp.com/AbCdEf123456", "https://chat.whatsapp.com/Kx9LmN0pQrStUvWxYz12"])("takes the invite link %s", (u) => expect(liftingLabLinkProblem(u)).toBeNull());
  it.each([
    "", "http://chat.whatsapp.com/AbCdEf123456", "https://wa.me/447700900000", "https://chat.whatsapp.com.evil.example/AbCdEf123456",
    "https://chat.whatsapp.com/AbCdEf123456?x=1", "https://evil.example/chat.whatsapp.com/AbCdEf123456", "javascript:alert(1)",
  ])("refuses %s", (u) => expect(liftingLabLinkProblem(u)).not.toBeNull());
});
