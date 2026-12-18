import { addDays } from "./motivation";
import { mapLiftGoal } from "./goals";
import { daysBetween, type Goal, type LiftHistory } from "./progress";
import { countedSessionDays } from "./game";

export type Stage = { title: string; goal: string; startsOn: string; weeks: number };
export type Period = { kind: "Week" | "Month" | "Six months" | "Year"; title: string; from: string; to: string };
export type Recap = Period & { training: number; habits: number; checkins: number; records: number; highlight?: string; set?: string };

export interface JourneyData {
  today: string;
  start: string | null;
  stages: Stage[];
  target?: { label: string; percent: number; estimate?: number; trend: boolean };
  recaps: Recap[];
  next?: string;
}

const monthName = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

// Count anniversaries from the original date, including leap-day and month-end starts.
function anniversary(start: string, n: number) {
  const date = new Date(start);
  const month = date.getUTCMonth() + n;
  const year = date.getUTCFullYear();
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(last, date.getUTCDate()))).toISOString().slice(0, 10);
}

export function periods(start: string, today: string) {
  const closed: Period[] = [];
  let next: string | undefined;
  function add(period: Period) {
    const opens = addDays(period.to, 1);
    if (opens <= today) closed.push(period);
    else if (!next || opens < next) next = opens;
    return opens <= today;
  }
  // Week 1 is a preview. Week 4 covers the first full block, then each four-week block.
  for (let week = 1; ; week = week === 1 ? 4 : week + 4) {
    const from = addDays(start, Math.max(0, week - 4) * 7);
    if (!add({ kind: "Week", title: "Week " + week, from, to: addDays(start, week * 7 - 1) })) break;
  }
  for (let from = start; ; ) {
    const end = anniversary(from.slice(0, 7) + "-01", 1);
    if (!add({ kind: "Month", title: monthName.format(new Date(from)), from, to: addDays(end, -1) })) break;
    from = end;
  }
  for (const size of [6, 12]) {
    for (let n = size; ; n += size) {
      const title = size === 6 ? (n === 6 ? "First six months" : "Months " + (n - 5) + "–" + n) : "Year " + n / 12;
      if (!add({ kind: size === 6 ? "Six months" : "Year", title, from: anniversary(start, n - size), to: addDays(anniversary(start, n), -1) })) break;
    }
  }
  return { closed: closed.sort((a, b) => b.to.localeCompare(a.to) || a.from.localeCompare(b.from)), next };
}

export function stageProgress(stage: Stage, today: string) {
  const days = stage.weeks * 7;
  const elapsed = daysBetween(stage.startsOn, today);
  return {
    end: addDays(stage.startsOn, days - 1),
    week: Math.max(0, Math.min(stage.weeks, 1 + Math.floor(elapsed / 7))),
    remaining: days - elapsed,
    percent: elapsed >= days ? 100 : Math.max(0, Math.min(99, Math.round(elapsed / days * 100))),
  };
}

export function journeyTarget(goals: Goal[], history: Record<string, LiftHistory>, today: string) {
  let reached: JourneyData["target"];
  for (const goal of goals) {
    if (!goal.exerciseId || !goal.targetKg || !goal.reps) continue;
    const points = history[goal.exerciseId]?.points.filter(p => p.loadKg > 0 && p.reps > 0 && p.reps <= 12);
    if (!points?.length) continue;
    const map = mapLiftGoal(points, goal.targetKg, goal.reps, today);
    if (!map) continue;
    if (map.hit) {
      reached ??= { label: goal.label, percent: 100, trend: false };
      continue;
    }
    return {
      label: goal.label, percent: Math.min(99, Math.round(map.journey * 100)),
      estimate: map.weeksNeeded || undefined, trend: map.rateFrom === "trend",
    };
  }
  return reached;
}

export function journey(input: {
  today: string; startedOn: string | null; stages: Stage[]; target?: JourneyData["target"];
  trainedDays: string[]; planned: number; checkins: string[];
  habits: { date: string; done: number }[]; records: { date: string; name: string; record?: { loadKg: number; reps: number } }[];
}): JourneyData {
  const { today, stages, target, trainedDays, planned, checkins, habits, records } = input;
  const firstLog = [trainedDays[0], checkins[0], habits.find(h => h.done > 0)?.date]
    .filter((day): day is string => !!day).sort()[0];
  const start = input.startedOn ?? [stages[0]?.startsOn, firstLog]
    .filter((day): day is string => !!day).sort()[0] ?? null;
  const data: JourneyData = { today, start, target, stages, recaps: [] };
  if (!start || start > today) return data;
  const { closed, next } = periods(start, today);
  data.next = next;
  const days = countedSessionDays(trainedDays, planned, start, today);
  const ticks = habits.filter(h => h.done > 0);
  for (const period of closed) {
    const inside = (day: string) => day >= period.from && day <= period.to;
    const training = days.filter(inside).length;
    const completed = ticks.filter(h => inside(h.date)).length;
    const sent = checkins.filter(inside).length;
    const wins = records.filter(r => inside(r.date));
    if (!training && !completed && !sent && !wins.length) continue;
    const win = wins.reduce<typeof wins[number] | undefined>((last, r) => !last || r.date > last.date ? r : last, undefined);
    data.recaps.push({
      ...period, training, habits: completed, checkins: sent, records: wins.length, highlight: win?.name,
      set: win?.record && win.record.loadKg > 0 ? win.record.loadKg + " kg × " + win.record.reps : undefined,
    });
  }
  return data;
}
