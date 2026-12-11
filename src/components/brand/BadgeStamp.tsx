import type { CSSProperties } from "react";
import type { BadgeGroup } from "@/domain/engagement/game";
import type { DrawingName } from "./Drawing";

/** The drawing inside each group's stamp. */
export const BADGE_ART: Record<BadgeGroup, DrawingName> = {
  Training: "barbell",
  Records: "plate-iron",
  "Check-ins": "clipboard",
  Habits: "sticky",
  Time: "hourglass",
};

/**
 * A badge drawn as an ink stamp: the beaded round frame, the group's line drawing and the badge's
 * short mark in Bebas Neue. Both drawings are masks painted in the text colour, so it flips with
 * the theme (--accent-ink when earned; faint --muted while locked). Decoration: the card it sits on
 * carries the words. It doesn't move by itself; wrap it in <Stamp> for the press.
 */
export function BadgeStamp({ group, mark, size = 72, earned = true }: { group: BadgeGroup; mark: string; size?: number; earned?: boolean }) {
  const style = { "--bs": `${size}px`, "--dw-src": `url(/look/${BADGE_ART[group]}.webp)` } as CSSProperties;
  return (
    <span className="bstamp" data-earned={earned ? "" : undefined} data-group={group} style={style} aria-hidden="true">
      <span className="bstamp-frame" />
      <span className="bstamp-in">
        <span className="bstamp-art" />
        <span className="bstamp-mark">{mark}</span>
      </span>
    </span>
  );
}
