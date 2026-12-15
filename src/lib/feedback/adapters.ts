import type { FeedbackAdapter, FeedbackKind } from "./feedback";
import { playHabit, playPb, playSetTick } from "./ui-sounds";

/** Android and other Vibration API browsers. Short, distinct patterns, never long buzzes. */
export const VIBRATION_PATTERNS: Record<FeedbackKind, number | number[]> = {
  selection: 8,
  confirm: 12,
  warning: [20, 60, 20],
  setComplete: [14, 40, 22],
  habitComplete: [12, 36, 18],
  success: [18, 50, 18, 50, 36],
  ringClosed: [14, 40, 14, 40, 48],
  achievement: [24, 60, 24, 60, 70],
  record: [20, 50, 20, 50, 80],
  levelUp: [16, 40, 16, 40, 16, 40, 90],
  badge: [30, 70, 60],
  major: [30, 70, 30, 70, 30, 70, 110],
};

export function createVibrationAdapter(nav: Navigator | undefined = globalThis.navigator): FeedbackAdapter | null {
  if (!nav || typeof nav.vibrate !== "function") return null;
  return {
    id: "vibration",
    supports: () => true,
    play: (k) => {
      // browsers ignore (and warn about) vibration before the first user gesture
      const ua = (nav as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation;
      if (ua && !ua.hasBeenActive) return;
      nav.vibrate(VIBRATION_PATTERNS[k]);
    },
  };
}

/**
 * iOS 18+ Safari: toggling a native `<input type="checkbox" switch>` through a label click
 * inside a user gesture produces one light system haptic. That is all the web gets on iPhone.
 * We use it for light kinds only. Celebrations rely on visuals (and optional sound) instead
 * of pretending to be a heavier haptic. Feature detected; silently absent elsewhere.
 */
export function createIOSSwitchTickAdapter(doc: Document | undefined = globalThis.document): FeedbackAdapter | null {
  if (!doc) return null;
  const ua = globalThis.navigator?.userAgent ?? "";
  const isIOS = /iP(hone|od|ad)/.test(ua) || (/Macintosh/.test(ua) && (globalThis.navigator?.maxTouchPoints ?? 0) > 1);
  if (!isIOS) return null;
  const probe = doc.createElement("input");
  probe.type = "checkbox";
  probe.setAttribute("switch", "");
  // Safari 18+ exposes the switch attribute as a property
  if (!("switch" in probe)) return null;

  const label = doc.createElement("label");
  label.setAttribute("aria-hidden", "true");
  label.style.cssText = "position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;overflow:hidden;left:-9999px";
  probe.tabIndex = -1;
  label.appendChild(probe);
  doc.body.appendChild(label);

  const light = new Set<FeedbackKind>(["selection", "confirm", "setComplete", "habitComplete", "ringClosed", "success", "achievement", "record", "levelUp", "badge", "major"]);
  return {
    id: "ios-switch-tick",
    supports: (k) => light.has(k),
    play: () => label.click(),
  };
}

/**
 * Bridge for a future Capacitor shell (@capacitor/haptics). Registered with priority "first"
 * when window.Capacitor is present, so components keep calling the same service.
 */
interface CapacitorHapticsLike {
  impact(o: { style: "LIGHT" | "MEDIUM" | "HEAVY" }): Promise<void>;
  notification(o: { type: "SUCCESS" | "WARNING" | "ERROR" }): Promise<void>;
  selectionChanged(): Promise<void>;
}
export function createNativeHapticsAdapter(h: CapacitorHapticsLike): FeedbackAdapter {
  return {
    id: "native",
    supports: () => true,
    play: (k) => {
      switch (k) {
        case "selection":
          void h.selectionChanged();
          break;
        case "confirm":
          void h.impact({ style: "LIGHT" });
          break;
        case "setComplete":
        case "habitComplete":
          void h.impact({ style: "MEDIUM" });
          break;
        case "success":
        case "ringClosed":
          void h.notification({ type: "SUCCESS" });
          break;
        case "achievement":
        case "record":
        case "levelUp":
        case "badge":
        case "major":
          void h.impact({ style: "HEAVY" }).then(() => h.notification({ type: "SUCCESS" }));
          break;
        case "warning":
          void h.notification({ type: "WARNING" });
          break;
      }
    },
  };
}

/**
 * Optional sound, off by default. Synthesised with WebAudio so there are no audio files to
 * download during a workout. Short, low volume, rising intervals for bigger moments.
 */
export function createSoundAdapter(): FeedbackAdapter | null {
  const AC: typeof AudioContext | undefined =
    globalThis.AudioContext ?? (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  let ctx: AudioContext | null = null;
  // the three everyday sounds have their own short shapes (ui-sounds.ts); the bigger moments keep the rising tones
  const shaped: Partial<Record<FeedbackKind, (c: AudioContext) => void>> = { setComplete: playSetTick, habitComplete: playHabit, record: playPb };
  const tones: Partial<Record<FeedbackKind, number[]>> = {
    setComplete: [660, 880],
    habitComplete: [587, 784],
    success: [523, 659, 784],
    ringClosed: [587, 740, 880],
    achievement: [523, 659, 784, 1047],
    // a PR: a quick climb that lands high
    record: [659, 880, 1047, 1319],
    // a level up: the major arpeggio, one step further
    levelUp: [523, 659, 784, 1047, 1319],
    // a badge turning over: two bright notes
    badge: [880, 1175],
    major: [392, 523, 659, 784, 1047],
    warning: [330, 262],
  };
  return {
    id: "webaudio",
    supports: (k) => !!tones[k],
    play: (k) => {
      ctx ??= new AC();
      if (ctx.state === "suspended") void ctx.resume();
      const own = shaped[k];
      if (own) { own(ctx); return; }
      const seq = tones[k] ?? [];
      const t0 = ctx.currentTime;
      seq.forEach((f, i) => {
        const o = ctx!.createOscillator();
        const g = ctx!.createGain();
        o.type = "triangle";
        o.frequency.value = f;
        const s = t0 + i * 0.07;
        g.gain.setValueAtTime(0.0001, s);
        g.gain.exponentialRampToValueAtTime(0.07, s + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, s + 0.16);
        o.connect(g).connect(ctx!.destination);
        o.start(s);
        o.stop(s + 0.18);
      });
    },
  };
}
