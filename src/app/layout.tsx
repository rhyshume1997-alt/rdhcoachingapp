import { MIDNIGHT_CHERRY, paletteCss } from "@/lib/palettes";
import { PalettePreview } from "@/components/theme/PalettePreview";
import { LaunchMark } from "@/components/brand/LaunchMark";
import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./royal.css";
import { FeedbackProvider } from "@/components/feedback/FeedbackProvider";
import { ToastProvider } from "@/components/feedback/Toast";
import { THEME_COLORS, themeBootScript } from "@/lib/theme";
import { motionCssVars, uiCssVars } from "@/lib/motion/tokens";
import { accentCss, DEFAULT_ACCENT } from "@/lib/accents";
import { prefForPage } from "@/server/live/prefs";

export const metadata: Metadata = {
  title: { default: "RDH Coaching", template: "%s · RDH Coaching" },
  description: "Training, nutrition and progress with RDH Coaching.",
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: "RDH", statusBarStyle: "default" },
  icons: { icon: [{ url: "/icons/royal/icon-192.png?v=2", sizes: "192x192" }], apple: [{ url: "/icons/royal/apple-touch-icon.png?v=2", sizes: "180x180" }] },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: THEME_COLORS.light },
    { media: "(prefers-color-scheme: dark)", color: THEME_COLORS.dark },
  ],
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // live: the person's stored colour and light/dark go on <html> from the first byte (no flash).
  // Null in the demo and when nobody's signed in.
  const pref = await prefForPage();
  return (
    <html lang="en-GB" suppressHydrationWarning data-accent={pref?.accent ?? DEFAULT_ACCENT} data-theme-pref={pref?.theme}>
      <head>
        <link rel="preload" href="/fonts/manrope-latin.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        <link rel="preload" href="/fonts/anybody-latin.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        {/* the accent choices (src/lib/accents.ts): only the accent tokens change */}
        {/* The former default was never cached on devices that saved it. */}
        <style dangerouslySetInnerHTML={{ __html: accentCss() + (!pref ? paletteCss(MIDNIGHT_CHERRY) : "") }} />
        <style id="rdh-palette" dangerouslySetInnerHTML={{ __html: paletteCss(pref?.accent ?? DEFAULT_ACCENT) }} />
        {/* sets data-theme before first paint (no flash of the wrong theme) */}
        <script dangerouslySetInnerHTML={{ __html: themeBootScript }} />
      </head>
      {/* the motion tokens as CSS variables, so every stylesheet presses and fades alike */}
      <body style={{ ...uiCssVars, ...motionCssVars }}>
        <LaunchMark />
        <PalettePreview />
        <FeedbackProvider><ToastProvider>{children}</ToastProvider></FeedbackProvider>
      </body>
    </html>
  );
}
