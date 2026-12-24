import { fmtDate } from "@/lib/dates";
import { addDays } from "./roadmap";

/**
 * One focus Rhys publishes with a check-in reply. It runs for seven days from the day it's sent, and
 * how it's going is worked out from logs every time, never stored. A day with nothing logged is
 * never called a miss: it's listed on its own, so Rhys asks about it.
 */
export type FocusKind = "sessions" | "workout" | "habit" | "food" | "protein" | "other";
export interface FocusInput { body: string; kind: FocusKind; ref: string | null; target: number | null; loomAt: number | null }
/** hit; logged and short of it; only part of the day logged; nothing logged; not due that day; still to come */
export type DayState = "hit" | "short" | "part" | "none" | "off" | "todo";
export interface FocusDay { day: string; state: DayState }
export interface FocusView extends FocusInput { from: string; to: string; days: FocusDay[]; href: string | null; action: string | null; /** the habit or workout it was about has gone from their plan */ gone?: boolean }
export interface FocusOptions { habits: { id: string; label: string }[]; workouts: string[]; protein: boolean }

export const FOCUS_MAX = 200;
export const FOCUS_DAYS = 7;
export const LOOM_AT_MAX = 14_400;
export const FOCUS_KINDS: Record<FocusKind, string> = {
  other: "Nothing, I'll ask next time", sessions: "Workouts done", workout: "One workout", habit: "One habit", food: "Days with food logged", protein: "Days on their protein target",
};
const KINDS = Object.keys(FOCUS_KINDS) as FocusKind[];

/** "1:20", "01:02:03" or "80" as seconds. Null for blank, NaN for anything that isn't a time. */
export function parseAt(raw: string): number | null {
  const s = raw.trim();
  if (!s) return null;
  if (!/^\d{1,5}$|^\d{1,3}:[0-5]\d$|^\d:[0-5]\d:[0-5]\d$/.test(s)) return NaN;
  const n = s.split(":").reduce((a, x) => a * 60 + Number(x), 0);
  return n <= LOOM_AT_MAX ? n : NaN;
}
export const showAt = (n: number) => {
  const h = Math.floor(n / 3600), m = Math.floor((n % 3600) / 60), s = String(n % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
};

/** What's sent, tidied, or what's wrong with it. */
export function checkFocus(x: unknown): { ok: true; focus: FocusInput } | { ok: false; error: string } {
  const f = (x ?? {}) as Partial<FocusInput>;
  const bad = (error: string) => ({ ok: false as const, error });
  const body = typeof f.body === "string" ? f.body.trim() : "";
  if (!body) return bad("Write the focus, or close it.");
  if (body.length > FOCUS_MAX) return bad(`Keep the focus under ${FOCUS_MAX} characters.`);
  if (!f.kind || !KINDS.includes(f.kind)) return bad("Pick what to check it against.");
  const ref = f.kind === "habit" || f.kind === "workout" ? (typeof f.ref === "string" ? f.ref.trim() : "") : null;
  if (ref === "" || (ref && ref.length > 120)) return bad(f.kind === "habit" ? "Pick the habit." : "Pick the workout.");
  const target = f.kind === "other" ? null : f.target ?? NaN;
  if (target !== null && !(Number.isInteger(target) && target >= 1 && target <= FOCUS_DAYS)) return bad("Pick 1 to 7 for the week.");
  const loomAt = f.loomAt ?? null;
  if (loomAt !== null && !(Number.isInteger(loomAt) && loomAt >= 0 && loomAt <= LOOM_AT_MAX)) return bad("Write the video time like 1:20.");
  return { ok: true, focus: { body, kind: f.kind, ref, target, loomAt } };
}

export const focusEnd = (from: string) => addDays(from, FOCUS_DAYS - 1);

// the seven days have one of each weekday, and the dates are at the front of the line
const list = (days: string[]) => {
  const xs = days.map((d) => fmtDate(d, "day").split(/[ ,]/)[0]!);
  return xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`;
};
const training = (k: FocusKind) => k === "sessions" || k === "workout";
const unit = (k: FocusKind, n: number) => (training(k) ? (n === 1 ? "workout" : "workouts") : n === 1 ? "day" : "days");

export function focusCount(v: Pick<FocusView, "days" | "target">) {
  const of = (s: DayState) => v.days.filter((d) => d.state === s).map((d) => d.day);
  // extra earns nothing: it stops at what was agreed
  const hit = of("hit");
  return { done: Math.min(hit.length, v.target ?? hit.length), hit, short: of("short"), part: of("part"), none: of("none"), left: of("todo").length };
}

/** For the client: where they are, and when it runs to. No verdict. */
export function focusProgress(v: FocusView, today: string): string {
  const range = `${fmtDate(v.from, "day")} to ${fmtDate(v.to, "day")}`;
  if (v.target == null || v.gone) return range;
  const n = focusCount(v), gaps = n.part.length + (training(v.kind) ? 0 : n.none.length);
  // over, and short of it, but some days weren't logged: say so, or the count looks worse than it is
  const missing = today > v.to && n.done < v.target && gaps ? `. ${gaps} ${gaps === 1 ? "day wasn't" : "days weren't"} fully logged` : "";
  return `${n.done} of ${v.target} ${unit(v.kind, v.target)}${today <= v.to && n.done < v.target ? " so far" : ""}, ${range}${missing}`;
}

/** For Rhys at the next check-in: the count, the days, and whether it's short or just not logged. */
export function focusReview(v: FocusView): string[] {
  if (v.gone) return [`${v.kind === "habit" ? "That habit's" : "That workout's"} not on their plan any more, so there's nothing to count.`];
  if (v.target == null) return ["Nothing to count for this one. Ask how it went."];
  const n = focusCount(v), out = [`${n.done} of ${v.target} ${unit(v.kind, v.target)}, ${fmtDate(v.from, "day")} to ${fmtDate(v.to, "day")}.`];
  if (n.hit.length) out.push(`${training(v.kind) ? "Trained" : "Done"} on ${list(n.hit)}.`);
  if (n.short.length) out.push(`Logged and short on ${list(n.short)}.`);
  if (n.part.length) out.push(training(v.kind) ? `Started and not finished on ${list(n.part)}.` : `Only part logged on ${list(n.part)}, so it can't be judged.`);
  if (n.none.length && n.done < v.target) out.push(training(v.kind) ? `No workout logged on the other ${n.none.length} ${n.none.length === 1 ? "day" : "days"}.` : `Nothing logged on ${list(n.none)}.`);
  if (n.left) out.push(`${n.left} ${n.left === 1 ? "day" : "days"} still to run when they sent this.`);
  if (n.done >= v.target) return out;
  if (n.done + n.none.length + n.part.length >= v.target) out.push("Ask about the gaps before calling it missed.");
  return out;
}
