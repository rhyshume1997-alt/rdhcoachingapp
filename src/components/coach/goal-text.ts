import type { ClientGoal } from "@/domain/engagement/goals";
import { fmtDate } from "@/lib/dates";

/** "100kg × 5 by 13 Dec 2026", "3 planned sessions a week" or "By 13 Dec 2026". */
export function goalDetail(g: ClientGoal) {
  if (g.kind === "lift") return `${g.targetKg}kg × ${g.reps}${g.by ? ` by ${fmtDate(g.by, "year")}` : ""}`;
  if (g.kind === "consistency") return `${g.perWeek} planned sessions a week`;
  return g.by ? `By ${fmtDate(g.by, "year")}` : "";
}

/** One line for an agreed goal, without saying the weight twice. */
export const goalLine = (g: ClientGoal) => [g.title, g.kind === "lift" && g.title.includes(`${g.targetKg}kg`) ? "" : goalDetail(g)].filter(Boolean).join(" · ");
