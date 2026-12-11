"use client";

import type { DailyAnswers } from "@/domain/coaching/daily-questions";
import { createDemoStore } from "./demo-store";

/**
 * PROTOTYPE ONLY. The demo client's answers to Rhys's daily questions, by day, in this browser.
 * Live, this is the daily_answer table: one row per client per day, today or yesterday only.
 */
const store = createDemoStore<Record<string, DailyAnswers>>("rdh:demo:daily-answers:v1", {});

export const useDailyAnswers = store.useStore;
export const readDailyAnswers = store.read;
export const saveDailyAnswers = store.save;
