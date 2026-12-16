import type { ReactNode } from "react";

/*
 * Small line pictures for empty and quiet moments (120×80). Strokes are currentColor, so they take the
 * theme; the one `accent` shape in each is coloured by `.scene .accent` in globals.css.
 */
export type SceneName = "sessions" | "pbs" | "checkins" | "offline" | "error" | "week" | "block" | "group";

const BODY: Record<SceneName, ReactNode> = {
  sessions: <>
    <path d="M14 68h92" strokeWidth="1" />
    <path d="M36 14v54M84 14v54" />
    <path d="M28 68l8-6M92 68l-8-6M36 62h48" />
    <path d="M36 28v5h4.5M84 28v5h-4.5" />
    <path className="accent" d="M16 30h88M30 26.5v7M90 26.5v7" strokeWidth="2" />
  </>,
  pbs: <>
    <rect x="16" y="44" width="88" height="16" rx="2" />
    <path d="M28 44v8M36 44v5M44 44v8M52 44v5M60 44v8M68 44v5M76 44v8M84 44v5M92 44v8" strokeWidth="1" />
    <path className="accent" d="M28 21l6 7-6 7-6-7z" strokeWidth="2" />
  </>,
  checkins: <>
    <path d="M50 14H41a3 3 0 0 0-3 3v50a3 3 0 0 0 3 3h38a3 3 0 0 0 3-3V17a3 3 0 0 0-3-3h-9" />
    <path d="M47 32h26M47 43h26M47 54h18" strokeWidth="1" />
    <rect className="accent" x="50" y="10" width="20" height="8" rx="2" strokeWidth="2" />
  </>,
  offline: <>
    <path d="M14 62h92" strokeWidth="1" />
    <path d="M18 62c5 0 5-9 10-9h5" />
    <path d="M33 47h6a5 5 0 0 1 5 5v2a5 5 0 0 1-5 5h-6z" />
    <path d="M44 50h7M44 56h7" />
    <rect x="66" y="34" width="28" height="28" rx="3" />
    <circle cx="80" cy="48" r="8" strokeWidth="1" />
    <circle cx="77" cy="48" r="1.25" />
    <circle cx="83" cy="48" r="1.25" />
    <path className="accent" d="M53 22l3.5 3.5L64 18" strokeWidth="2" />
  </>,
  error: <>
    <path d="M73.8 20.3A24 24 0 1 1 46.2 20.3" />
    <line className="accent" x1="60" y1="22" x2="60" y2="48" strokeWidth="2" />
  </>,
  week: <>
    <path d="M14 58h92" strokeWidth="1" />
    <rect x="15" y="33" width="14" height="14" rx="2" />
    <rect x="34" y="33" width="14" height="14" rx="2" />
    <rect x="53" y="33" width="14" height="14" rx="2" />
    <rect x="72" y="33" width="14" height="14" rx="2" />
    <rect className="accent" x="91" y="33" width="14" height="14" rx="2" strokeWidth="2" />
  </>,
  block: <>
    <rect x="18" y="18" width="84" height="44" rx="3" />
    <path d="M39 18v44M60 18v44M81 18v44M18 28h84" strokeWidth="1" />
    <path className="accent" d="M87.5 51.5l3 3 6.5-7" strokeWidth="2" />
  </>,
  group: <>
    <rect x="24" y="17" width="72" height="10" rx="2" />
    <rect className="accent" x="24" y="35" width="72" height="10" rx="2" strokeWidth="2" />
    <rect x="24" y="53" width="72" height="10" rx="2" />
  </>,
};

export function Scene({ name, width = 120, className }: { name: SceneName; width?: number; className?: string }) {
  return (
    <svg className={`scene${className ? ` ${className}` : ""}`} width={width} height={(width * 80) / 120} viewBox="0 0 120 80" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {BODY[name]}
    </svg>
  );
}
