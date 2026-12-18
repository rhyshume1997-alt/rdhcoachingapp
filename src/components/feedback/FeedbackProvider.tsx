"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { MotionConfig, useReducedMotion } from "motion/react";
import { FeedbackService, type FeedbackCapabilities, type FeedbackKind, type FeedbackSettings } from "@/lib/feedback/feedback";
import { createIOSSwitchTickAdapter, createNativeHapticsAdapter, createSoundAdapter, createVibrationAdapter } from "@/lib/feedback/adapters";
import { Celebration, type CelebrationSpec } from "@/components/motion/Celebration";

interface Ctx {
  emit: (k: FeedbackKind) => void;
  celebrate: (c: CelebrationSpec) => void;
  settings: FeedbackSettings;
  update: (p: Partial<FeedbackSettings>) => void;
  capabilities: FeedbackCapabilities;
  reduced: boolean;
}

const FeedbackCtx = createContext<Ctx | null>(null);
const KEY = "rdh:feedback-settings:v1";

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const systemReduced = useReducedMotion() ?? false;
  const [settings, setSettings] = useState<FeedbackSettings>({ haptics: true, sound: false, reducedMotion: false });
  const [caps, setCaps] = useState<FeedbackCapabilities>({ haptics: "none", sound: false });
  const [celebration, setCelebration] = useState<CelebrationSpec | null>(null);
  const svc = useRef<FeedbackService | null>(null);

  if (!svc.current) svc.current = new FeedbackService(settings);

  useEffect(() => {
    const s = svc.current!;
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<FeedbackSettings> | null;
      if (saved) setSettings((p) => ({ ...p, ...saved }));
    } catch {
      /* ignore */
    }
    const cap = (globalThis as unknown as { Capacitor?: { Plugins?: { Haptics?: Parameters<typeof createNativeHapticsAdapter>[0] } } }).Capacitor;
    if (cap?.Plugins?.Haptics) s.registerHaptics(createNativeHapticsAdapter(cap.Plugins.Haptics), "first");
    type Bridge = { postMessage(kind: string): void };
    const phone = window as Window & { rdhTap?: Bridge; webkit?: { messageHandlers?: { rdhTap?: Bridge } } };
    const tap = phone.webkit?.messageHandlers?.rdhTap ?? phone.rdhTap;
    if (tap) s.registerHaptics({ id: "native", supports: () => true, play: kind => tap.postMessage(kind) }, "first");
    const vib = createVibrationAdapter();
    if (vib) s.registerHaptics(vib);
    const ios = createIOSSwitchTickAdapter();
    if (ios) s.registerHaptics(ios);
    const snd = createSoundAdapter();
    if (snd) s.registerSound(snd);
    setCaps(s.capabilities());
  }, []);

  const reduced = systemReduced || settings.reducedMotion;
  useEffect(() => {
    svc.current!.settings = { ...settings, reducedMotion: reduced };
    // CSS reads this too: presses and shakes stop when "Less movement" is on
    document.documentElement.dataset.motion = reduced ? "less" : "full";
  }, [settings, reduced]);

  const update = useCallback((p: Partial<FeedbackSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...p };
      try {
        localStorage.setItem(KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);

  const value = useMemo<Ctx>(
    () => ({
      emit: (k) => svc.current!.emit(k),
      celebrate: (c) => {
        if (c.haptic !== false) svc.current!.emit(c.level === 5 ? "major" : "achievement");
        setCelebration({ ...c, key: Date.now() });
      },
      settings,
      update,
      capabilities: caps,
      reduced,
    }),
    [settings, update, caps, reduced],
  );

  return (
    <FeedbackCtx.Provider value={value}>
      <MotionConfig reducedMotion={reduced ? "always" : "never"}>
        {children}
        <Celebration spec={celebration} reduced={reduced} onDone={() => setCelebration(null)} />
      </MotionConfig>
    </FeedbackCtx.Provider>
  );
}

export function useFeedback() {
  const c = useContext(FeedbackCtx);
  if (!c) throw new Error("useFeedback outside FeedbackProvider");
  return c;
}
