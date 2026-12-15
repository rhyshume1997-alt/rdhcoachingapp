import type { CSSProperties } from "react";

/** width over height of each mask in public/look (made by scripts/look-assets.mjs) */
const RATIO = {
  barbell: 3.504,
  trainers: 1.758,
  notebook: 1.627,
  envelope: 2.069,
  calendar: 1.057,
  plate: 1.678,
  kettlebell: 1.135,
  clipboard: 1.037,
  books: 2.096,
  "plate-iron": 0.996,
  hourglass: 1.124,
  sticky: 1.371,
  "badge-frame": 1,
  rack: 1.143,
  stopwatch: 1.111,
  tape: 1.846,
  bowl: 1.29,
  folder: 1.221,
  plug: 3.117,
  chain: 0.91,
  bench: 2.319,
  mug: 1.395,
  kettlebells: 2.474,
  chalk: 1.708,
  box: 1.524,
} as const;

export type DrawingName = keyof typeof RATIO;
export type DrawingSize = 24 | 32 | 40 | 48 | 64 | 80 | 96 | 120 | 140 | 160;

/**
 * A line drawing for a screen that's empty or finished. It's a mask painted in --ink (or --muted),
 * so it flips with the theme and never brings its own paper colour. `size` is its height in px;
 * the width follows the drawing. Decoration only: hidden from screen readers, never a button, and
 * it never moves on its own (a <Reveal> may wipe it in after a tap). Never on the workout logging screen.
 */
export function Drawing({ name, size = 120, tone = "ink", className }: { name: DrawingName; size?: DrawingSize; tone?: "ink" | "muted"; className?: string }) {
  const style = {
    "--dw-h": `${size}px`,
    "--dw-w": `${Math.round(size * RATIO[name])}px`,
    "--dw-src": `url(/look/${name}.webp)`,
  } as CSSProperties;
  return <span className={className ? `drawing ${className}` : "drawing"} data-tone={tone} data-drawing={name} aria-hidden="true" style={style} />;
}
