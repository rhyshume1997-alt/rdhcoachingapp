import { describe, expect, it } from "vitest";
import {
  announcementProblems, audienceLabel, audienceSize, fileProblems, forClient, looksLikePdf, reaches, suggestWins, todayCard, type FromRhys,
} from "../coaching/broadcasts";
import { goalProgress, nextSessionMilestone, strengthSinceStart } from "../engagement/progress";
import { DEFAULT_SETUP } from "@/prototype/coach-setup";
import { CLIENT_FACTS, DEFAULT_FROM_RHYS, DEMO_PDFS, GOALS, LIFT_HISTORY } from "@/prototype/from-rhys";
import { makeDemoPdf } from "@/prototype/demo-pdf";

const tiers = DEFAULT_SETUP.clientTier;

describe("announcements and files", () => {
  it("audiences: everyone, tiers, or chosen clients", () => {
    expect(reaches({ kind: "all" }, "c1", "tier_2")).toBe(true);
    expect(reaches({ kind: "tiers", tierIds: ["tier_2"] }, "c1", "tier_2")).toBe(true);
    expect(reaches({ kind: "tiers", tierIds: ["tier_2"] }, "c2", "tier_1")).toBe(false);
    expect(reaches({ kind: "clients", clientIds: ["c2"] }, "c1", "tier_2")).toBe(false);
    expect(audienceSize({ kind: "all" }, tiers)).toBe(12);
    expect(audienceSize({ kind: "tiers", tierIds: ["tier_2"] }, tiers)).toBe(4);
    expect(audienceSize({ kind: "tiers", tierIds: ["tier_5"] }, tiers)).toBe(1);
    expect(audienceLabel({ kind: "clients", clientIds: ["a", "b", "c", "d"] }, (x) => x, (x) => x.toUpperCase())).toBe("A, B and 2 more");
  });

  it("a client only sees what was sent to them, pinned first", () => {
    const jamie = forClient(DEFAULT_FROM_RHYS, "c1", "tier_2");
    expect(jamie.announcements.map((a) => a.id)).toEqual(["a_xmas", "a_l2_questions", "a_eating_out"]);
    expect(jamie.files.map((f) => f.id)).not.toContain("f_peak_week");
    const level1 = forClient(DEFAULT_FROM_RHYS, "c2", "tier_1");
    expect(level1.announcements.map((a) => a.id)).not.toContain("a_l2_questions");
    expect(level1.wins).toEqual([]); // wins are personal
  });

  it("a file sent with an announcement reaches whoever got the announcement", () => {
    const f: FromRhys = {
      ...DEFAULT_FROM_RHYS,
      files: [{ ...DEFAULT_FROM_RHYS.files[2]! }],
      announcements: [{ id: "x", title: "Peak week", body: "Read this", pinned: false, sentAt: "2026-12-05T10:00:00Z", audience: { kind: "clients", clientIds: ["c1"] }, fileId: "f_peak_week" }],
    };
    expect(forClient(f, "c1", "tier_2").files.map((x) => x.id)).toEqual(["f_peak_week"]);
    expect(forClient(f, "c2", "tier_1").files).toEqual([]);
  });

  it("Today shows the unread pinned one, then the newest unread, then nothing", () => {
    const list = forClient(DEFAULT_FROM_RHYS, "c1", "tier_2").announcements;
    expect(todayCard(list, new Set())!.id).toBe("a_xmas");
    expect(todayCard(list, new Set(["a_xmas"]))!.id).toBe("a_l2_questions");
    expect(todayCard(list, new Set(list.map((a) => a.id)))).toBeNull();
  });

  it("says what's wrong in plain words", () => {
    expect(announcementProblems({ title: "", body: "", audience: { kind: "tiers", tierIds: [] } }, tiers)).toEqual([
      "Give it a title.", "Write the message.", "Nobody's in that audience. Pick a tier or some clients.",
    ]);
  });

  it("only takes real PDFs, by their bytes not their name", () => {
    const pdf = makeDemoPdf("Test", ["Hello (world)"]);
    expect(looksLikePdf(pdf.slice(0, 8))).toBe(true);
    expect(fileProblems({ head: new TextEncoder().encode("<html>"), sizeBytes: 10, title: "guide.pdf" })).toContain("That isn't a PDF. Export it as a PDF and try again.");
    expect(fileProblems({ head: pdf.slice(0, 8), sizeBytes: 21 * 1024 * 1024, title: "Big" })).toContain("That's over 20MB. Compress it or split it up.");
    expect(fileProblems({ head: pdf.slice(0, 8), sizeBytes: 900, title: "Fine" })).toEqual([]);
  });

  it("demo PDFs are valid: every xref offset points at its object", () => {
    for (const d of Object.values(DEMO_PDFS)) {
      const text = new TextDecoder().decode(makeDemoPdf(d.title, d.lines));
      const start = Number(text.match(/startxref\n(\d+)/)![1]);
      expect(text.slice(start, start + 4)).toBe("xref");
      const offs = [...text.slice(start).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
      offs.forEach((o, i) => expect(text.slice(o, o + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`));
    }
  });
});

describe("wins and progress", () => {
  it("suggests wins from what they did, in plain words", () => {
    const jamie = suggestWins(CLIENT_FACTS.find((c) => c.clientId === "c1")!);
    expect(jamie.map((w) => w.kind)).toEqual(["pr", "strength"]);
    expect(jamie[0]!.text).toBe("Hack Squat, 140kg × 8. That's a PR. Proper work Jamie.");
    // the strength win quotes real sets, the same ones Jamie sees on Progress (not an estimated max)
    expect(jamie[1]!.text).toContain("from 27.5kg × 10 to 40kg × 10");
    const priya = suggestWins(CLIENT_FACTS.find((c) => c.clientId === "c3")!);
    expect(priya.map((w) => w.why)).toEqual(["150 sessions done", "12 weeks on plan in a row"]);
  });

  it("never suggests a win for overdoing it or for a number on the scale", () => {
    const all = CLIENT_FACTS.flatMap(suggestWins).map((w) => w.text.toLowerCase());
    for (const t of all) expect(t).not.toMatch(/extra|bodyweight|lighter|lost|kg down|more sessions/);
  });

  it("strength since start compares their first two weeks to the last four", () => {
    const s = strengthSinceStart(LIFT_HISTORY.ex_hack_squat!, "2026-12-05")!;
    expect(s.since).toBe("2025-09-10");
    expect(s.toKg).toBeGreaterThan(s.fromKg);
    expect(s.changePct).toBeGreaterThan(30);
  });

  it("milestones are fixed and known in advance", () => {
    expect(nextSessionMilestone(94)).toMatchObject({ target: 100, current: 94 });
    expect(nextSessionMilestone(100).target).toBe(150);
    expect(nextSessionMilestone(612).target).toBe(700);
  });

  it("goal progress uses the best recent set, and only says hit when it's hit", () => {
    const inc = goalProgress(GOALS[0]!, LIFT_HISTORY.ex_incline_smith);
    expect(inc.hit).toBe(false);
    expect(inc.toGoKg).toBe(5);
    expect(inc.pct).toBeGreaterThan(0.9);
    expect(goalProgress({ id: "x", label: "Hack 140 for 8", targetKg: 140, reps: 8 }, LIFT_HISTORY.ex_hack_squat).hit).toBe(true);
  });
});
