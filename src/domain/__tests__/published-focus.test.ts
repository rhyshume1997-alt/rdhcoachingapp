import { describe, expect, it } from "vitest";
import { checkFocus, focusProgress, focusReview, parseAt, showAt, type DayState, type FocusView } from "../coaching/published-focus";
import { loomFromEmbed, loomPlayerSrc } from "../coaching/loom";

const view = (states: DayState[], p: Partial<FocusView> = {}): FocusView => ({
  body: "Protein at every meal", kind: "protein", ref: null, target: 5, loomAt: null, from: "2026-12-14", to: "2026-12-20", href: "/app/food", action: "Open your food",
  days: states.map((state, i) => ({ day: `2026-12-${14 + i}`, state })), ...p,
});

describe("published focus", () => {
  it("reads video times", () => {
    expect(["1:20", "80", "0:05", "1:02:03", " "].map(parseAt)).toEqual([80, 80, 5, 3723, null]);
    for (const s of ["1:75", "abc", "-3", "99999", "1:2"]) expect([s, parseAt(s)]).toEqual([s, NaN]);
    expect([80, 5, 3723].map(showAt)).toEqual(["1:20", "0:05", "1:02:03"]);
    const v = loomFromEmbed(`https://www.loom.com/embed/${"a".repeat(32)}`)!;
    expect(loomPlayerSrc(v, 80)).toMatch(/autoplay=1&t=80$/);
    expect(loomPlayerSrc(v)).not.toMatch(/&t=/);
  });
  it("checks what's sent", () => {
    const ok = { body: " Train three times ", kind: "sessions", ref: "x", target: 3, loomAt: null };
    expect(checkFocus(ok)).toEqual({ ok: true, focus: { body: "Train three times", kind: "sessions", ref: null, target: 3, loomAt: null } });
    expect(checkFocus({ ...ok, kind: "other" })).toMatchObject({ ok: true, focus: { target: null } });
    for (const bad of [{ ...ok, body: " " }, { ...ok, body: "a".repeat(201) }, { ...ok, target: 8 }, { ...ok, target: 2.5 }, { ...ok, kind: "weight" }, { ...ok, kind: "habit", ref: "" }, { ...ok, loomAt: NaN }, null]) expect(checkFocus(bad).ok).toBe(false);
  });
  it("never calls a gap a miss", () => {
    const v = view(["hit", "hit", "short", "none", "none", "hit", "part"]);
    expect(focusReview(v).join(" ")).toBe("3 of 5 days, Mon 14 Dec to Sun 20 Dec. Done on Mon, Tue and Sat. Logged and short on Wed. Only part logged on Sun, so it can't be judged. Nothing logged on Thu and Fri. Ask about the gaps before calling it missed.");
    expect(focusProgress(v, "2026-12-22")).toBe("3 of 5 days, Mon 14 Dec to Sun 20 Dec. 3 days weren't fully logged");
    // logged every day and short: no hedge
    expect(focusReview(view(["hit", "hit", "short", "short", "short", "short", "short"])).join(" ")).not.toMatch(/gaps|Nothing logged/);
  });
  it("stops at what was agreed, and doesn't list rest days as gaps", () => {
    const v = view(["hit", "none", "hit", "none", "hit", "hit", "none"], { kind: "sessions", target: 3 });
    expect(focusReview(v)).toEqual(["3 of 3 workouts, Mon 14 Dec to Sun 20 Dec.", "Trained on Mon, Wed, Fri and Sat."]);
    expect(focusProgress(v, "2026-12-18")).toBe("3 of 3 workouts, Mon 14 Dec to Sun 20 Dec");
  });
  it("says when the week was still running", () => {
    expect(focusReview(view(["hit", "hit", "hit", "todo", "todo", "todo", "todo"])).at(-1)).toBe("4 days still to run when they sent this.");
    expect(focusProgress(view(["hit", "todo", "todo", "todo", "todo", "todo", "todo"]), "2026-12-15")).toBe("1 of 5 days so far, Mon 14 Dec to Sun 20 Dec");
    expect(focusReview(view([], { kind: "other", target: null }))).toEqual(["Nothing to count for this one. Ask how it went."]);
    expect(focusReview(view([], { kind: "habit", gone: true }))[0]).toMatch(/not on their plan/);
  });
});
