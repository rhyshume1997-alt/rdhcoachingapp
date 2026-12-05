/* Purposeful line icons, 1.75 stroke, square caps to match the brand's hard edges. */
const S = { fill: "none", stroke: "currentColor", strokeWidth: 1.75, strokeLinecap: "square" as const, strokeLinejoin: "miter" as const };
export const I = {
  today: (p: { size?: number }) => (<svg width={p.size ?? 22} height={p.size ?? 22} viewBox="0 0 24 24" {...S}><rect x="3.5" y="5" width="17" height="15.5" /><path d="M3.5 9.5h17M8 3v4M16 3v4" /><path d="M8 14h3v3H8z" fill="currentColor" stroke="none" /></svg>),
  train: (p: { size?: number }) => (<svg width={p.size ?? 22} height={p.size ?? 22} viewBox="0 0 24 24" {...S}><path d="M2.5 12h19M6 7.5v9M18 7.5v9M3.5 9.5v5M20.5 9.5v5" /></svg>),
  food: (p: { size?: number }) => (<svg width={p.size ?? 22} height={p.size ?? 22} viewBox="0 0 24 24" {...S}><path d="M7 3v8M4.5 3v5a2.5 2.5 0 005 0V3M7 11v10M17 21V3c-2.2 1.2-3.5 4-3.5 7.5V13H17" /></svg>),
  progress: (p: { size?: number }) => (<svg width={p.size ?? 22} height={p.size ?? 22} viewBox="0 0 24 24" {...S}><path d="M3.5 20.5h17M5.5 16l4.5-5 3.5 3 5.5-7" /><path d="M15 7h4v4" /></svg>),
  chat: (p: { size?: number }) => (<svg width={p.size ?? 22} height={p.size ?? 22} viewBox="0 0 24 24" {...S}><path d="M4 4.5h16v12H10l-4.5 3.5v-3.5H4z" /></svg>),
  arrow: (p: { size?: number }) => (<svg width={p.size ?? 18} height={p.size ?? 18} viewBox="0 0 24 24" {...S} strokeWidth={2}><path d="M4 12h15M13 6l6 6-6 6" /></svg>),
  chevron: (p: { size?: number }) => (<svg width={p.size ?? 16} height={p.size ?? 16} viewBox="0 0 24 24" {...S} strokeWidth={2}><path d="M9 5l7 7-7 7" /></svg>),
  close: (p: { size?: number }) => (<svg width={p.size ?? 20} height={p.size ?? 20} viewBox="0 0 24 24" {...S} strokeWidth={2}><path d="M5 5l14 14M19 5L5 19" /></svg>),
  undo: (p: { size?: number }) => (<svg width={p.size ?? 16} height={p.size ?? 16} viewBox="0 0 24 24" {...S} strokeWidth={2}><path d="M4 9h11a5 5 0 010 10H9" /><path d="M8 5L4 9l4 4" /></svg>),
  timer: (p: { size?: number }) => (<svg width={p.size ?? 18} height={p.size ?? 18} viewBox="0 0 24 24" {...S}><circle cx="12" cy="13.5" r="7.5" /><path d="M12 9.5v4.5l2.5 2M9.5 2.5h5" /></svg>),
  info: (p: { size?: number }) => (<svg width={p.size ?? 18} height={p.size ?? 18} viewBox="0 0 24 24" {...S}><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7.5v.5" /></svg>),
  swap: (p: { size?: number }) => (<svg width={p.size ?? 18} height={p.size ?? 18} viewBox="0 0 24 24" {...S}><path d="M4 8h14l-3.5-3.5M20 16H6l3.5 3.5" /></svg>),
  device: (p: { size?: number }) => (<svg width={p.size ?? 14} height={p.size ?? 14} viewBox="0 0 24 24" {...S}><rect x="6.5" y="2.5" width="11" height="19" /><path d="M11 18.5h2" /></svg>),
  share: (p: { size?: number }) => (<svg width={p.size ?? 18} height={p.size ?? 18} viewBox="0 0 24 24" {...S}><path d="M12 3v12M7 8l5-5 5 5M4.5 13v7.5h15V13" /></svg>),
};
