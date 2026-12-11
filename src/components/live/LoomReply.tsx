"use client";

import { useState } from "react";
import { loomFromEmbed, loomPlayerSrc } from "@/domain/coaching/loom";
import { I } from "@/components/client/icons";

/**
 * Rhys's Loom video on a check-in reply. Nothing from Loom loads until the client taps play: before
 * that it's a plain button drawn by the app. "Open in Loom" is there if the player won't load.
 */
export function LoomReply({ embed }: { embed: string }) {
  const [on, setOn] = useState(false);
  const v = loomFromEmbed(embed);
  if (!v) return null;
  return (
    <section className="rx-loom" aria-label="Rhys's video">
      <div className="rx-h">Rhys sent you a video</div>
      {on ? (
        <iframe className="rx-loom-frame" src={loomPlayerSrc(v)} title="Rhys's video" allow="autoplay; fullscreen; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
      ) : (
        <button type="button" className="rx-loom-frame rx-loom-poster" onClick={() => setOn(true)} aria-label="Play Rhys's video">
          <span className="rx-loom-play"><I.play size={22} /></span>
          <span className="rx-loom-t">Tap to play. It loads from Loom.</span>
        </button>
      )}
      <a className="rx-loom-open" href={v.share} target="_blank" rel="noopener noreferrer">Open in Loom</a>
    </section>
  );
}
