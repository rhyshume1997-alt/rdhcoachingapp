"use client";

import { createDemoStore } from "./demo-store";
import type { ContentItem } from "@/domain/content/library";

/**
 * PROTOTYPE ONLY. Placeholder library items (Rhys replaces every one) and Rhys's exercise demo links.
 * No real videos are linked: video items are added by Rhys. Phase 1: `content_item`,
 * `content_audience` and `exercise_demo` tables, with RLS deciding who sees what.
 */
export interface ContentState { items: ContentItem[]; demos: Record<string, string> }

const P = "Placeholder: Rhys replaces this.";
export const INITIAL_CONTENT: ContentState = {
  items: [
    { id: "ct1", title: "How the app works", kind: "read", category: "Start here", minutes: 2, tierIds: [], published: true, addedAt: "2026-11-01",
      summary: P, body: "Log every set as you go. Weight and reps, that's it.\n\nCheck in on Sundays. It takes five minutes and it's how I adjust things.\n\nIf something hurts, or the gym's rammed, use the swap button. It only offers things that hit the same muscles." },
    { id: "ct2", title: "Eating out without wrecking the week", kind: "read", category: "Food", minutes: 3, tierIds: [], published: true, addedAt: "2026-11-20",
      summary: P, body: "Pick a protein first, then build round it.\n\nYou don't need to log it perfectly. A rough guess beats nothing.\n\nOne meal doesn't undo a week. Get straight back to normal at the next one." },
    { id: "ct3", title: "Bracing, properly", kind: "read", category: "Training", minutes: 2, tierIds: ["tier_1", "tier_2"], published: true, addedAt: "2026-11-12",
      summary: P, body: "Big breath into your belly, not your chest.\n\nHold it, then tense like someone's about to poke you in the stomach.\n\nKeep it through the hard part of the rep, breathe out at the top." },
    { id: "ct4", title: "Form fix checklist", kind: "link", category: "Training", url: "https://www.rdhcoaching.com/4-form-fix-checklist.html", tierIds: [], published: true, addedAt: "2026-10-30", summary: "On the RDH site" },
    { id: "ct5", title: "When motivation dips", kind: "read", category: "Mindset", minutes: 2, tierIds: [], published: true, addedAt: "2026-12-02",
      summary: P, body: "It will. Everyone's does.\n\nOn those days, do the first exercise and decide after that. Most of the time you'll finish.\n\nIf you don't, that's fine. Message me and we'll sort the week." },
    { id: "ct6", title: "Peak week, step by step", kind: "read", category: "Life stuff", minutes: 4, tierIds: ["tier_5"], published: true, addedAt: "2026-11-25",
      summary: P, body: "Only for prep clients. Everything here is planned with me first, so don't change anything off the back of this on your own." },
  ],
  demos: {},
};

const store = createDemoStore<ContentState>("rdh:demo:content:v1", INITIAL_CONTENT);
export const useContent = store.useStore;
export const resetContent = store.reset;
