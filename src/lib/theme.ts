import { ACCENT_KEY, ACCENTS, DEFAULT_ACCENT, type Accent } from "./accents";

/**
 * Theme: "light" | "dark" | "system" (default). The resolved theme is written to
 * <html data-theme> by an inline script before first paint, so there is no flash.
 *
 * Live mode: the server puts the person's stored choice on <html> (data-accent and
 * data-theme-pref, from user_pref) so it follows them across devices; the script copies it to
 * this phone's storage. Demo mode: storage only.
 */
export type ThemePref = "light" | "dark" | "system";
export const THEME_KEY = "rdh:theme:v1";
export const THEME_COLORS = { light: "#F6F1E9", dark: "#1A1816" } as const;

const ACCENT_RE = `^(${ACCENTS.join("|")})$`;

/** Runs inline in <head>. Keep it tiny and dependency free. */
export const themeBootScript = `(function(){try{var h=document.documentElement,s=h.getAttribute("data-theme-pref"),p;if(s){p=s;localStorage.setItem("${THEME_KEY}",s)}else p=localStorage.getItem("${THEME_KEY}")||"system";var d=p==="dark"||(p==="system"&&matchMedia("(prefers-color-scheme: dark)").matches);h.dataset.theme=d?"dark":"light";var a=h.getAttribute("data-accent");if(a){localStorage.setItem("${ACCENT_KEY}",a)}else{a=localStorage.getItem("${ACCENT_KEY}");if(a&&new RegExp(${JSON.stringify(ACCENT_RE)}).test(a))h.dataset.accent=a}}catch(e){}})();`;

export function resolveTheme(pref: ThemePref, systemDark: boolean): "light" | "dark" {
  return pref === "system" ? (systemDark ? "dark" : "light") : pref;
}

export function applyTheme(pref: ThemePref) {
  const dark = typeof matchMedia !== "undefined" && matchMedia("(prefers-color-scheme: dark)").matches;
  const t = resolveTheme(pref, dark);
  document.documentElement.dataset.theme = t;
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", THEME_COLORS[t]));
  return t;
}

/** The accent on this page right now (from <html>, which the server or the boot script set). */
export function currentAccent(): Accent {
  if (typeof document === "undefined") return DEFAULT_ACCENT;
  const a = document.documentElement.dataset.accent;
  return (ACCENTS as readonly string[]).includes(a ?? "") ? (a as Accent) : DEFAULT_ACCENT;
}

/** Switch the page's accent at once (no reload). */
export function applyAccent(a: Accent) {
  document.documentElement.dataset.accent = a;
}
/** Remember it on this phone, for the next first paint. */
export function storeAccent(a: Accent) {
  try { localStorage.setItem(ACCENT_KEY, a); } catch { /* private mode */ }
}
