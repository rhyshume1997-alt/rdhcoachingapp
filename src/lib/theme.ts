import { paletteCss, paletteTokens } from "./palettes";
import { ACCENT_KEY, ACCENTS, PALETTE_FORMAT, isAccent, isPalette, DEFAULT_ACCENT, type Accent } from "./accents";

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
export const THEME_COLORS = { light: paletteTokens(DEFAULT_ACCENT, false).bg, dark: paletteTokens(DEFAULT_ACCENT, true).bg } as const;

const ACCENT_RE = `^(${ACCENTS.join("|")}|${PALETTE_FORMAT})$`;

// Saved colours need to be available even when the app bundle is still loading.
// Cache only hex values. The page supplies every CSS property name and selector.
const PAINT_KEY = "rdh:palette-paint:v1";
const tokenNames = Object.keys(paletteTokens(DEFAULT_ACCENT, false));

export function cachePalette(a: Accent) {
  if (!isPalette(a) || a === DEFAULT_ACCENT) return;
  try {
    const cache = JSON.stringify({ accent: a, light: paletteTokens(a, false), dark: paletteTokens(a, true) });
    if (localStorage.getItem(PAINT_KEY) !== cache) localStorage.setItem(PAINT_KEY, cache);
  } catch { /* The normal hydrated palette still works without storage. */ }
}

/** Runs inline in <head>. Server preferences always win. */
export const themeBootScript = `(function(){
  var h=document.documentElement,s=h.getAttribute("data-theme-pref"),p=s||"system",a=h.dataset.accent;
  if(navigator.standalone===true||matchMedia("(display-mode: standalone)").matches)h.dataset.installed="true";
  try {
    if((JSON.parse(localStorage.getItem("rdh:feedback-settings:v1")||"null")||{}).reducedMotion)h.dataset.motion="less";
  } catch {}
  try {
    if(s){
      localStorage.setItem("${THEME_KEY}",s);
      if(a)localStorage.setItem("${ACCENT_KEY}",a);
    }else{
      p=localStorage.getItem("${THEME_KEY}")||p;
      a=localStorage.getItem("${ACCENT_KEY}");
    }
  }catch(e){}
  h.dataset.theme=p==="dark"||(p==="system"&&matchMedia("(prefers-color-scheme: dark)").matches)?"dark":"light";
  if(s||!a||a===h.dataset.accent||!new RegExp(${JSON.stringify(ACCENT_RE)}).test(a))return;
  h.dataset.accent=a;
  if(a.slice(0,2)!=="p-")return;
  try {
    var cache=JSON.parse(localStorage.getItem("${PAINT_KEY}"));
    if(!cache||cache.accent!==a)return;
    var values=cache[h.dataset.theme],names=${JSON.stringify(tokenNames)};
    if(!names.every(function(k){return typeof values[k]==="string"&&/^#[0-9A-F]{6}$/.test(values[k])}))return;
    var vars=names.map(function(k){return "--"+k+":"+values[k]}).join(";");
    document.getElementById("rdh-palette").sheet.insertRule(':root[data-accent="'+a+'"][data-theme="'+h.dataset.theme+'"]{'+vars+'}');
  }catch(e){}
})();`;

export function resolveTheme(pref: ThemePref, systemDark: boolean): "light" | "dark" {
  return pref === "system" ? (systemDark ? "dark" : "light") : pref;
}

export function applyTheme(pref: ThemePref) {
  const dark = typeof matchMedia !== "undefined" && matchMedia("(prefers-color-scheme: dark)").matches;
  const t = resolveTheme(pref, dark);
  document.documentElement.dataset.theme = t;
  syncBrowserColour();
  return t;
}

/** The accent on this page right now (from <html>, which the server or the boot script set). */
export function currentAccent(): Accent {
  if (typeof document === "undefined") return DEFAULT_ACCENT;
  const a = document.documentElement.dataset.accent;
  return isAccent(a) ? a : DEFAULT_ACCENT;
}

function syncBrowserColour() {
  const bg = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim();
  if (bg) document.querySelectorAll('meta[name="theme-color"]').forEach(m => m.setAttribute("content", bg));
}

/** Switch the page's accent at once (no reload). */
export function applyAccent(a: Accent) {
  const style = document.getElementById("rdh-palette");
  if (style) style.textContent = paletteCss(a);
  document.documentElement.dataset.accent = a;
  syncBrowserColour();
}
/** Remember it on this phone, for the next first paint. */
export function storeAccent(a: Accent) {
  cachePalette(a);
  try { localStorage.setItem(ACCENT_KEY, a); } catch { /* private mode */ }
}
