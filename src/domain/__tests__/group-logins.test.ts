import { describe, expect, it } from "vitest";
import { DEFAULT_INVITE_MESSAGE, fillInviteMessage, parseSignups, wordingProblems } from "../coaching/group-logins";

describe("group logins", () => {
  it("reads pasted people", () => {
    const r = parseSignups("Jess Smith, jess@example.test\nbob@example.test\nAmy\tamy@Example.test\n\nJess, JESS@example.test\nno email here\nTom <tom@example.test>");
    expect(r.people).toEqual([
      { name: "Jess", email: "jess@example.test" },
      { name: "Bob", email: "bob@example.test" },
      { name: "Amy", email: "amy@example.test" },
      { name: "Tom", email: "tom@example.test" },
    ]);
    expect(r.problems).toEqual(["Line 6: no email address"]);
  });
  it("fills the message", () => {
    const m = fillInviteMessage("", "Jess", "https://app.example/invite/abc");
    expect(m).toContain("Hey Jess,");
    expect(m).toContain("https://app.example/invite/abc");
    expect(m).not.toContain("{");
    expect(fillInviteMessage("Hi {name} {link}", "A", "L")).toBe("Hi A L");
  });
  it("the standing message follows Rhys's wording rules", () => {
    expect(wordingProblems(DEFAULT_INVITE_MESSAGE)).toEqual([]);
  });
  it("flags full stops, dashes and banned words", () => {
    expect(wordingProblems("Hi. See you — soon, a proper plan")).toEqual(["Has a full stop. Use a comma or a line break", "Has a dash. Use a comma", 'Uses "proper"']);
    expect(wordingProblems("Go to https://x.test/a.b today")).toEqual([]);
  });
});
