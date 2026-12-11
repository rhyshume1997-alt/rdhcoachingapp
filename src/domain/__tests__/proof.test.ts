import { describe, expect, it } from "vitest";
import {
  addDays, askStatus, askSuggestions, captionFor, goalWins, liftWins, milestonesFor, normaliseReviewLink, prWins, proofWins, REVIEW_LINK_RE, reviewLinkProblem, shownAs, storyFor,
  weeksOnPlan, weeksWin, winProblem,
  type ClientProofFacts, type ProofExercise, type ProofSet, type ProofWin, type WinSnapshot,
} from "../engagement/proof";

const EX: Record<string, ProofExercise> = {
  sq: { id: "sq", name: "Back squat", loading: "bilateral_total" },
  pu: { id: "pu", name: "Pull-up", loading: "bodyweight" },
};
let n = 0;
const set = (exerciseId: string, date: string, loadKg: number | null, reps: number, type: ProofSet["type"] = "straight"): ProofSet => ({ id: `s${n++}`, exerciseId, date, type, loadKg, reps });
const TODAY = "2026-12-10";

const facts = (o: Partial<ClientProofFacts> = {}): ClientProofFacts => ({ clientId: "c1", name: "Sam Taylor", joined: true, startedOn: null, firstActivity: null, wins: [], ...o });
const win = (o: Partial<ProofWin>): ProofWin => ({ key: "k", clientId: "c1", kind: "pr", title: "Back squat", big: "100kg × 5", detail: "Heaviest yet. Was 95kg.", date: TODAY, text: "", ...o });

describe("wins quote real sets", () => {
  it("finds a PR against earlier days only, and says what the set was", () => {
    const sets = [
      set("sq", "2026-12-01", 60, 8), set("sq", "2026-12-01", 70, 8), // ramping up on day one is not a PR
      set("sq", "2026-12-08", 100, 1, "warmup"), // warm-ups never count
      set("sq", "2026-12-08", 90, 8, "restpause"), // nor technique sets
      set("sq", "2026-12-08", 75, 8),
    ];
    const w = prWins("c1", sets, EX);
    expect(w).toHaveLength(1);
    expect(w[0]).toMatchObject({ kind: "pr", title: "Back squat", big: "75kg × 8", detail: "Heaviest yet. Was 70kg.", date: "2026-12-08" });
    expect(w[0]!.text).toBe("Back squat: 75kg × 8. Heaviest yet. Was 70kg.");
  });

  it("never reports a first session, and counts bodyweight lifts by reps", () => {
    expect(prWins("c1", [set("sq", "2026-12-01", 100, 5)], EX)).toEqual([]);
    const w = prWins("c1", [set("pu", "2026-12-01", 0, 6), set("pu", "2026-12-03", 0, 8)], EX);
    expect(w[0]).toMatchObject({ big: "8 reps", detail: "Most reps yet. Was 6." });
    expect(JSON.stringify(w)).not.toMatch(/kg/);
  });

  it("shows a lift since starting as the real sets, then and now", () => {
    const sets = [set("sq", "2026-09-01", 80, 5), set("sq", "2026-09-05", 75, 5), set("sq", "2026-12-01", 100, 5), set("sq", "2026-11-28", 95, 5)];
    const [w] = liftWins("c1", sets, EX, TODAY);
    expect(w).toMatchObject({ kind: "lift", from: "80kg × 5", big: "100kg × 5", text: "Back squat: 80kg × 5 → 100kg × 5", detail: "Since Sep 2026" });
    // not if it's barely moved, or too soon to say
    expect(liftWins("c1", [set("sq", "2026-09-01", 100, 5), set("sq", "2026-12-01", 102.5, 5)], EX, TODAY)).toEqual([]);
    expect(liftWins("c1", [set("sq", "2026-11-25", 80, 5), set("sq", "2026-12-08", 100, 5)], EX, TODAY)).toEqual([]);
  });

  it("marks a lift goal hit by the first real set at the weight for the reps, after it was set", () => {
    const goal = { id: "g1", title: "Squat 100kg for 5", exerciseId: "sq", targetKg: 100, reps: 5, setOn: "2026-11-01" };
    expect(goalWins("c1", [goal], [set("sq", "2026-10-20", 100, 5), set("sq", "2026-11-20", 100, 4)], EX)).toEqual([]);
    const [w] = goalWins("c1", [goal], [set("sq", "2026-11-20", 100, 4), set("sq", "2026-11-27", 102.5, 5), set("sq", "2026-12-04", 105, 5)], EX);
    expect(w).toMatchObject({ key: "goal:g1", big: "102.5kg × 5", date: "2026-11-27", text: "Squat 100kg for 5: done, 102.5kg × 5" });
  });
});

describe("weeks on plan", () => {
  const weekOf = (monday: string, days: number[]) => days.map((d) => addDays(monday, d));
  it("counts full weeks with the planned sessions done; rest days never break it", () => {
    const days = [...weekOf("2026-11-16", [0, 2, 4]), ...weekOf("2026-11-23", [1, 3, 5]), ...weekOf("2026-11-30", [0, 2, 4])];
    expect(weeksOnPlan(days, 3, TODAY)).toEqual({ weeks: 3, since: "2026-11-16" });
    // a short week ends the run
    expect(weeksOnPlan([...weekOf("2026-11-23", [0, 2]), ...weekOf("2026-11-30", [0, 2, 4])], 3, TODAY)).toEqual({ weeks: 1, since: "2026-11-30" });
  });
  it("gives nothing extra for more sessions than planned", () => {
    const extra = [...weekOf("2026-11-23", [0, 1, 2, 3, 4, 5, 6]), ...weekOf("2026-11-30", [0, 2, 4])];
    expect(weeksOnPlan(extra, 3, TODAY)).toEqual(weeksOnPlan([...weekOf("2026-11-23", [0, 2, 4]), ...weekOf("2026-11-30", [0, 2, 4])], 3, TODAY));
    expect(weeksOnPlan(extra, 0, TODAY)).toBeNull();
  });
  it("rounds down to a fixed milestone", () => {
    expect(weeksWin("c1", { weeks: 3, since: "2026-11-16" })).toBeNull();
    expect(weeksWin("c1", { weeks: 13, since: "2026-09-07" })).toMatchObject({ big: "12 weeks", text: "12 weeks on plan in a row" });
  });
});

describe("when to ask", () => {
  it("suggests at 12, 26 and 52 weeks with Rhys, for four weeks after", () => {
    const at = (weeks: number, extraDays = 0) => milestonesFor(facts({ startedOn: addDays(TODAY, -(weeks * 7 + extraDays)) }), TODAY);
    expect(at(12)[0]).toMatchObject({ kind: "weeks", label: "12 weeks with you" });
    expect(at(26, 10)[0]).toMatchObject({ label: "26 weeks with you" });
    expect(at(52, 28)[0]).toMatchObject({ label: "52 weeks with you" });
    expect(at(52, 29)).toEqual([]);
    expect(at(11)).toEqual([]);
    expect(at(20)).toEqual([]);
    // first activity stands in when there's no start date
    expect(milestonesFor(facts({ firstActivity: addDays(TODAY, -84) }), TODAY)[0]?.label).toBe("12 weeks with you");
  });

  it("suggests for a goal hit and a recent real PR, and nothing else", () => {
    const m = milestonesFor(facts({ wins: [win({ key: "pr:1", date: addDays(TODAY, -3) }), win({ key: "goal:1", kind: "goal", title: "Squat 100kg for 5", date: addDays(TODAY, -10) })] }), TODAY);
    expect(m.map((x) => x.kind)).toEqual(["pr", "goal"]);
    expect(milestonesFor(facts({ wins: [win({ date: addDays(TODAY, -20) })] }), TODAY)).toEqual([]);
    // weeks on plan and lifts since starting are wins, not ask moments; bodyweight and volume aren't anything
    const odd = [win({ kind: "weeks" }), win({ kind: "lift" }), win({ kind: "bodyweight" as never }), win({ kind: "volume" as never })];
    expect(milestonesFor(facts({ wins: odd }), TODAY)).toEqual([]);
  });

  it("never turns bodyweight, food or volume into a win", () => {
    expect(winProblem(win({ kind: "bodyweight" as never }))).not.toBeNull();
    expect(winProblem(win({ detail: "Down 4kg bodyweight" }))).not.toBeNull();
    expect(winProblem(win({ text: "Total volume 12,000kg" }))).not.toBeNull();
    expect(winProblem(win({ detail: "Hit protein every day" }))).not.toBeNull();
    expect(winProblem(win({}))).toBeNull();
    const sets = [set("sq", "2026-12-01", 60, 8), set("sq", "2026-12-08", 70, 8)];
    for (const w of proofWins({ clientId: "c1", sets, exercises: EX, goals: [], sessionDays: [], plannedPerWeek: 3 }, TODAY)) expect(winProblem(w)).toBeNull();
  });

  const sam = facts({ startedOn: addDays(TODAY, -84) });
  const ctx = { today: TODAY, dismissed: new Set<string>(), asks: [], reviewLink: true };

  it("asks the newest milestone, for words and a review, in plain words", () => {
    const s = askSuggestions([sam], ctx);
    expect(s.map((x) => [x.ask, x.text, x.why])).toEqual([
      ["testimonial", "Ask Sam for a few words?", "12 weeks with you"],
      ["review", "Ask Sam for a Google review?", "12 weeks with you"],
    ]);
    expect(askSuggestions([{ ...sam, joined: false }], ctx)).toEqual([]);
    expect(askSuggestions([sam], { ...ctx, reviewLink: false }).map((x) => x.ask)).toEqual(["testimonial"]);
  });

  it("keeps a dismissed one hidden, and doesn't nag someone already asked", () => {
    const [t, r] = askSuggestions([sam], ctx);
    expect(askSuggestions([sam], { ...ctx, dismissed: new Set([t!.key]) }).map((x) => x.ask)).toEqual(["review"]);
    expect(askSuggestions([sam], { ...ctx, dismissed: new Set([t!.key, r!.key]) })).toEqual([]);
    const open = [{ clientId: "c1", kind: "testimonial" as const, askedAt: `${TODAY}T09:00:00Z`, open: true }];
    expect(askSuggestions([sam], { ...ctx, asks: open }).map((x) => x.ask)).toEqual(["review"]);
    const recent = [{ clientId: "c1", kind: "testimonial" as const, askedAt: `${addDays(TODAY, -60)}T09:00:00Z`, open: false }];
    expect(askSuggestions([sam], { ...ctx, asks: recent }).map((x) => x.ask)).toEqual(["review"]);
    const old = [{ clientId: "c1", kind: "testimonial" as const, askedAt: `${addDays(TODAY, -120)}T09:00:00Z`, open: false }];
    expect(askSuggestions([sam], { ...ctx, asks: old }).map((x) => x.ask)).toEqual(["testimonial", "review"]);
    // a review is asked for once
    const reviewed = [{ clientId: "c1", kind: "review" as const, askedAt: `${addDays(TODAY, -400)}T09:00:00Z`, open: false }];
    expect(askSuggestions([sam], { ...ctx, asks: reviewed }).map((x) => x.ask)).toEqual(["testimonial"]);
  });

  it("asks everyone for a review the same way (no gating on how they've answered before)", () => {
    const jo = facts({ clientId: "c2", name: "Jo", startedOn: addDays(TODAY, -84) });
    // whatever Sam said in a past ask isn't even an input: only who, what and when
    const past = [{ clientId: "c1", kind: "testimonial" as const, askedAt: `${addDays(TODAY, -200)}T09:00:00Z`, open: false }];
    const s = askSuggestions([sam, jo], { ...ctx, asks: past }).filter((x) => x.ask === "review");
    expect(s.map((x) => x.text.replace(/Sam|Jo/, "X"))).toEqual(["Ask X for a Google review?", "Ask X for a Google review?"]);
  });
});

describe("answers", () => {
  it("is usable only with a yes that hasn't been taken back", () => {
    expect(askStatus({ kind: "testimonial", answeredAt: null, use: null, withdrawnAt: null })).toBe("asked");
    expect(askStatus({ kind: "testimonial", answeredAt: TODAY, use: "first_name", withdrawnAt: null })).toBe("yes");
    expect(askStatus({ kind: "win", answeredAt: TODAY, use: "anonymous", withdrawnAt: null })).toBe("yes");
    expect(askStatus({ kind: "win", answeredAt: TODAY, use: "no", withdrawnAt: null })).toBe("no");
    expect(askStatus({ kind: "testimonial", answeredAt: TODAY, use: "private", withdrawnAt: TODAY })).toBe("withdrawn");
    expect(askStatus({ kind: "review", answeredAt: TODAY, use: null, withdrawnAt: null })).toBe("seen");
    expect(shownAs("first_name", "Sam Taylor")).toBe("Sam");
    expect(shownAs("anonymous", "Sam Taylor")).toBeNull();
    expect(shownAs("private", "Sam Taylor")).toBeNull();
  });
});

describe("Rhys's Google review link", () => {
  it.each([
    "https://g.page/r/CabcdEFGH123/review",
    "https://search.google.com/local/writereview?placeid=ChIJ123",
    "https://maps.app.goo.gl/AbCd123",
    // pasted a bit differently: normalised before it's stored
    "https://G.PAGE/r/abc",
    "https://g.page:443/r/abc",
    "https://g.page/r/abc#r",
    "https://g.page/r/abc?x=1",
  ])("takes %s", (u) => expect(reviewLinkProblem(u)).toBeNull());
  it("stores the link the way Postgres checks it", () => {
    expect(normaliseReviewLink(" https://G.PAGE:443/r/abc/review#r ")).toBe("https://g.page/r/abc/review");
    for (const u of ["https://g.page/r/abc", "https://G.PAGE/r/abc", "https://g.page:443/r/abc", "https://g.page/r/abc#r", "https://g.page/r/abc?x=1",
      "https://search.google.com/local/writereview?placeid=ChIJ123", "https://maps.app.goo.gl/AbCd123"]) {
      expect(REVIEW_LINK_RE.test(normaliseReviewLink(u)!)).toBe(true);
    }
  });
  it.each([
    ["", /Paste/],
    ["http://g.page/r/abc/review", /https/],
    ["https://g.page.evil.example/review", /Google link/],
    ["https://notgoogle.com/review", /Google link/],
    ["https://google.com.evil.example/x", /Google link/],
    ["https://evil.example/?u=https://g.page", /Google link/],
    ["https://g.page@evil.example/x", /Google link/],
    ["https://user:pw@g.page/x", /Google link/],
    ["https://g.page:8443/x", /Google link/],
    ["javascript:alert(1)", /https/],
    ["g.page/r/abc", /link/],
    ["https://g.page/r/a b", /link/],
    // Google, but not the review form: redirects, Sites pages, Maps pages, bare hosts
    ["https://www.google.com/url?q=https://evil.example", /review form/],
    ["https://sites.google.com/view/anything", /review form/],
    ["https://www.google.com/maps/place/RDH", /review form/],
    ["https://goo.gl/maps/xyz", /review form/],
    ["https://g.page?x=1", /review form/],
    ["https://g.page#r", /review form/],
    ["https://g.page/r/abc/../../x", /review form/],
    ["https://search.google.com/local/writereview?u=https://evil.example", /review form/],
  ])("refuses %s", (u, why) => expect(reviewLinkProblem(u)).toMatch(why));
});

describe("captions and story cards", () => {
  const pr: WinSnapshot = { kind: "pr", title: "Back squat", big: "100kg × 5", detail: "Heaviest yet. Was 95kg.", date: TODAY, text: "Back squat: 100kg × 5. Heaviest yet. Was 95kg." };
  const lift: WinSnapshot = { kind: "lift", title: "Bench press", from: "60kg × 8", big: "80kg × 8", detail: "Since Mar 2026", date: TODAY, text: "" };
  const plain = (s: string) => {
    expect(s).not.toMatch(/!|—|\b(amazing|crush|crushed|unlock|journey|seamless|let's|you've got this)\b/i);
    expect(s).not.toMatch(/body ?weight|lost|lose|stone|calorie|volume|photo/i);
  };

  it("quotes the real set and names them only with their yes", () => {
    const named = captionFor({ kind: "win", win: pr }, "Sam");
    expect(named).toContain("Sam hit 100kg × 5 on back squat. Heaviest yet.");
    plain(named);
    const anon = captionFor({ kind: "win", win: pr }, null);
    expect(anon).toContain("One of my clients hit 100kg × 5");
    expect(anon).not.toContain("Sam");
    const l = captionFor({ kind: "win", win: lift }, null);
    expect(l).toContain("60kg × 8 when we started. 80kg × 8 now.");
    plain(l);
    for (const k of ["goal", "weeks"] as const) plain(captionFor({ kind: "win", win: { ...pr, kind: k, big: k === "weeks" ? "12 weeks" : pr.big } }, "Sam"));
  });

  it("puts their words first for a testimonial", () => {
    const c = captionFor({ kind: "testimonial", quote: "  Stronger than I've ever been. " }, "Sam");
    expect(c.startsWith(`"Stronger than I've ever been."`)).toBe(true);
    expect(c).toContain("\n\nSam\n\n");
    expect(captionFor({ kind: "testimonial", quote: "Good" }, null)).toContain("One of my clients");
  });

  it("makes a story card with the win and a name or 'A client', and nothing else", () => {
    const s = storyFor({ kind: "win", win: lift }, null);
    expect(s).toEqual({ kind: "lift", eyebrow: "Since starting", title: "Bench press", big: "80kg × 8", from: "60kg × 8", detail: "Since Mar 2026", who: "A client" });
    expect(storyFor({ kind: "win", win: pr }, "Sam").who).toBe("Sam");
    expect(Object.keys(s).filter((k) => /weight|photo|food|kcal|volume/i.test(k))).toEqual([]);
    expect(storyFor({ kind: "testimonial", quote: "x".repeat(400) }, null).big.length).toBeLessThanOrEqual(320);
  });
});
