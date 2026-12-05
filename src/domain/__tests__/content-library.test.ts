import { describe, expect, it } from "vitest";
import { contentForClient, contentProblems, demoProblem, searchContent, type ContentItem } from "../content/library";

const item = (p: Partial<ContentItem>): ContentItem => ({ id: "i", title: "T", kind: "read", category: "Food", body: "x".repeat(50), tierIds: [], published: true, addedAt: "2026-12-01", ...p });

describe("content library", () => {
  it("shows clients only published items for their tier", () => {
    const items = [item({ id: "a" }), item({ id: "b", tierIds: ["tier_3"] }), item({ id: "c", published: false }), item({ id: "d", tierIds: ["tier_2"] })];
    expect(contentForClient(items, "tier_2").map((i) => i.id).sort()).toEqual(["a", "d"]);
    expect(contentForClient(items, undefined).map((i) => i.id)).toEqual(["a"]);
  });
  it("searches titles and summaries within a category", () => {
    const items = [item({ id: "a", title: "Eating out", category: "Food" }), item({ id: "b", title: "Bracing", category: "Training", summary: "eating isn't here" })];
    expect(searchContent(items, "eating").map((i) => i.id)).toEqual(["a", "b"]);
    expect(searchContent(items, "eating", "Food").map((i) => i.id)).toEqual(["a"]);
  });
  it("checks links are https and videos are videos", () => {
    expect(contentProblems({ title: "X", kind: "video", url: "http://youtu.be/abcdefghijk" })).toContain("Paste a full https link.");
    expect(contentProblems({ title: "X", kind: "video", url: "https://example.com/page" })[0]).toMatch(/isn't a video/);
    expect(contentProblems({ title: "X", kind: "video", url: "https://youtu.be/abcdefghijk" })).toEqual([]);
    expect(contentProblems({ title: "X", kind: "read", body: "short" })).toHaveLength(1);
    expect(demoProblem("javascript:alert(1)")).toBe("Paste a full https link.");
    expect(demoProblem("")).toBeNull();
  });
});
