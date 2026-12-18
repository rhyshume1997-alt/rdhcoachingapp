import { HABIT_MAX } from "./habit-step";

export type Reading = { day: string; steps: number };

export function reading(input: unknown, day: string): Reading {
  const data = input as Partial<Reading> | null;
  if (!data || data.day !== day) throw new Error("No total for this day. Check the date and try again.");
  if (typeof data.steps !== "number" || !Number.isSafeInteger(data.steps) || data.steps < 0 || data.steps > HABIT_MAX)
    throw new Error("Check the step total. Use a whole number between 0 and 100,000.");
  return { day, steps: data.steps };
}

// Daily totals only. Never sum raw samples from overlapping devices.
export function dailyCsv(text: string, day: string): Reading {
  const [header, ...rows] = text.trim().split(/\r?\n/);
  if (!/^date,steps$/i.test(header ?? "")) throw new Error("Use a CSV with just two columns, Date and Steps.");
  const matching = rows.filter(row => row.split(",")[0] === day);
  if (matching.length > 1) throw new Error("There’s more than one total for this date. Keep one source per day.");
  if (!matching.length) return reading(null, day);
  const match = /^\d{4}-\d{2}-\d{2},(\d+)$/.exec(matching[0]!);
  return reading({ day, steps: match ? Number(match[1]) : null }, day);
}
