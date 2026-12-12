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
export const ease = { out: [0.22, 1, 0.36, 1] as const, in: [0.55, 0, 1, 0.45] as const, inOut: [0.65, 0, 0.35, 1] as const };

/**
 * CSS transitions on Rhys's desktop screens, in seconds. All under 300ms: micro-interactions
 * (press, hover, a chevron turning) 100–150ms, panels and disclosures 150–250ms, drawers
 * 200–300ms. Exits run about 20% faster than enters. ease-out is the default, ease-in-out for
 * things that move or morph on screen, plain ease for hover colour changes.
 */
// The numbers are the shared `ui` scale below (panel = popover, drawer = sheet, exit = exitRatio,
// enter-from = enterScale), so Rhys's screens and the client app move alike.

/** Pressed scale by control size: big targets move less so they do not feel mushy. Never deeper than 0.97. */
export const pressScale = { small: 0.97, medium: 0.97, large: 0.975 } as const;

/**
 * UI timing, after Emil Kowalski's rules for interface motion:
 * - everyday UI stays under 300ms: micro-interactions 100 to 150ms, popovers 150 to 250ms,
 *   sheets 200 to 300ms; exits run about 20% faster than enters
 * - ease-out to enter and leave (and by default), ease-in-out for things moving across the
 *   screen, plain ease for hover and toasts (toasts a touch slower)
 * - only transform and opacity move; things enter from 0.95 scale, never from 0
 * - things seen many times a day (tabs, ticking a set) barely move; keyboard actions don't animate
 * One-off moments (celebrations, the finish screen, Wrapped) may run longer, but every step skips on a tap.
 */
export const curve = {
  out: [0.23, 1, 0.32, 1] as const,
  inOut: [0.77, 0, 0.175, 1] as const,
  ease: [0.25, 0.1, 0.25, 1] as const,
};
export const ui = {
  /** presses, toggles, ticks */
  micro: 0.12,
  /** popovers, inline confirms, expanding a row */
  popover: 0.2,
  /** sheets and drawers */
  sheet: 0.26,
  /** toasts: a touch slower than a popover */
  toast: 0.3,
  /** Wrapped cards moving across */
  card: 0.32,
  /** a food bar draining or refilling */
  drain: 0.34,
  /** exits as a share of their enter */
  exitRatio: 0.8,
  /** where things enter from, and how far a press goes */
  enterScale: 0.95,
  press: 0.97,
  /** an icon in a nav tab, rail link or Set up tile, pressed: a touch deeper than the control around it */
  iconPress: 0.88,
  // the same numbers under the names Rhys's desktop screens use (coach-ui and the calendar)
  panel: 0.2,
  drawer: 0.26,
  exitFactor: 0.8,
  panelFrom: 0.95,
} as const;

/**
 * Submit feedback (SubmitButton / useSubmitState). A press that worked turns the whole button
 * --ok green with a tick and a past-tense word for `doneMs`, then it settles back. A press that
 * failed shakes once sideways (transform only) and the message says what went wrong. Reduced
 * motion and "Less movement" keep the colour and the tick, and drop the shake and the pop.
 */
export const submit = {
  /** how long "Saved" stays before the button settles back */
  doneMs: 1100,
  /** a sheet that closes after a submit waits this long first, so the green is seen (never blocks) */
  seeMs: 450,
  /** the tick and colour coming in */
  in: ui.micro,
  /** one sideways shake, px, and its length in seconds */
  shake: [0, -6, 6, -4, 4, 0] as const,
  shakeS: 0.28,
} as const;

/** Ready-made tweens: `.in` for entering, `.out` for leaving (about 20% faster). */
const pair = (d: number, e: readonly number[]) => ({
  in: { duration: d, ease: e } as Transition,
  out: { duration: Math.round(d * ui.exitRatio * 1000) / 1000, ease: e } as Transition,
});
export const tween = {
  micro: pair(ui.micro, curve.out),
  popover: pair(ui.popover, curve.out),
  sheet: pair(ui.sheet, curve.out),
  toast: pair(ui.toast, curve.ease),
  card: pair(ui.card, curve.inOut),
  /** reduced motion: a quick fade, or nothing */
  fade: pair(ui.micro, curve.out),
  none: { in: { duration: 0 } as Transition, out: { duration: 0 } as Transition },
} as const;

const bez = (c: readonly number[]) => `cubic-bezier(${c.join(",")})`;
/** The same numbers as CSS custom properties, set on the client app's root so CSS transitions use them too. */
export const uiCssVars = {
  "--ui-micro": `${ui.micro * 1000}ms`,
  "--ui-popover": `${ui.popover * 1000}ms`,
  "--ui-sheet": `${ui.sheet * 1000}ms`,
  "--ui-drain": `${ui.drain * 1000}ms`,
  "--ui-ease-out": bez(curve.out),
  "--ui-ease-in-out": bez(curve.inOut),
  "--ui-ease": bez(curve.ease),
  "--ui-press": `${ui.press}`,
  "--ui-icon-press": `${ui.iconPress}`,
  "--ui-enter": `${ui.enterScale}`,
  "--ui-done": `${submit.doneMs}ms`,
} as Record<string, string>;

const ms = (s: number) => `${Math.round(s * 1000)}ms`;
const bezier = (b: readonly number[]) => `cubic-bezier(${b.join(",")})`;

/** The tokens above as CSS custom properties, set once on Rhys's layout so stylesheets read them. */
export const motionCssVars = {
  "--m-micro": ms(ui.micro),
  "--m-panel": ms(ui.popover),
  "--m-panel-exit": ms(ui.popover * ui.exitRatio),
  "--m-drawer": ms(ui.sheet),
  "--m-ease-out": bezier(ease.out),
  "--m-ease-in-out": bezier(ease.inOut),
  "--m-press": String(ui.press),
  "--m-panel-from": String(ui.enterScale),
} as Record<string, string>;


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

/**
 * Celebrations: confetti cannons from the bottom corners and the mascot's clips. One-off moments,
 * so they run longer than UI motion, but a tap anywhere clears them and nothing waits on them.
 */
export const confetti = {
  /** how long the pieces fly before they're gone, by size, in ms */
  lifeMs: { small: 1100, medium: 1500, large: 1900 },
  /** the last part of a piece's life, fading out */
  fadeMs: 450,
  /** px/s²: a short arc, not a float */
  gravity: 1500,
  /** share of the screen height the pieces reach at the top of their arc */
  reach: { small: 0.38, medium: 0.5, large: 0.62 },
  /** how far the cannons lean in from straight up, in radians, and how much they spread */
  lean: 0.42,
  spread: 0.34,
  /** air drag per second (velocity multiplier) */
  drag: 0.55,
  /** reduced motion: one soft accent wash instead */
  flash: { peak: 0.14, ms: 420 },
} as const;

/**
 * Small drawn moments: a stamp pressing on, a line drawing itself, a drawing wiped in. Each one plays
 * once, and only because of the person's own tap (logging a set, Send, Agree it, Next). Arriving on a
 * screen any other way, or with reduced motion / "Less movement", shows the still end state. They
 * sit in the page, never over it, so nothing waits on them and every tap goes straight through.
 */
export const moment = {
  /** a PR: specks of chalk drift off the PR tag and fade */
  chalk: { s: 0.32, specks: 7, drift: 14 },
  /** a line drawing wiped in left to right (the barbell on the finish screen) */
  wipe: 0.45,
  /** a stamp or badge pressing down onto the page: from this scale to 1 */
  stamp: { s: 0.24, from: 1.12 },
  /** the round seal on a sent check-in */
  seal: 0.38,
  /** two hairlines drawing in from a card's ends until they meet (a goal agreed) */
  meet: 0.35,
  /** the hairline under "All replied" and "Nobody needs you right now", and their words settling */
  settle: 0.3,
  /** the hairline under "Session 01" */
  underline: 0.28,
  /** the week's day markers joined by one line ("Week done") */
  join: 0.34,
  /** plates sliding onto the bar sleeve: the whole stack, shared out across the plates */
  plates: 0.2,
  /** how far a plate slides in from, px */
  plateFrom: 18,
  /** a lift's chart line drawing in when it's opened */
  chart: 0.4,
  /** one recap card sliding across after Next */
  recap: 0.22,
  /** a small gap between one beat and the next (the stamp after the wipe) */
  gap: 0.06,
  ease: curve.out,
} as const;

export const mascot = {
  /** the clips are rendered at this rate and frame count (see remotion/) */
  fps: 20,
  frames: 30,
  /** on-screen size in CSS px */
  size: 112,
  /** how long it stays after the clip ends, and its fade */
  holdMs: 500,
  /** reduced motion: how long the still frame shows */
  stillMs: 1400,
  /** the frame used as the still */
  stillFrame: 18,
} as const;
