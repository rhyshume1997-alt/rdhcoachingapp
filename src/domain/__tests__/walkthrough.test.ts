import { describe, expect, it } from "vitest";
import { afterStart, CLIENT_WALK, MAX_SHOWS, RHYS_WALK, startsByItself, visitKey, type WalkState } from "../coaching/walkthrough";

const day1 = visitKey("a".repeat(64), "2026-12-11");
const day1b = visitKey("b".repeat(64), "2026-12-11"); // signed in again (the home-screen app), same day
const day2 = visitKey("a".repeat(64), "2026-12-12");
const day3 = visitKey("a".repeat(64), "2026-12-13");

describe("the first-login walkthrough", () => {
  it("starts on the first visit, and again on a reload before it's closed", () => {
    expect(startsByItself(null, day1)).toBe(true);
    const s = afterStart(null, day1);
    expect(s).toEqual({ shows: 1, lastVisit: day1, ended: null });
    expect(startsByItself(s, day1)).toBe(true);
    expect(afterStart(s, day1)).toEqual(s); // a reload doesn't count as another login
  });

  it("shows on a second login or day if not finished, and never on a third", () => {
    let s: WalkState | null = null;
    s = afterStart(s, day1);
    expect(startsByItself(s, day1b)).toBe(true);
    s = afterStart(s, day1b);
    expect(s.shows).toBe(MAX_SHOWS);
    expect(startsByItself(s, day1b)).toBe(true); // that login's reload
    expect(startsByItself(s, day2)).toBe(false);
    expect(startsByItself(s, day3)).toBe(false);
    expect(afterStart(s, day2)).toEqual(s);
  });

  it("stops for good once they finish or skip it", () => {
    for (const ended of ["done", "skipped"] as const) {
      const s: WalkState = { shows: 1, lastVisit: day1, ended };
      expect(startsByItself(s, day1)).toBe(false);
      expect(startsByItself(s, day2)).toBe(false);
      expect(afterStart(s, day2)).toEqual(s);
    }
  });

  it("doesn't start by itself when Rhys has switched it off", () => {
    expect(startsByItself(null, day1, true)).toBe(false);
    expect(startsByItself({ shows: 1, lastVisit: day1, ended: null }, day1, true)).toBe(false);
  });

  it("keys a visit on a hash of the sign-in and the London date, nothing else", () => {
    expect(visitKey("0123456789abcdef0123", "2026-12-11")).toBe("0123456789abcdef:2026-12-11");
    expect(day1).toMatch(/^[0-9a-f]{16}:\d{4}-\d{2}-\d{2}$/);
  });

  it("says one thing per step, in plain words, with Rhys by name", () => {
    for (const s of [...CLIENT_WALK, ...RHYS_WALK]) {
      expect(s.title.length).toBeLessThanOrEqual(20);
      expect(s.body.length).toBeLessThanOrEqual(130);
      expect(s.body).not.toMatch(/\b(he|him|his|she|her)\b/i);
      expect(s.body).not.toMatch(/!|amazing|awesome|crush|smash|journey|unlock/i);
      expect(s.body).not.toMatch(/not [^.]*, but /i);
    }
    expect(new Set(CLIENT_WALK.map((s) => s.target)).size).toBe(CLIENT_WALK.length);
    expect(CLIENT_WALK.map((s) => s.target)).toEqual(["today", "start", "tab-train", "habits", "save-habits", "daily", "check-in", "journey", "tab-food", "tab-progress", "tab-more"]);
    expect(CLIENT_WALK.at(-1)!.body).toBe("Your weekly check-in, bookings, Rhys's files and your account live here.");
    expect(RHYS_WALK.find((s) => s.target === "rhys-setup")!.body).toMatch(/questions, habits, programmes and reminders/);
  });
});
