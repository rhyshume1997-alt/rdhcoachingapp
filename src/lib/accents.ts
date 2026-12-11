/**
 * The accent colours a person can pick, and nothing else. Only the accent tokens change
 * (--accent, -hi, -edge, -ink, -wash, -wash-2, --on-accent and --paper-accent); ink, paper, warm,
 * success green and the RAG colours stay fixed whatever someone picks. Share cards, story PNGs,
 * Lifting Lab images and the logo draw with their own fixed RDH blue (share-card.ts, proof-story.ts).
 *
 * Left out on purpose: purple, gold on charcoal, anything near the success green (--ok, so a
 * "Saved" button still reads as changed) and anything near the RAG red or amber or the clay
 * --attention colour (so coral-orange, forest and ochre aren't here; Rose is the warm one).
 *
 * Every pairing is checked for WCAG AA in src/lib/__tests__/accents.test.ts. The values for "blue"
 * are the defaults in globals.css; the test checks the two stay the same.
 */

export const ACCENTS = ["blue", "teal", "sea", "slate", "rose"] as const;
export type Accent = (typeof ACCENTS)[number];
export const DEFAULT_ACCENT: Accent = "blue";
export const ACCENT_KEY = "rdh:accent:v1";

export const THEME_PREFS = ["light", "dark", "system"] as const;
export type ThemeChoice = (typeof THEME_PREFS)[number];

export interface AccentTokens {
  accent: string;     // fills (buttons, the done day, bars)
  hi: string;         // a filled button on hover
  edge: string;       // the pressable bottom edge of a filled button
  ink: string;        // text, icons and rules on the page
  onAccent: string;   // text on a fill
}
export interface AccentDef { label: string; light: AccentTokens; dark: AccentTokens; paper: string }

export const ACCENT_DEFS: Record<Accent, AccentDef> = {
  blue: {
    label: "Soft blue",
    light: { accent: "#6A93D5", hi: "#7DA2DC", edge: "#4E77BA", ink: "#3A62A6", onAccent: "#0E1B30" },
    dark: { accent: "#8FB1E6", hi: "#A3C0EC", edge: "#5F86C4", ink: "#A6C3EF", onAccent: "#0E1B30" },
    paper: "#365C9E",
  },
  teal: {
    label: "Teal",
    light: { accent: "#4FA39C", hi: "#62AFA8", edge: "#3A847E", ink: "#2A6A64", onAccent: "#0A2321" },
    dark: { accent: "#78C4BC", hi: "#8ED0C9", edge: "#4F9F97", ink: "#8DD2CA", onAccent: "#0A2321" },
    paper: "#24625D",
  },
  sea: {
    label: "Sea",
    light: { accent: "#4B93BA", hi: "#5FA2C6", edge: "#36789C", ink: "#2A6588", onAccent: "#08202D" },
    dark: { accent: "#7DB9D9", hi: "#93C6E1", edge: "#5397BC", ink: "#92C8E3", onAccent: "#08202D" },
    paper: "#245F80",
  },
  slate: {
    label: "Slate",
    light: { accent: "#8A98AE", hi: "#9AA7BA", edge: "#6D7C93", ink: "#4C5B72", onAccent: "#121924" },
    dark: { accent: "#A8B5C8", hi: "#B9C4D4", edge: "#8291A7", ink: "#B8C4D5", onAccent: "#121924" },
    paper: "#46546A",
  },
  rose: {
    label: "Rose",
    light: { accent: "#D68AA4", hi: "#DE9BB2", edge: "#BA6C88", ink: "#9E4363", onAccent: "#2C0F1A" },
    dark: { accent: "#E6A6BD", hi: "#ECB8CA", edge: "#C77F98", ink: "#EDB4C8", onAccent: "#2C0F1A" },
    paper: "#953F5F",
  },
};

/** The fixed surfaces the accents sit on (they match globals.css; the test checks). */
export const SURFACES = {
  light: { bg: "#F6F1E9", bg2: "#EFE8DD", raise: "#FFFCF7", raise2: "#F1EADF", paper: "#FFFDF9", ink: "#25221E" },
  dark: { bg: "#1A1816", bg2: "#201D1A", raise: "#252220", raise2: "#2E2A27", paper: "#F3EDE3", ink: "#F2ECE3" },
} as const;
/** how strong the accent washes are (selected rows, chips) */
export const WASH = { light: [0.14, 0.24], dark: [0.13, 0.22] } as const;

export const isAccent = (v: unknown): v is Accent => typeof v === "string" && (ACCENTS as readonly string[]).includes(v);
export const isThemeChoice = (v: unknown): v is ThemeChoice => typeof v === "string" && (THEME_PREFS as readonly string[]).includes(v);

export interface Pref { accent: Accent; theme: ThemeChoice }
export const DEFAULT_PREF: Pref = { accent: DEFAULT_ACCENT, theme: "system" };

/** What a save may carry: either part, or both. Anything else is turned away. */
export function prefProblem(input: unknown): string | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return "Pick a colour or a theme.";
  const o = input as Record<string, unknown>;
  const keys = Object.keys(o);
  if (keys.length === 0 || keys.some((k) => k !== "accent" && k !== "theme")) return "Pick a colour or a theme.";
  if ("accent" in o && !isAccent(o.accent)) return "That colour isn't one of the choices.";
  if ("theme" in o && !isThemeChoice(o.theme)) return "Pick light, dark or match my phone.";
  return null;
}

/* ------------------------------ colour maths (WCAG 2.x) ------------------------------ */

const rgb = (hex: string): [number, number, number] => {
  const h = hex.replace("#", "");
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number];
};
const toHex = (c: number[]) => "#" + c.map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join("").toUpperCase();
const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export const luminance = (hex: string) => { const [r, g, b] = rgb(hex).map(lin) as [number, number, number]; return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a: string, b: string) => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
/** a colour at some opacity laid over a solid one */
export const over = (fg: string, alpha: number, bg: string) => { const f = rgb(fg), b = rgb(bg); return toHex(f.map((v, i) => v * alpha + b[i]! * (1 - alpha))); };
const rgba = (hex: string, a: number) => { const [r, g, b] = rgb(hex).map((v) => Math.round(v * 255)); return `rgba(${r},${g},${b},${a})`; };

/* ------------------------------ the CSS ------------------------------ */

const vars = (t: AccentTokens, paper: string, wash: readonly [number, number]) =>
  `--accent:${t.accent};--accent-hi:${t.hi};--accent-edge:${t.edge};--accent-ink:${t.ink};--on-accent:${t.onAccent};` +
  `--accent-wash:${rgba(t.accent, wash[0])};--accent-wash-2:${rgba(t.accent, wash[1])};--paper-accent:${paper}`;

/**
 * The rules for every accent but the default (that one is :root in globals.css). Keyed on
 * <html data-accent>, which the server sets from the stored choice (live) or the boot script sets
 * from this phone's storage (demo), so the right colour is there on the first paint.
 * `.accent-scope[data-accent]` lets the picker show a swatch's button in its own colour.
 */
export function accentCss(): string {
  return ACCENTS.filter((a) => a !== DEFAULT_ACCENT).map((a) => {
    const d = ACCENT_DEFS[a];
    return `:root[data-accent="${a}"],.accent-scope[data-accent="${a}"]{${vars(d.light, d.paper, WASH.light)}}` +
      `:root[data-accent="${a}"][data-theme="dark"],:root[data-theme="dark"] .accent-scope[data-accent="${a}"]{${vars(d.dark, d.paper, WASH.dark)}}`;
  }).join("\n") +
    // the default inside a scope, for the picker's own swatch while another colour is on
    `\n.accent-scope[data-accent="blue"]{${vars(ACCENT_DEFS.blue.light, ACCENT_DEFS.blue.paper, WASH.light)}}` +
    `:root[data-theme="dark"] .accent-scope[data-accent="blue"]{${vars(ACCENT_DEFS.blue.dark, ACCENT_DEFS.blue.paper, WASH.dark)}}`;
}
