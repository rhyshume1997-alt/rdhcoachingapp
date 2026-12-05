/**
 * Theme: "light" | "dark" | "system" (default). The resolved theme is written to
 * <html data-theme> by an inline script before first paint, so there is no flash.
 */
export type ThemePref = "light" | "dark" | "system";
export const THEME_KEY = "rdh:theme:v1";
export const THEME_COLORS = { light: "#F6F1E9", dark: "#1A1816" } as const;

/** Runs inline in <head>. Keep it tiny and dependency free. */
export const themeBootScript = `(function(){try{var p=localStorage.getItem("${THEME_KEY}")||"system";var d=p==="dark"||(p==="system"&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.dataset.theme=d?"dark":"light";}catch(e){}})();`;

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
