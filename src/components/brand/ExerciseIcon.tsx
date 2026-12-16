/*
 * One small icon per movement (24×24, currentColor, 1.5 stroke). `pattern` is the library's own field
 * (push, pull, legs, hinge, delts, arms, core); `carry` has no pattern yet, so it's only used by name.
 */
export type Movement = "squat" | "hinge" | "push" | "pull" | "carry" | "core";

const BODY: Record<Movement, React.ReactNode> = {
  squat: <>
    <path d="M6.5 4v16M17.5 4v16" /><path d="M4.5 20h4M15.5 20h4" /><path d="M6.5 10.25h1.75M17.5 10.25h-1.75" /><path d="M3 8.5h18" /><path d="M5 7.25v2.5M19 7.25v2.5" />
  </>,
  hinge: <>
    <rect x="4.5" y="10.5" width="3" height="9" rx="1.25" /><rect x="16.5" y="10.5" width="3" height="9" rx="1.25" /><path d="M3 15h1.5M7.5 15h9M19.5 15h1.5" /><path d="M3 19.5h18" />
  </>,
  push: <>
    <rect x="4.5" y="4.25" width="2.25" height="4.5" rx="0.75" /><rect x="17.25" y="4.25" width="2.25" height="4.5" rx="0.75" /><path d="M3 6.5h1.5M6.75 6.5h10.5M19.5 6.5h1.5" />
    <rect x="4" y="13.5" width="16" height="2.75" rx="1" /><path d="M6.5 16.25L5.5 20M17.5 16.25l1 3.75" /><path d="M4 20h3.5M16.5 20h3.5" />
  </>,
  pull: <>
    <path d="M3.5 5.75h17" /><path d="M5.5 3.75v2M18.5 3.75v2" /><path d="M12 9.5v10.5" /><path d="M8.5 16.5L12 20l3.5-3.5" />
  </>,
  carry: <>
    <path d="M5.25 11.25V9a2 2 0 0 1 4 0v2.25" /><path d="M4.75 19.75h5a2.25 2.25 0 0 0 1.25-3.25l-.75-3.25a2 2 0 0 0-2-1.75h-2a2 2 0 0 0-2 1.75L3.5 16.5a2.25 2.25 0 0 0 1.25 3.25z" />
    <path d="M14.75 11.25V9a2 2 0 0 1 4 0v2.25" /><path d="M14.25 19.75h5a2.25 2.25 0 0 0 1.25-3.25l-.75-3.25a2 2 0 0 0-2-1.75h-2a2 2 0 0 0-2 1.75l-.75 3.25a2.25 2.25 0 0 0 1.25 3.25z" />
  </>,
  core: <>
    <path d="M7.5 4.5H5.75A1.25 1.25 0 0 0 4.5 5.75v12.5a1.25 1.25 0 0 0 1.25 1.25H7.5" /><path d="M16.5 4.5h1.75a1.25 1.25 0 0 1 1.25 1.25v12.5a1.25 1.25 0 0 1-1.25 1.25H16.5" />
    <path d="M10.5 4h3M12 4v10.5" /><path d="M12 14.5l2 2.5L12 20l-2-3z" />
  </>,
};

const OF_PATTERN: Record<string, Movement> = { legs: "squat", hinge: "hinge", push: "push", delts: "push", pull: "pull", arms: "pull", core: "core" };

export function movementOf(pattern: string): Movement | null {
  return OF_PATTERN[pattern] ?? null;
}

export function ExerciseIcon({ movement, size = 20 }: { movement: Movement; size?: number }) {
  return (
    <svg className="ex-ic" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {BODY[movement]}
    </svg>
  );
}
