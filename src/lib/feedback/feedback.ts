/**
 * Central feedback service: one call site per meaningful event, many possible outputs.
 *
 * Components call `feedback.emit("setComplete")`. They never call navigator.vibrate,
 * play audio or know which platform they are on. Visual feedback is owned by the motion
 * system (see lib/motion) and is always present; haptics and sound are enhancements.
 *
 * Platform reality (researched December 2026, see docs/06-platform-feedback.md):
 * - Android Chrome / Samsung Internet: Vibration API works. Patterns are coarse buzzes.
 * - iOS Safari and iOS home screen PWAs: no Vibration API. iOS 18+ plays a single system
 *   tick when a native switch control is toggled by a user tap. We use that one tick for
 *   light kinds only, and only inside a user gesture. It may stop working in future iOS.
 * - Desktop and Firefox: no haptics. Visual (and optional sound) only.
 * - A future Capacitor or native shell registers a NativeHapticsAdapter with real impact,
 *   notification and selection haptics. No component changes are needed.
 */

export type FeedbackKind =
  | "selection" // level 1: tapping a control, stepping a value
  | "confirm" // level 1: confirming an action, toggling a habit off
  | "setComplete" // level 2: completing a set
  | "habitComplete" // level 2: completing a daily habit
  | "ringClosed" // level 3: the last of today's habits ticked, so the ring closes
  | "success" // level 3: finishing a workout or weekly check in
  | "achievement" // level 4: personal record, milestone
  | "record" // level 4: a set that beats one of their own bests, in the tap that logs it
  | "levelUp" // level 4: points tip them into the next level, in the tap that earned them
  | "badge" // level 4: turning over a badge they've just earned
  | "major" // level 5: phase complete, annual recap
  | "warning"; // a rejected or risky action, e.g. undo window expiring, sync error

export type FeedbackLevel = 1 | 2 | 3 | 4 | 5;

export const LEVEL_OF: Record<FeedbackKind, FeedbackLevel> = {
  selection: 1,
  confirm: 1,
  warning: 1,
  setComplete: 2,
  habitComplete: 2,
  success: 3,
  ringClosed: 3,
  achievement: 4,
  record: 4,
  levelUp: 4,
  badge: 4,
  major: 5,
};

export interface FeedbackSettings {
  haptics: boolean;
  sound: boolean;
  /** Mirrors prefers-reduced-motion unless the user overrides it in settings. */
  reducedMotion: boolean;
}

export interface FeedbackAdapter {
  readonly id: string;
  /** Can this adapter produce output for this kind right now? */
  supports(kind: FeedbackKind): boolean;
  play(kind: FeedbackKind): void;
}

export interface FeedbackCapabilities {
  haptics: "native" | "vibration" | "ios-switch-tick" | "none";
  sound: boolean;
}

type Listener = (kind: FeedbackKind, level: FeedbackLevel) => void;

export class FeedbackService {
  private hapticAdapters: FeedbackAdapter[] = [];
  private soundAdapter: FeedbackAdapter | null = null;
  private listeners = new Set<Listener>();
  private lastAt = new Map<FeedbackKind, number>();

  constructor(public settings: FeedbackSettings) {}

  /** Adapters are tried in order; the first that supports a kind wins. Native first. */
  registerHaptics(adapter: FeedbackAdapter, priority: "first" | "last" = "last") {
    this.hapticAdapters = this.hapticAdapters.filter((a) => a.id !== adapter.id);
    if (priority === "first") this.hapticAdapters.unshift(adapter);
    else this.hapticAdapters.push(adapter);
  }

  registerSound(adapter: FeedbackAdapter) {
    this.soundAdapter = adapter;
  }

  /** Visual layers subscribe here (e.g. the celebration overlay listens for level 4+). */
  subscribe(fn: Listener) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  capabilities(): FeedbackCapabilities {
    const first = this.hapticAdapters.find((a) => a.supports("setComplete") || a.supports("selection"));
    return {
      haptics: (first?.id as FeedbackCapabilities["haptics"]) ?? "none",
      sound: !!this.soundAdapter,
    };
  }

  emit(kind: FeedbackKind) {
    // collapse accidental double taps so feedback never stutters
    const t = Date.now();
    const prev = this.lastAt.get(kind) ?? 0;
    if (t - prev < 60) return;
    this.lastAt.set(kind, t);

    const level = LEVEL_OF[kind];
    if (this.settings.haptics) {
      const a = this.hapticAdapters.find((x) => x.supports(kind));
      try {
        a?.play(kind);
      } catch {
        /* haptics are an enhancement, never an error */
      }
    }
    // routine level 1 interactions stay silent even with sound on
    if (this.settings.sound && level >= 2 && this.soundAdapter?.supports(kind)) {
      try {
        this.soundAdapter.play(kind);
      } catch {
        /* ignore */
      }
    }
    for (const l of this.listeners) l(kind, level);
  }
}
