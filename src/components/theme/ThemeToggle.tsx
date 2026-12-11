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
      <button className="theme-btn" aria-label={`Theme: ${LABEL[pref]}. Switch to ${LABEL[next]}`} onClick={() => { emit("selection"); set(next); }}>
        <ThemeGlyph pref={pref} />
      </button>
    );
  }
  return (
    <div className="seg" role="radiogroup" aria-label="Appearance">
      {ORDER.map((p) => (
        <button key={p} role="radio" aria-checked={pref === p} onClick={() => { emit("selection"); set(p); }}>
          <ThemeGlyph pref={p} /> {LABEL[p]}
        </button>
      ))}
    </div>
  );
}

function ThemeGlyph({ pref }: { pref: ThemePref }) {
  const S = { width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.75, strokeLinecap: "square" as const };
  if (pref === "light") return <svg {...S} aria-hidden><circle cx="12" cy="12" r="4.5" /><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8" /></svg>;
  if (pref === "dark") return <svg {...S} aria-hidden><path d="M19.5 14.5A8 8 0 019.5 4.5a8 8 0 1010 10z" /></svg>;
  return <svg {...S} aria-hidden><circle cx="12" cy="12" r="8.5" /><path d="M12 3.5v17" /><path d="M12 3.5a8.5 8.5 0 010 17z" fill="currentColor" stroke="none" /></svg>;
}
