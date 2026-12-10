import type { Transition } from "motion/react";
import type { FeedbackLevel } from "@/lib/feedback/feedback";

/**
 * Motion tokens. Every animation in the app picks from these, never ad hoc values.
 *
 * Principles
 * 1. Input first: the pressed state appears on pointer down, within one frame.
 * 2. Never block: no animation delays the next action. Celebrations play over the UI and
 *    can be tapped through; the workout stays interactive underneath.
 * 3. Intensity follows significance (levels 1 to 5). Routine taps are small and fast.
 * 4. Nothing moves on its own. Motion is a response to the client, matching the website's
 *    calm policy. No idle loops, no attention seeking pulses.
 * 5. Reduced motion swaps movement for opacity and colour, keeping the information.
 */

export const spring = {
  /** button compression and release: very stiff, no visible wobble */
  press: { type: "spring", stiffness: 1100, damping: 42, mass: 0.5 } satisfies Transition,
  /** layout changes, sheets, row expansion */
  snap: { type: "spring", stiffness: 620, damping: 44, mass: 0.8 } satisfies Transition,
  /** progress bars and counters settling */
  settle: { type: "spring", stiffness: 210, damping: 30, mass: 1 } satisfies Transition,
  /** rewards: a single overshoot, then still */
  reward: { type: "spring", stiffness: 420, damping: 15, mass: 0.7 } satisfies Transition,
} as const;

export const duration = { instant: 0.08, fast: 0.16, base: 0.24, reveal: 0.42, story: 0.7 } as const;
export const ease = { out: [0.22, 1, 0.36, 1] as const, in: [0.55, 0, 1, 0.45] as const };

/** Pressed scale by control size: big targets move less so they do not feel mushy. */
export const pressScale = { small: 0.92, medium: 0.96, large: 0.975 } as const;

export interface LevelSpec {
  /** visual scale of the reward pop */
  pop: number;
  /** milliseconds the celebration layer stays up (0 = none) */
  overlayMs: number;
  confetti: 0 | 24 | 60 | 120;
  /** whether the moment deserves a full screen takeover */
  takeover: boolean;
}

export const LEVELS: Record<FeedbackLevel, LevelSpec> = {
  1: { pop: 1, overlayMs: 0, confetti: 0, takeover: false },
  2: { pop: 1.12, overlayMs: 0, confetti: 0, takeover: false },
  3: { pop: 1.18, overlayMs: 0, confetti: 0, takeover: true },
  4: { pop: 1.24, overlayMs: 1800, confetti: 60, takeover: false },
  5: { pop: 1.3, overlayMs: 3200, confetti: 120, takeover: true },
};

/**
 * The game moments: points, levels, badges and the habit ring. Each one plays only because the
 * client did something (a tap, or arriving on the finish screen after tapping Finish). None loops.
 * A tap anywhere skips a sequence to its end; reduced motion shows the end state straight away.
 */
export const game = {
  /** "+10" travelling from where it was earned to the level bar */
  fly: { duration: 0.62, ease: [0.4, 0, 0.2, 1] as const },
  /** a number counting up to its new value */
  count: { duration: 0.9, ease: [0.16, 1, 0.3, 1] as const },
  /** the level bar filling: a little slower than settle so the fill is felt */
  fill: { type: "spring", stiffness: 120, damping: 22, mass: 1 } satisfies Transition,
  /** a badge turning over */
  flip: { type: "spring", stiffness: 260, damping: 20, mass: 0.9 } satisfies Transition,
  /** the ring closing, the level number changing, a badge landing: one overshoot, then still */
  pop: { type: "spring", stiffness: 520, damping: 14, mass: 0.6 } satisfies Transition,
  /** gaps between the beats of the finish screen, in seconds */
  beats: { points: 0.9, fill: 1.5, badge: 2.6, levelUp: 3.4 },
} as const;
