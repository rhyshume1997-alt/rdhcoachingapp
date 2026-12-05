/* Comparison illustrations: single weight accent line drawings, square caps, built on a 160x90 grid
   so every object sits on the same ground line. Deliberately plain: a sketch, not clip art. */
const S = { fill: "none", stroke: "var(--accent-ink)", strokeWidth: 2, strokeLinecap: "square" as const, strokeLinejoin: "miter" as const };

export function ObjectIllustration({ id, width = 200 }: { id: string; width?: number }) {
  const kind = /bus/.test(id) ? "bus" : /elephant/.test(id) ? "elephant" : /737|a320|747|spitfire|shuttle|airbus|boeing/.test(id) ? "plane" : /cab|golf|fiesta|mini|defender|car/.test(id) ? "car" : /piano/.test(id) ? "piano" : "block";
  return (
    <svg width={width} height={(width * 90) / 160} viewBox="0 0 160 90" aria-hidden>
      <path d="M4 84h152" {...S} stroke="var(--line-3)" />
      {kind === "bus" && (
        <g {...S}>
          <path d="M22 80V24c0-6 4-10 10-10h88c8 0 14 6 16 14l4 20v32" />
          <path d="M22 50h118M22 80h118" />
          <path d="M32 22h16v20H32zM54 22h16v20H54zM76 22h16v20H76zM98 22h16v20H98zM32 56h16v16H32zM54 56h16v16H54zM76 56h16v16H76zM120 22h12l4 20h-16z" />
          <circle cx="46" cy="82" r="6" /><circle cx="118" cy="82" r="6" />
        </g>
      )}
      {kind === "elephant" && (
        <g {...S}>
          <path d="M30 80V54c0-18 14-30 36-30h28c18 0 30 12 30 28v28" />
          <path d="M48 80V62M106 80V62M124 52c8 0 12 6 12 14v10c0 4 4 6 8 4" />
          <path d="M100 32c-6 2-10 10-8 18 4 10 16 10 20 2" />
          <circle cx="116" cy="40" r="1.5" fill="var(--accent-ink)" />
          <path d="M30 56c-6 2-8 8-6 14" />
        </g>
      )}
      {kind === "car" && (
        <g {...S}>
          <path d="M14 74V58l10-4 14-18h58l20 18h22c6 0 10 4 10 10v10z" />
          <path d="M44 38l-10 16h30V38zM70 38v16h34L90 38z" />
          <circle cx="44" cy="76" r="8" /><circle cx="122" cy="76" r="8" />
        </g>
      )}
      {kind === "plane" && (
        <g {...S}>
          <path d="M8 58h118c12 0 20-4 26-10-4-4-10-6-18-6H38L22 26H12l8 32" />
          <path d="M70 58l-14 22h12l26-22M76 42L62 24h10l22 18" />
          <path d="M126 46h4M116 46h4M106 46h4M96 46h4M86 46h4" />
        </g>
      )}
      {kind === "piano" && (
        <g {...S}>
          <path d="M20 52h90c0-20 14-30 30-30v30H20z" />
          <path d="M20 52v6h120v-6M30 58v22M128 58v22M60 58v18" />
          <path d="M28 52V40l50-12" />
        </g>
      )}
      {kind === "block" && (
        <g {...S}>
          <path d="M52 80l8-44h40l8 44zM66 36c0-10 28-10 28 0" />
          <path d="M70 62h20" />
        </g>
      )}
    </svg>
  );
}
