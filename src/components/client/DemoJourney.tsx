"use client";

import { useMemo } from "react";
import { journey, journeyTarget } from "@/domain/engagement/journey";
import { addDays } from "@/domain/engagement/motivation";
import { TODAY } from "@/prototype/fixtures";
import { GOALS, LIFT_HISTORY } from "@/prototype/from-rhys";
import { WEEKS } from "@/prototype/plans";
import { useRoadmaps } from "@/prototype/plans-store";
import { DEMO_CLIENT_ID } from "@/prototype/setup-store";
import { Journey } from "./Journey";

// Demo only. Fill the earlier months of Jamie's synthetic history for the archive.
const start = "2025-09-08";
const weeks = WEEKS[DEMO_CLIENT_ID] ?? [];
const earlier = Array.from({ length: 71 }, (_, i) => addDays(start, Math.floor(i * 413 / 71)));
const demo = {
  today: TODAY, startedOn: start, planned: 4,
  trainedDays: [...earlier, ...weeks.flatMap(w => [0, 1, 3, 5].slice(0, w.sessionsDone).map(n => addDays(w.weekStart, n))),
    "2026-11-30", "2026-12-01", "2026-12-03", "2026-12-04"],
  habits: Array.from({ length: 453 }, (_, i) => ({ date: addDays(start, i), done: i % 6 ? 3 : 0 })),
  checkins: [...Array.from({ length: 59 }, (_, i) => addDays(start, i * 7 + 6)),
    ...weeks.filter(w => w.checkinIn).map(w => addDays(w.weekStart, 6))],
  records: Object.values(LIFT_HISTORY).flatMap(h => h.points.slice(1).map(p => ({ date: p.date, name: h.name, record: p }))),
  target: journeyTarget(GOALS, LIFT_HISTORY, TODAY),
};

export function DemoJourney() {
  const [all] = useRoadmaps();
  const data = useMemo(() => journey({ ...demo, stages: all[DEMO_CLIENT_ID]?.phases ?? [] }), [all]);
  return <Journey data={data} />;
}
