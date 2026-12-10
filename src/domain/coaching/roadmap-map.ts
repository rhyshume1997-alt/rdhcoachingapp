import { addDays, endsOn, PHASE_LABEL, type Phase, type Roadmap, type WeekData } from "./roadmap";

/**
 * The roadmap drawn as a path: each phase is an area, each week a stop, the goal at the end.
 *
 * A finished week lights up when its planned sessions were done (capped at planned, so extra never
 * counts). A week that wasn't is just passed: no red, no "missed". Same as the roadmap status,
 * nothing is judged in a phase's first two weeks, so those are marked as settling in rather than
 * passed. The week in progress is "you are here". Nothing is stored; it's built from logs each time.
 */

export type StopState = "lit" | "passed" | "settling" | "here" | "ahead";

export interface MapStop {
  /** 1-based week within the phase */
  week: number;
  from: string;
  to: string;
  state: StopState;
  /** planned sessions done that week, capped at planned. Only for finished weeks */
  done?: number;
  planned?: number;
}

export interface MapArea { id: string; title: string; kind: string; goal: string; startsOn: string; endsOn: string; stops: MapStop[] }

export interface RoadmapMap {
  areas: MapArea[];
  /** where the path ends: the last phase's goal */
  goal: { title: string; on: string } | null;
  /** stops lit so far, across the whole map */
  lit: number;
  total: number;
}

/** `weeks` maps a phase id to its finished weeks, oldest first (from phaseWeeks). */
export function roadmapMap(r: Roadmap, today: string, weeks: Record<string, WeekData[]>): RoadmapMap {
  const phases = [...r.phases].sort((a, b) => a.startsOn.localeCompare(b.startsOn));
  let lit = 0, total = 0;
  const areas = phases.map((p: Phase): MapArea => {
    const done = weeks[p.id] ?? [];
    const stops = Array.from({ length: p.weeks }, (_, i): MapStop => {
      const from = addDays(p.startsOn, i * 7), to = addDays(from, 6);
      total++;
      if (today >= from && today <= to) return { week: i + 1, from, to, state: "here" };
      if (from > today) return { week: i + 1, from, to, state: "ahead" };
      const w = done.find((x) => x.weekStart === from);
      const planned = w?.sessionsPlanned ?? 0;
      const got = Math.min(w?.sessionsDone ?? 0, planned);
      const onPlan = planned > 0 && got >= planned;
      if (onPlan) lit++;
      return { week: i + 1, from, to, state: onPlan ? "lit" : i < 2 ? "settling" : "passed", done: got, planned };
    });
    return { id: p.id, title: p.title || PHASE_LABEL[p.kind], kind: PHASE_LABEL[p.kind], goal: p.goal, startsOn: p.startsOn, endsOn: endsOn(p), stops };
  });
  const last = phases.at(-1);
  return { areas, goal: last ? { title: last.goal || last.title, on: endsOn(last) } : null, lit, total };
}
