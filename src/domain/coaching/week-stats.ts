import { addDays } from "./booking";

export interface TrainingDay { day: string; sessions: number; sleep: number | null }
export interface WorkSet { id: string; name: string; kg: number; reps: number; day: string }

export function weekStats(end: string, days: TrainingDay[], sets: WorkSet[]) {
  const start = addDays(end, -6);
  const previous = addDays(end, -13);
  const current = days.filter(d => d.day >= start && d.day <= end);
  const prior = days.filter(d => d.day >= previous && d.day < start);
  function totals(rows: TrainingDay[]) {
    const nights = rows.flatMap(d => d.sleep == null ? [] : [d.sleep]);
    return {
      sessions: rows.reduce((n, d) => n + d.sessions, 0),
      nights: nights.length,
      sleep: nights.length ? Math.round(60 * nights.reduce((n, hours) => n + hours, 0) / nights.length) : null,
    };
  }
  // Compare like-for-like best sets. Never treat a lighter set of more reps as a strength gain.
  const byLoad = new Map<string, WorkSet>();
  const byReps = new Map<string, WorkSet>();
  const best = (map: Map<string, WorkSet>, key: string, s: WorkSet, field: "kg" | "reps") => {
    if ((map.get(key)?.[field] ?? 0) < s[field]) map.set(key, s);
  };
  for (const s of sets) {
    if (s.day < previous || s.day >= start) continue;
    best(byLoad, s.id + "/" + s.kg, s, "reps");
    best(byReps, s.id + "/" + s.reps, s, "kg");
  }
  const gains = new Map<string, { before: WorkSet; after: WorkSet; change: number }>();
  for (const s of sets) {
    if (s.day < start || s.day > end) continue;
    for (const before of [byLoad.get(s.id + "/" + s.kg), byReps.get(s.id + "/" + s.reps)]) {
      if (!before) continue;
      const change = s.kg === before.kg ? s.reps / before.reps - 1 : s.kg / before.kg - 1;
      if (change > (gains.get(s.id)?.change ?? 0)) gains.set(s.id, {before, after:s, change});
    }
  }
  return { start, end, current, now: totals(current), prior: totals(prior),
    gains: Array.from(gains.values()).sort((a,b) => b.change - a.change) };
}
