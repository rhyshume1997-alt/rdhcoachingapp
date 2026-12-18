"use client";

import { useEffect, useState } from "react";
import { applyTheme, THEME_KEY, type ThemePref } from "@/lib/theme";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { usePrefSaver } from "./PrefSaver";

const ORDER: ThemePref[] = ["system", "light", "dark"];
const LABEL: Record<ThemePref, string> = { system: "System", light: "Light", dark: "Dark" };

export function useTheme() {
  const [pref, setPref] = useState<ThemePref>("system");
  const save = usePrefSaver();
  useEffect(() => {
    const saved = (localStorage.getItem(THEME_KEY) as ThemePref | null) ?? "system";
    setPref(saved);
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => { if ((localStorage.getItem(THEME_KEY) ?? "system") === "system") applyTheme("system"); };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  const set = (p: ThemePref) => {
    setPref(p);
    try { localStorage.setItem(THEME_KEY, p); } catch { /* private mode */ }
    applyTheme(p);
    // live: it follows them to their other devices (the demo keeps it on this phone)
    void save?.({ theme: p }).catch(() => {});
  };
  return { pref, set };
}

/** Segmented control: System / Light / Dark (or one button that cycles, when compact). */
export function ThemeToggle({ compact = false }: { compact?: boolean }) {
  const { pref, set } = useTheme();
  const { emit } = useFeedback();
  if (compact) {
    const next = ORDER[(ORDER.indexOf(pref) + 1) % ORDER.length]!;
    return (
      <button className="theme-btn top-text" aria-label={`Theme: ${LABEL[pref]}. Switch to ${LABEL[next]}`} onClick={() => { emit("selection"); set(next); }}>
        Theme
      </button>
    );
  }
  return (
    <div className="seg" role="radiogroup" aria-label="Appearance">
      {ORDER.map((p) => (
        <button key={p} role="radio" aria-checked={pref === p} onClick={() => { emit("selection"); set(p); }}>
          {LABEL[p]}
        </button>
      ))}
    </div>
  );
}
