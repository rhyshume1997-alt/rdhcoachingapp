import { describe, expect, it } from "vitest";
import { LOOM_EMBED_RE, loomFromEmbed, loomPlayerSrc, parseLoomUrl } from "../coaching/loom";
import {
  appSignal, atRiskList, cancelSignal, checkinMisses, checkinSignal, fullWeeks, habitSignal, isMoodQuestion, moodSignal,
  radarSignals, sessionSignal, skipReason, snoozeUntil, whatsAppHello, type RadarFacts,
} from "../coaching/radar";
import { addDays } from "../coaching/roadmap";
import type { Question } from "../coaching/plans";

const ID = "0281766fa2d04bb788eaf19e65135184";
const EMBED = `https://www.loom.com/embed/${ID}`;

describe("Loom links", () => {
  it("takes share and embed links and keeps only the embed URL", () => {
    for (const ok of [
      `https://www.loom.com/share/${ID}`,
      `https://loom.com/share/${ID}`,
      `https://www.loom.com/embed/${ID}`,
      `https://www.loom.com/share/${ID}/`,
      `https://www.loom.com/share/${ID}?sid=abc-123`,
      `https://www.loom.com/share/Week-6-check-in-${ID}`,
      `  https://www.loom.com/share/${ID.toUpperCase()}  `,
      `https://www.loom.com/share/${ID}#t=12`,
    ]) {
      expect(parseLoomUrl(ok), ok).toEqual({ id: ID, embed: EMBED, share: `https://www.loom.com/share/${ID}` });
    }
    expect(LOOM_EMBED_RE.test(EMBED)).toBe(true);
  });

  it("refuses http, other hosts, lookalikes and anything that isn't a video link", () => {
    for (const bad of [
      "",
      "not a url",
      `http://www.loom.com/share/${ID}`,
      `ftp://www.loom.com/share/${ID}`,
      `https://loom.com.evil.com/share/${ID}`,
      `https://www.loom.com.evil.com/share/${ID}`,
      `https://evil.com/loom.com/share/${ID}`,
      `https://evilloom.com/share/${ID}`,
      `https://cdn.loom.com/share/${ID}`,
      `https://loom.co/share/${ID}`,
      `https://www.loom.com@evil.com/share/${ID}`,
      `https://user:pw@www.loom.com/share/${ID}`,
      `https://www.loom.com:8443/share/${ID}`,
      `https://www.loom.com/share/`,
      `https://www.loom.com/share/abc`,
      `https://www.loom.com/share/${ID}x`,
      `https://www.loom.com/share/${ID}/extra`,
      `https://www.loom.com/embed/Title-${ID}`,
      `https://www.loom.com/looms/videos/${ID}`,
      `https://www.loom.com/share/${ID.slice(0, 31)}g`,
      `https://xn--lom-xza.com/share/${ID}`,
      `javascript:alert(1)//www.loom.com/share/${ID}`,
      `https://www.youtube.com/watch?v=abcdefghijk`,
    ]) {
      expect(parseLoomUrl(bad), bad).toBeNull();
    }
  });

  it("only reads back an embed URL in the stored shape, and adds the player options after the tap", () => {
    expect(loomFromEmbed(EMBED)?.share).toBe(`https://www.loom.com/share/${ID}`);
    expect(loomFromEmbed(`${EMBED}?x=1`)).toBeNull();
    expect(loomFromEmbed(`https://loom.com/embed/${ID}`)).toBeNull();
    expect(loomFromEmbed(42)).toBeNull();
    expect(loomPlayerSrc(loomFromEmbed(EMBED)!)).toBe(`${EMBED}?hide_owner=true&hide_title=true&autoplay=1`);
  });
});

/* ---------------- the radar ---------------- */

// a Thursday; the last full week is Mon 30 Nov to Sun 6 Dec
const TODAY = "2026-12-10";
const q = (id: string, label: string, kind: Question["kind"] = "scale"): Question => ({ id, label, kind, required: true });

const base = (over: Partial<RadarFacts> = {}): RadarFacts => ({
  id: "c1", name: "Sam Taylor", status: "active", joined: true, startOn: "2026-09-01", lastSeenOn: TODAY,
  plannedPerWeek: 3, sessionDates: [], habits: [], habitDone: [], checkinDueDay: null, questions: [], checkins: [],
  cancelledOn: [], snoozedUntil: null, ...over,
});

/** `n` sessions in each of the given full weeks (0 = last full week) */
const sessions = (perWeek: number[]) => {
  const ws = fullWeeks(TODAY, perWeek.length);
  return perWeek.flatMap((n, i) => Array.from({ length: n }, (_, k) => addDays(ws[i]!.from, k)));
};

describe("the at-risk radar", () => {
  it("counts full Monday-to-Sunday weeks back from today", () => {
    expect(fullWeeks(TODAY, 2)).toEqual([{ from: "2026-11-30", to: "2026-12-06" }, { from: "2026-11-23", to: "2026-11-29" }]);
    // on a Monday, last week has just finished
    expect(fullWeeks("2026-12-07", 1)).toEqual([{ from: "2026-11-30", to: "2026-12-06" }]);
  });

  it("flags no app opens from 7 days, not 6", () => {
    expect(appSignal(base({ lastSeenOn: addDays(TODAY, -6) }), TODAY)).toBeNull();
    expect(appSignal(base({ lastSeenOn: addDays(TODAY, -7) }), TODAY)?.text).toBe("Hasn't opened the app for 7 days.");
    expect(appSignal(base({ lastSeenOn: null }), TODAY)?.id).toBe("app");
  });

  it("flags sessions only when they fall by half or more, capped at planned", () => {
    // 3 a week before, 1.5 a week now: exactly half
    expect(sessionSignal(base({ sessionDates: sessions([2, 1, 3, 3, 3, 3]) }), TODAY)?.text)
      .toBe("Sessions: 3 of 6 planned in the last 2 weeks, against 12 of 12 in the 4 before.");
    // a bit more than half isn't
    expect(sessionSignal(base({ sessionDates: sessions([2, 2, 3, 3, 3, 3]) }), TODAY)).toBeNull();
    // extra sessions before don't make the drop look bigger: 5 a week counts as 3
    expect(sessionSignal(base({ sessionDates: sessions([2, 2, 5, 5, 5, 5]) }), TODAY)).toBeNull();
    // never trained before: nothing to fall from
    expect(sessionSignal(base({ sessionDates: [] }), TODAY)).toBeNull();
    // nothing planned: not judged
    expect(sessionSignal(base({ plannedPerWeek: 0, sessionDates: sessions([0, 0, 3, 3]) }), TODAY)).toBeNull();
    // only whole weeks after they started, and at least two of them before the last two
    expect(sessionSignal(base({ startOn: fullWeeks(TODAY, 3)[2]!.from, sessionDates: sessions([0, 0, 3]) }), TODAY)).toBeNull();
    expect(sessionSignal(base({ startOn: fullWeeks(TODAY, 4)[3]!.from, sessionDates: sessions([0, 0, 3, 3]) }), TODAY)?.text).toContain("in the 2 before");
  });

  it("flags habit ticks that fall by half or more", () => {
    const habits = [{ id: "steps", label: "Steps", kind: "tick" as const, days: [] }];
    const ws = fullWeeks(TODAY, 6);
    const tickDays = (weeks: number[], perWeek: number) => weeks.flatMap((i) => Array.from({ length: perWeek }, (_, k) => ({ day: addDays(ws[i]!.from, k), key: "steps" })));
    expect(habitSignal(base({ habits, habitDone: [...tickDays([0, 1], 3), ...tickDays([2, 3, 4, 5], 6)] }), TODAY)?.text)
      .toBe("Habits: 43% ticked in the last 2 weeks, down from 86% in the 4 before.");
    expect(habitSignal(base({ habits, habitDone: [...tickDays([0, 1], 4), ...tickDays([2, 3, 4, 5], 6)] }), TODAY)).toBeNull();
    expect(habitSignal(base({ habits: [], habitDone: [] }), TODAY)).toBeNull();
  });

  it("flags a missed last check-in, or 2 of the last 4, with two days' grace", () => {
    // due Sundays: 6 Dec, 29 Nov, 22 Nov, 15 Nov
    const f = (sent: { dueOn: string; sentOn: string }[]) => base({ checkinDueDay: 7, checkins: sent.map((s) => ({ ...s, answers: {} })) });
    const all4 = [{ dueOn: "2026-12-06", sentOn: "2026-12-06" }, { dueOn: "2026-11-29", sentOn: "2026-11-28" }, { dueOn: "2026-11-22", sentOn: "2026-11-22" }, { dueOn: "2026-11-15", sentOn: "2026-11-15" }];
    expect(checkinMisses(f(all4), TODAY).map((x) => x.dueOn)).toEqual(["2026-12-06", "2026-11-29", "2026-11-22", "2026-11-15"]);
    expect(checkinSignal(f(all4), TODAY)).toBeNull();
    expect(checkinSignal(f(all4.slice(1)), TODAY)?.text).toBe("Missed the last check-in.");
    // one miss that isn't the last: fine; two: flagged
    expect(checkinSignal(f([all4[0]!, all4[1]!, all4[3]!]), TODAY)).toBeNull();
    expect(checkinSignal(f([all4[0]!, all4[2]!]), TODAY)?.text).toBe("Missed 2 of the last 4 check-ins.");
    expect(checkinSignal(f([all4[2]!]), TODAY)?.text).toBe("Missed 3 of the last 4 check-ins, including the last one.");
    expect(checkinSignal(f([]), TODAY)?.text).toBe("Missed all of the last 4 check-ins.");
    // sent a day late (it lands on next week's due day): still counts
    expect(checkinSignal(f([{ dueOn: "2026-12-13", sentOn: "2026-12-07" }, ...all4.slice(1)]), TODAY)).toBeNull();
    // due yesterday-ish isn't judged yet: on Tue 8 Dec the 6 Dec one is still in its grace days
    expect(checkinMisses(f(all4.slice(1)), "2026-12-08")[0]?.dueOn).toBe("2026-11-29");
    // nothing before they started, and nothing without a check-in
    expect(checkinMisses(f([]), TODAY).length).toBe(4);
    expect(checkinMisses({ ...f([]), startOn: "2026-11-23" }, TODAY).map((x) => x.dueOn)).toEqual(["2026-12-06", "2026-11-29"]);
    expect(checkinSignal(base({ checkinDueDay: null }), TODAY)).toBeNull();
  });

  it("flags an energy or motivation answer down 3 points over 3 check-ins, by question id, only for questions that exist", () => {
    const questions = [q("energy", "Energy"), q("motivation", "Motivation"), q("stress", "Stress"), q("hunger", "Hunger"), q("waist", "Waist", "number")];
    const ck = (dueOn: string, a: Record<string, unknown>) => ({ dueOn, sentOn: dueOn, answers: a });
    const three = (e: number[], extra: Record<string, number>[] = [{}, {}, {}]) =>
      ["2026-11-22", "2026-11-29", "2026-12-06"].map((d, i) => ck(d, { energy: e[i], motivation: 7, ...extra[i] }));
    expect(moodSignal({ questions, checkins: three([8, 7, 5]) })?.text).toBe("Energy 8 to 5 over the last 3 check-ins.");
    expect(moodSignal({ questions, checkins: three([8, 7, 6]) })).toBeNull();
    // stress going up or hunger going down never counts; weight-type numbers are never read
    expect(moodSignal({ questions, checkins: three([7, 7, 7], [{ stress: 2, hunger: 9 }, {}, { stress: 9, hunger: 2 }]) })).toBeNull();
    // a question that's no longer on their form isn't used
    expect(moodSignal({ questions: [q("motivation", "Motivation")], checkins: three([8, 7, 5]) })).toBeNull();
    // the newest three, in date order, however they arrive
    expect(moodSignal({ questions, checkins: [...three([9, 9, 5]), ck("2026-11-15", { energy: 1 })].reverse() })?.text).toContain("Energy 9 to 5");
    // fewer than three answered: not judged
    expect(moodSignal({ questions, checkins: three([8, 7, 5]).slice(1) })).toBeNull();
    expect(moodSignal({ questions, checkins: [ck("2026-11-22", { energy: 9 }), ck("2026-11-29", {}), ck("2026-12-06", { energy: 2 })] })).toBeNull();
    expect(isMoodQuestion(q("week", "How did the week go?"))).toBe(true);
    expect(isMoodQuestion(q("sleep", "Sleep"))).toBe(false);
    expect(isMoodQuestion(q("energy", "Energy", "number"))).toBe(false);
  });

  it("flags 2 cancellations in 30 days, not 1, and not older ones", () => {
    expect(cancelSignal({ cancelledOn: [TODAY] }, TODAY)).toBeNull();
    expect(cancelSignal({ cancelledOn: [TODAY, addDays(TODAY, -29)] }, TODAY)?.text).toBe("Cancelled 2 sessions in the last 30 days.");
    expect(cancelSignal({ cancelledOn: [TODAY, addDays(TODAY, -30)] }, TODAY)).toBeNull();
  });

  it("skips paused, archived and not-joined clients, anyone in their first 2 weeks, and anyone Rhys has spoken to", () => {
    const quiet = { lastSeenOn: addDays(TODAY, -20) };
    expect(skipReason(base({ status: "paused" }), TODAY)).toBe("status");
    expect(skipReason(base({ status: "archived" }), TODAY)).toBe("status");
    expect(skipReason(base({ joined: false, status: "invited" }), TODAY)).toBe("status");
    expect(skipReason(base({ startOn: addDays(TODAY, -13) }), TODAY)).toBe("new");
    expect(skipReason(base({ startOn: addDays(TODAY, -14) }), TODAY)).toBeNull();
    expect(atRiskList([base({ ...quiet, startOn: addDays(TODAY, -13), lastSeenOn: null })], TODAY)).toEqual([]);
    expect(atRiskList([base({ ...quiet, startOn: addDays(TODAY, -14), lastSeenOn: null })], TODAY)).toHaveLength(1);
    // "Spoke to them" covers 14 days, today included, then they can show again
    const until = snoozeUntil(TODAY);
    expect(until).toBe(addDays(TODAY, 13));
    expect(atRiskList([base({ ...quiet, snoozedUntil: until })], TODAY)).toEqual([]);
    expect(atRiskList([base({ ...quiet, snoozedUntil: until })], until)).toEqual([]);
    expect(atRiskList([base({ ...quiet, lastSeenOn: until, snoozedUntil: until })], addDays(until, 7))).toHaveLength(1);
  });

  it("scores by the number of signals and sorts most first", () => {
    const one = base({ id: "a", name: "Alex", lastSeenOn: addDays(TODAY, -9) });
    const three = base({ id: "b", name: "Bo", lastSeenOn: addDays(TODAY, -9), cancelledOn: [TODAY, TODAY], sessionDates: sessions([0, 0, 3, 3, 3, 3]) });
    const none = base({ id: "c", name: "Cal" });
    const list = atRiskList([one, none, three], TODAY);
    expect(list.map((r) => [r.name, r.score])).toEqual([["Bo", 3], ["Alex", 1]]);
    expect(list[0]!.signals.map((s) => s.id)).toEqual(["app", "sessions", "cancels"]);
    expect(radarSignals(none, TODAY)).toEqual([]);
  });

  it("opens WhatsApp with a hello and nothing else", () => {
    expect(whatsAppHello("Sam Taylor")).toBe(`https://wa.me/?text=${encodeURIComponent("Hi Sam, how's things?")}`);
  });
});
