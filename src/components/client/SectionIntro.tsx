"use client";

import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useEffect, useRef, useState } from "react";
import "./section-intro.css";

// Mixkit Stock Video Free License. Each file is a short, muted, locally served edit.
// https://mixkit.co/free-stock-video/healthy-woman-jumping-a-rope-40234/
// https://mixkit.co/free-stock-video/girl-taking-a-picture-of-her-food-in-a-restaurant-41848/
const clips = { workout: "/look/workout.mp4", food: "/look/meal-log.mp4" } as const;

export function SectionIntro({ section, title }: { title?: string; section: keyof typeof clips }) {
  const { reduced } = useFeedback();
  const ref = useRef<HTMLVideoElement>(null);
  const dismiss = useRef<() => void>(() => {});
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    const video = ref.current;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    const key = "rdh:intro:v2:" + section;
    if (!video || reduced || motion.matches || connection?.saveData || !navigator.onLine || document.hidden ||
        matchMedia("(forced-colors: active), (prefers-contrast: more)").matches) return;
    try {
      if (localStorage.getItem(key) || JSON.parse(localStorage.getItem("rdh:feedback-settings:v1") ?? "null")?.reducedMotion) return;
    } catch { return; }

    let stopped = false;
    dismiss.current = stop;
    let started = false;
    let timeout: number;
    function stop() {
      if (stopped) return;
      stopped = true;
      clearTimeout(timeout);
      setPlaying(false);
      video!.pause();
      video!.removeAttribute("src");
      video!.load();
      window.removeEventListener("pointerdown", cancelLateStart);
      motion.removeEventListener("change", stop);
      document.removeEventListener("visibilitychange", stop);
      for (const type of ["keydown", "scroll"]) window.removeEventListener(type, stop, true);
    }
    function show() {
      if (stopped) return;
      clearTimeout(timeout);
      try { localStorage.setItem(key, "seen"); } catch { /* optional */ }
      started = true;
      setPlaying(true);
      timeout = window.setTimeout(stop, 1100);
    }
    video.addEventListener("playing", show, { once: true });
    video.addEventListener("error", stop, { once: true });
    for (const type of ["keydown", "scroll"]) window.addEventListener(type, stop, { capture: true, passive: true });
    motion.addEventListener("change", stop);
    document.addEventListener("visibilitychange", stop);
    const cancelLateStart = () => { if (!started) stop(); };
    window.addEventListener("pointerdown", cancelLateStart, { once: true, passive: true });
    timeout = window.setTimeout(stop, 400);
    video.muted = true;
    video.src = clips[section];
    void video.play().catch(stop);
    return () => {
      window.removeEventListener("pointerdown", cancelLateStart);
      video.removeEventListener("playing", show);
      video.removeEventListener("error", stop);
      stop();
    };
  }, [section, reduced]);
  return <div className="section-intro" data-section={section} aria-hidden={!playing} data-playing={playing || undefined}>
    <video ref={ref} aria-hidden="true" muted playsInline disablePictureInPicture preload="none" />
    {playing && <button type="button" aria-label="Skip intro" onClick={() => dismiss.current()}>
      <span>{title ?? "Food"}</span>
      <small>Skip</small>
    </button>}
  </div>;
}
