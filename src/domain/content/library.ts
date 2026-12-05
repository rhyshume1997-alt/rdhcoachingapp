import { parseDemoUrl } from "./demo";

/**
 * Rhys's content library: videos, short reads and links, sorted into categories and aimed at tiers.
 * Who sees what is decided on the server and in RLS; this is the same rule for the prototype.
 * PDFs stay in "Announcements & files" (magic-byte checked there). Videos are Rhys's own uploads
 * or links that play through the platform's own player, loaded on tap. Nothing is re-hosted.
 */

export type ContentKind = "video" | "read" | "link";
export const CATEGORIES = ["Start here", "Training", "Food", "Mindset", "Recipes", "Life stuff"] as const;
export type Category = (typeof CATEGORIES)[number];

export interface ContentItem {
  id: string;
  title: string;
  kind: ContentKind;
  category: Category;
  /** video or link */
  url?: string;
  /** a short read, plain text with blank lines between paragraphs */
  body?: string;
  summary?: string;
  minutes?: number;
  /** empty means every tier */
  tierIds: string[];
  published: boolean;
  addedAt: string;
}

export function contentForClient(items: ContentItem[], tierId: string | undefined): ContentItem[] {
  return items
    .filter((i) => i.published && (i.tierIds.length === 0 || (!!tierId && i.tierIds.includes(tierId))))
    .sort((a, b) => b.addedAt.localeCompare(a.addedAt));
}

export function searchContent(items: ContentItem[], q: string, category?: Category | null): ContentItem[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  return items.filter((i) => (!category || i.category === category) && words.every((w) => `${i.title} ${i.summary ?? ""} ${i.category}`.toLowerCase().includes(w)));
}

export function contentProblems(i: Pick<ContentItem, "title" | "kind" | "url" | "body" | "minutes">): string[] {
  const out: string[] = [];
  if (!i.title.trim()) out.push("Give it a title.");
  if (i.title.length > 80) out.push("Keep the title under 80 characters.");
  if (i.kind === "video" || i.kind === "link") {
    const d = i.url ? parseDemoUrl(i.url) : null;
    if (!d) out.push("Paste a full https link.");
    else if (i.kind === "video" && d.kind === "link") out.push("That isn't a video link. Use YouTube, Vimeo, Loom or your own upload, or make it a link instead.");
  }
  if (i.kind === "read" && (!i.body || i.body.trim().length < 40)) out.push("A read needs a bit more to it.");
  if (i.minutes != null && (i.minutes < 1 || i.minutes > 120)) out.push("Minutes between 1 and 120.");
  return out;
}

/** Exercise demos: Rhys's link for each exercise. Only https links that parse are kept. */
export function demoProblem(url: string): string | null {
  if (!url.trim()) return null;
  const d = parseDemoUrl(url);
  if (!d) return "Paste a full https link.";
  return null;
}
