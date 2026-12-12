import type { ReactNode } from "react";

/*
 * The app's icons: one family on a 24×24 grid, 2px strokes, round caps and joins, about 4px on the
 * outer corners, outline by default. Each is inline SVG in currentColor, so it takes the colour of
 * the word next to it.
 *
 * Shapes marked `ic-f` are the fill detail. They're clear until the icon is the current place (a
 * lit tab, the rail's current page), when globals.css gives them a light wash of the same colour.
 * Nothing here moves; the press-in on nav and tiles is CSS, from the motion tokens.
 */
type P = { size?: number };
const S = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
const F = "ic-f";
const icon = (def: number, body: ReactNode) => {
  const C = (p: P) => (
    <svg className="ic" width={p.size ?? def} height={p.size ?? def} viewBox="0 0 24 24" {...S} aria-hidden="true" focusable="false">{body}</svg>
  );
  return C;
};

export const I = {
  // ---------- the five tabs ----------
  /** Today: a calendar page with a tick */
  today: icon(22, <>
    <path className={F} stroke="none" d="M6.5 5h11a3 3 0 0 1 3 3v2h-17V8a3 3 0 0 1 3-3z" />
    <rect x="3.5" y="5" width="17" height="15.5" rx="3" /><path d="M3.5 10h17M8 3v4M16 3v4M9 15.25l2 2 4-4" />
  </>),
  /** Train: a loaded bar */
  train: icon(22, <>
    <rect className={F} x="5.5" y="6" width="3" height="12" rx="1.25" /><rect className={F} x="15.5" y="6" width="3" height="12" rx="1.25" />
    <rect x="2.5" y="8.5" width="2" height="7" rx="1" /><rect x="19.5" y="8.5" width="2" height="7" rx="1" />
    <path d="M1.25 12h1.25M4.5 12h1M8.5 12h7M18.5 12h1M21.5 12h1.25" />
  </>),
  /** Food: a plate with a fork and knife */
  food: icon(22, <>
    <circle className={F} cx="12" cy="12" r="3" stroke="none" />
    <circle cx="12" cy="12" r="5.5" /><circle cx="12" cy="12" r="3" />
    <path d="M2.25 3.5v4a1.5 1.5 0 0 0 3 0v-4M3.75 3.5v17M21.5 20.5v-17c-1.6.9-2.75 3-2.75 6V13h2.75" />
  </>),
  /** Progress: a line going up, with the latest point */
  progress: icon(22, <>
    <path className={F} stroke="none" d="M7 15l4-4 3 3 5-5.5v12H7z" />
    <path d="M3.5 3.5v14a3 3 0 0 0 3 3h14M7 15l4-4 3 3 5-5.5" /><circle cx="19" cy="8.5" r="1.25" fill="currentColor" stroke="none" />
  </>),
  /** More: everything else, as a grid */
  more: icon(22, <>
    <rect x="3.5" y="3.5" width="4" height="4" rx="1" /><rect x="10" y="3.5" width="4" height="4" rx="1" /><rect x="16.5" y="3.5" width="4" height="4" rx="1" />
    <rect x="3.5" y="10" width="4" height="4" rx="1" /><rect className={F} x="10" y="10" width="4" height="4" rx="1" /><rect x="16.5" y="10" width="4" height="4" rx="1" />
    <rect x="3.5" y="16.5" width="4" height="4" rx="1" /><rect x="10" y="16.5" width="4" height="4" rx="1" /><rect x="16.5" y="16.5" width="4" height="4" rx="1" />
  </>),
  menu: icon(22, <path d="M4 6.5h16M4 12h16M4 17.5h16" />),

  // ---------- places under More, Rhys's rail and Set up ----------
  /** the weekly check-in: a clipboard with a tick */
  clipboard: icon(22, <>
    <path className={F} stroke="none" d="M6.5 5H17.5A2.5 2.5 0 0 1 20 7.5v11a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 18.5v-11A2.5 2.5 0 0 1 6.5 5z" />
    <path d="M8 5H6.5A2.5 2.5 0 0 0 4 7.5v11A2.5 2.5 0 0 0 6.5 21h11a2.5 2.5 0 0 0 2.5-2.5v-11A2.5 2.5 0 0 0 17.5 5H16" />
    <rect x="8" y="3" width="8" height="4" rx="1.5" /><path d="M9 14l2 2 4-4" />
  </>),
  /** booking: a calendar page with a clock */
  calClock: icon(22, <>
    <path className={F} stroke="none" d="M6.5 5h11a3 3 0 0 1 3 3v2h-17V8a3 3 0 0 1 3-3z" />
    <rect x="3.5" y="5" width="17" height="15.5" rx="3" /><path d="M3.5 10h17M8 3v4M16 3v4" />
    <circle cx="12" cy="15.25" r="3" /><path d="M12 14v1.25l.9.6" />
  </>),
  /** From Rhys: an envelope */
  mail: icon(22, <>
    <rect className={F} x="3" y="5" width="18" height="14" rx="3" />
    <rect x="3" y="5" width="18" height="14" rx="3" /><path d="M3.75 7.5l8.25 5.75 8.25-5.75" />
  </>),
  /** goals: a flag */
  flag: icon(22, <>
    <path className={F} stroke="none" d="M5.5 4h11.25l-2.25 4 2.25 4H5.5z" />
    <path d="M5.5 21V4h11.25l-2.25 4 2.25 4H5.5M3 21h5" />
  </>),
  /** team wins: a cup */
  trophy: icon(22, <>
    <path className={F} stroke="none" d="M7.5 4h9v5a4.5 4.5 0 0 1-9 0z" />
    <path d="M7.5 4h9v5a4.5 4.5 0 0 1-9 0zM7.5 6.5H5.5A1.5 1.5 0 0 0 4 8a3.5 3.5 0 0 0 3.9 3.5M16.5 6.5h2A1.5 1.5 0 0 1 20 8a3.5 3.5 0 0 1-3.9 3.5M12 13.5v4M9.5 17.5h5v3h-5zM8 20.5h8" />
  </>),
  /** the library: books on a shelf, one leaning */
  book: icon(22, <>
    <rect className={F} x="8" y="7" width="4.5" height="13.5" rx="1.25" stroke="none" />
    <rect x="3.5" y="4.5" width="4.5" height="16" rx="1.25" /><rect x="8" y="7" width="4.5" height="13.5" rx="1.25" />
    <path d="M13.25 7.6l4.1-1.1 3.4 12.8-4.1 1.1zM3.5 8.5H8M8 10.5h4.5" />
  </>),
  /** reminders: a bell */
  bell: icon(22, <>
    <path className={F} stroke="none" d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z" />
    <path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15zM10 21.25h4" />
  </>),
  /** your account: a person in a circle */
  user: icon(22, <>
    <circle className={F} cx="12" cy="10" r="3" stroke="none" />
    <circle cx="12" cy="12" r="9" /><circle cx="12" cy="10" r="3" /><path d="M6.6 18.6a6.5 6.5 0 0 1 10.8 0" />
  </>),
  /** clients: three people */
  people: icon(22, <>
    <circle className={F} cx="12" cy="8" r="3" stroke="none" />
    <circle cx="12" cy="8" r="3" /><path d="M6.75 20v-.75a5.25 5.25 0 0 1 10.5 0V20" />
    <circle cx="5.25" cy="10" r="2.25" /><path d="M1.75 19v-.25a3.5 3.5 0 0 1 3.5-3.5" />
    <circle cx="18.75" cy="10" r="2.25" /><path d="M22.25 19v-.25a3.5 3.5 0 0 0-3.5-3.5" />
  </>),
  /** Rhys's check-ins: a tray with one in it */
  inbox: icon(22, <>
    <path className={F} stroke="none" d="M3 13h5l1.5 2.5h5L16 13h5v5a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 18z" />
    <path d="M3 13v5a2.5 2.5 0 0 0 2.5 2.5h13A2.5 2.5 0 0 0 21 18v-5M3 13h5l1.5 2.5h5L16 13h5" />
    <path d="M6.5 10V5A1.5 1.5 0 0 1 8 3.5h8A1.5 1.5 0 0 1 17.5 5v5M10 7h4M10 10h4" />
  </>),
  /** Numbers: bars on a baseline */
  bars: icon(22, <>
    <rect className={F} x="5" y="12.5" width="3.5" height="8" rx="1" /><rect className={F} x="10.25" y="8.5" width="3.5" height="12" rx="1" /><rect className={F} x="15.5" y="4" width="3.5" height="16.5" rx="1" />
    <path d="M3 20.5h18" />
  </>),
  /** Set up: a spanner */
  wrench: icon(22, <path className={F} d="M16.88 3.83A5.5 5.5 0 0 0 10.1 11.5L4 17.6a1.7 1.7 0 0 0 2.4 2.4l6.1-6.1a5.5 5.5 0 0 0 7.67-6.78L17.07 8.25 15.75 6.93z" />),
  /** Settings: three sliders */
  sliders: icon(22, <>
    <circle className={F} cx="9" cy="6" r="2" /><circle className={F} cx="15" cy="12" r="2" /><circle className={F} cx="8" cy="18" r="2" />
    <path d="M4 6h3M11 6h9M4 12h9M17 12h3M4 18h2M10 18h10" />
  </>),
  /** sign out: a door, and out */
  exit: icon(22, <>
    <path className={F} stroke="none" d="M5.5 4h7A1.5 1.5 0 0 1 14 5.5v13a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 4 18.5v-13A1.5 1.5 0 0 1 5.5 4z" />
    <path d="M14 8.5v-3A1.5 1.5 0 0 0 12.5 4h-7A1.5 1.5 0 0 0 4 5.5v13A1.5 1.5 0 0 0 5.5 20h7a1.5 1.5 0 0 0 1.5-1.5v-3M10 12h11M17.5 8.5L21 12l-3.5 3.5" />
  </>),
  target: icon(22, <>
    <circle className={F} cx="12" cy="12" r="4.5" stroke="none" />
    <circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="4.5" /><circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none" />
  </>),
  megaphone: icon(22, <>
    <path className={F} stroke="none" d="M4 10v4a1.5 1.5 0 0 0 1.5 1.5H8l8 4.5V4L8 8.5H5.5A1.5 1.5 0 0 0 4 10z" />
    <path d="M4 10v4a1.5 1.5 0 0 0 1.5 1.5H8l8 4.5V4L8 8.5H5.5A1.5 1.5 0 0 0 4 10zM8 8.5v7M19.5 9.5a3.5 3.5 0 0 1 0 5" />
  </>),
  star: icon(22, <path className={F} d="M12 3.5l2.6 5.3 5.9.9-4.25 4.1 1 5.8L12 16.85 6.75 19.6l1-5.8L3.5 9.7l5.9-.9z" />),
  stack: icon(22, <>
    <rect className={F} x="8.5" y="3.5" width="12" height="13" rx="2.5" />
    <path d="M15.5 20.5H6A2.5 2.5 0 0 1 3.5 18V8.5" />
  </>),
  checklist: icon(22, <path d="M3.5 6.5l1.75 1.75L8.5 5M3.5 12.5l1.75 1.75L8.5 11M3.5 18.5l1.75 1.75L8.5 17M11.5 7h9M11.5 13h9M11.5 19h9" />),
  layers: icon(22, <>
    <path className={F} d="M12 3.5l8.5 4.5-8.5 4.5L3.5 8z" /><path d="M3.5 12l8.5 4.5 8.5-4.5M3.5 16l8.5 4.5 8.5-4.5" />
  </>),
  chat: icon(22, <>
    <path className={F} d="M7 4h10a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3h-6l-4 3.5V17a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3z" />
    <path d="M8.5 9h7M8.5 12.5h4.5" />
  </>),
  /** a note or document */
  note: icon(18, <>
    <path className={F} d="M14 3.5H7A2.5 2.5 0 0 0 4.5 6v12A2.5 2.5 0 0 0 7 20.5h10a2.5 2.5 0 0 0 2.5-2.5V9z" />
    <path d="M14 3.5V9h5.5M8.5 13h7M8.5 16.5h4" />
  </>),
  calc: icon(18, <>
    <rect className={F} x="5" y="3" width="14" height="18" rx="2.5" /><path d="M8.5 7h7M8.5 11.5h.01M12 11.5h.01M15.5 11.5h.01M8.5 15h.01M12 15h.01M15.5 15h.01M8.5 18h.01M12 18h.01M15.5 18h.01" />
  </>),

  // ---------- small controls ----------
  arrow: icon(18, <path d="M4 12h15M13 6l6 6-6 6" />),
  chevron: icon(16, <path d="M9 5l7 7-7 7" />),
  close: icon(20, <path d="M5.5 5.5l13 13M18.5 5.5l-13 13" />),
  plus: icon(18, <path d="M12 5v14M5 12h14" />),
  undo: icon(16, <path d="M4 9h11a5 5 0 0 1 0 10H9M8 5L4 9l4 4" />),
  swap: icon(18, <path d="M4 8h15l-3.5-3.5M20 16H5l3.5 3.5" />),
  share: icon(18, <path d="M12 3.5v11M7.5 8L12 3.5 16.5 8M4.5 13v5A2.5 2.5 0 0 0 7 20.5h10a2.5 2.5 0 0 0 2.5-2.5v-5" />),
  link: icon(18, <path d="M10 14l4-4M8.5 11.5L6 14a3.5 3.5 0 0 0 5 5l2.5-2.5M15.5 12.5L18 10a3.5 3.5 0 0 0-5-5l-2.5 2.5" />),
  info: icon(18, <><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7.5h.01" /></>),
  clock: icon(16, <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>),
  timer: icon(18, <><circle cx="12" cy="13.5" r="7.5" /><path d="M12 10v3.5l2 1.5M9.5 2.5h5" /></>),
  device: icon(14, <><rect x="6.5" y="2.5" width="11" height="19" rx="2.5" /><path d="M11 18.5h2" /></>),
  camera: icon(22, <><path d="M4 8.5A1.5 1.5 0 0 1 5.5 7H8l1.5-2.5h5L16 7h2.5A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z" /><circle cx="12" cy="13" r="3.5" /></>),
  play: icon(18, <path d="M8 5.6v12.8a1 1 0 0 0 1.5.86l10.9-6.4a1 1 0 0 0 0-1.72L9.5 4.74A1 1 0 0 0 8 5.6z" fill="currentColor" stroke="none" />),
};
