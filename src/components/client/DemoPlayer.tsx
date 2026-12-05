"use client";

import { useState } from "react";
import { embedSrc, parseDemoUrl } from "@/domain/content/demo";
import { I } from "./icons";

/**
 * Plays Rhys's own demo video, or embeds a pasted YouTube/Vimeo link through the platform's
 * privacy-enhanced player. Nothing third party loads until the client taps play. Any other
 * link opens in a new tab.
 */
export function DemoPlayer({ url, label, name, empty }: { url?: string; label?: string; name: string; empty?: string }) {
  const [play, setPlay] = useState(false);
  const d = url ? parseDemoUrl(url) : null;
  if (!d) return <div className="demo-empty">{empty ?? "Rhys hasn't added a demo for this one yet. The cues below cover it."}</div>;
  if (d.kind === "link")
    return (
      <a className="demo-link" href={d.url} target="_blank" rel="noopener noreferrer">
        <span className="demo-ico"><I.link /></span>
        <span><b>{label ?? "Open guide"}</b><span className="t-xs muted" style={{ display: "block" }}>{d.host} · opens in a new tab</span></span>
        <I.chevron />
      </a>
    );
  if (d.kind === "video")
    return <video className="demo-frame" src={d.src} controls playsInline preload="none" aria-label={`${name} demo`} />;
  const src = embedSrc(d)!;
  return play ? (
    <iframe className="demo-frame" src={`${src}&autoplay=1`} title={`${name} demo`} allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
  ) : (
    <button className="demo-frame demo-poster" onClick={() => setPlay(true)} aria-label={`Play ${name} demo`}>
      <span className="demo-play"><I.play size={22} /></span>
      <span className="t-xs">Loads from {d.kind === "youtube" ? "YouTube" : d.kind === "loom" ? "Loom" : "Vimeo"} when you tap</span>
    </button>
  );
}
