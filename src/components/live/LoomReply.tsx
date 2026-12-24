"use client";

import { useState } from "react";
import { loomFromEmbed, loomPlayerSrc } from "@/domain/coaching/loom";
import type { FocusView } from "@/domain/coaching/published-focus";
import { I } from "@/components/client/icons";
import { FocusCard } from "./FocusCard";

/**
 * Rhys's Loom video on a check-in reply, with the focus it goes with beside it. Nothing from Loom
 * loads until the client taps play: before that it's a plain button drawn by the app. "Open in
 * Loom" is there if the player won't load.
 */
export function LoomReply({ embed, focus, today }: { embed: string; focus?: FocusView | null; today?: string }) {
  // null: not playing. Otherwise the second it starts from; `n` reloads the player on a second tap
  const [play, setPlay] = useState<{ at: number; n: number } | null>(null);
  const v = loomFromEmbed(embed);
  const card = focus && today ? <FocusCard f={focus} today={today} onWatch={v && focus.loomAt != null ? () => setPlay((p) => ({ at: focus.loomAt!, n: (p?.n ?? 0) + 1 })) : undefined} /> : null;
  if (!v) return card;
  const video = (
    <section className="rx-loom" aria-label="Rhys's video">
      <div className="rx-h">Rhys sent you a video</div>
      {play ? (
        <iframe key={play.n} className="rx-loom-frame" src={loomPlayerSrc(v, play.at)} title="Rhys's video" allow="autoplay; fullscreen; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
      ) : (
        <button type="button" className="rx-loom-frame rx-loom-poster" onClick={() => setPlay({ at: 0, n: 1 })} aria-label="Play Rhys's video">
          <span className="rx-loom-play"><I.play size={22} /></span>
          <span className="rx-loom-t">Tap to play. It loads from Loom.</span>
        </button>
      )}
      <a className="rx-loom-open" href={v.share} target="_blank" rel="noopener noreferrer">Open in Loom</a>
    </section>
  );
  return card ? <div className="rx-pair">{video}{card}</div> : video;
}
