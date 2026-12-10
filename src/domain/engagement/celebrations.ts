/**
 * Which celebration each moment gets: how much confetti, from which cannons, and which mascot clip.
 *
 * Only these moments ever celebrate. Each one comes from something the client did (a tap, or
 * arriving on the finish screen after tapping Finish). There is deliberately no moment for extra
 * volume, extra sessions or bodyweight: they can't be named here, so they can't be celebrated.
 */

export type CelebrationMoment = "pr" | "badge" | "levelUp" | "goalStep" | "goalHit" | "milestone" | "checkIn";

/** The mascot's clips, one per kind of moment (rendered with Remotion into `public/celebrate/`). */
export type MascotClip = "fistPump" | "overhead" | "badge" | "jump" | "thumbsUp";

export type CelebrationSize = "small" | "medium" | "large";

export interface CelebrationPlan {
  moment: CelebrationMoment;
  size: CelebrationSize;
  /** small moments fire one cannon (bottom right); the rest fire both bottom corners */
  cannons: "one" | "both";
  /** confetti pieces in total; 0 under reduced motion */
  pieces: number;
  /** reduced motion: one soft flash instead of confetti */
  flash: boolean;
  mascot: MascotClip | null;
  /** reduced motion: the mascot shows as a still frame instead of playing */
  still: boolean;
}

const TABLE: Record<CelebrationMoment, { size: CelebrationSize; mascot: MascotClip | null; rank: number }> = {
  checkIn: { size: "small", mascot: "thumbsUp", rank: 1 },
  goalStep: { size: "medium", mascot: null, rank: 2 },
  milestone: { size: "medium", mascot: null, rank: 3 },
  badge: { size: "medium", mascot: "badge", rank: 4 },
  pr: { size: "large", mascot: "fistPump", rank: 5 },
  goalHit: { size: "large", mascot: "jump", rank: 6 },
  levelUp: { size: "large", mascot: "overhead", rank: 7 },
};

/** Confetti pieces by size. Small is one cannon, so it's a burst, not a shower. */
export const PIECES: Record<CelebrationSize, number> = { small: 18, medium: 40, large: 72 };

export function celebrationFor(moment: CelebrationMoment, opts: { reduced: boolean }): CelebrationPlan {
  const t = TABLE[moment];
  return {
    moment,
    size: t.size,
    cannons: t.size === "small" ? "one" : "both",
    pieces: opts.reduced ? 0 : PIECES[t.size],
    flash: opts.reduced,
    mascot: t.mascot,
    still: opts.reduced,
  };
}

/** When several land at once (the finish screen), only the biggest plays: one celebration, not a queue. */
export function biggestMoment(moments: readonly CelebrationMoment[]): CelebrationMoment | null {
  let best: CelebrationMoment | null = null;
  for (const m of moments) if (!best || TABLE[m].rank > TABLE[best].rank) best = m;
  return best;
}

/**
 * Session highlights that earn a celebration. Everything else (beating last time, all sets done,
 * the week done, a short session) stays as words on the finish screen.
 */
export function momentFromHighlight(kind: string): CelebrationMoment | null {
  if (kind === "goal_hit") return "goalHit";
  if (kind === "goal_step") return "goalStep";
  if (kind === "milestone") return "milestone";
  return null;
}
