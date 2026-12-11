import type { Metadata, Viewport } from "next";
import "./globals.css";
import { FeedbackProvider } from "@/components/feedback/FeedbackProvider";
import { ToastProvider } from "@/components/feedback/Toast";
import { THEME_COLORS, themeBootScript } from "@/lib/theme";
import { motionCssVars, uiCssVars } from "@/lib/motion/tokens";
import { accentCss } from "@/lib/accents";
import { prefForPage } from "@/server/live/prefs";

export const metadata: Metadata = {
  title: { default: "RDH Coaching", template: "%s · RDH Coaching" },
  description: "RDH Coaching client and coach app (Phase 0 prototype, synthetic data).",
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: "RDH", statusBarStyle: "default" },
  icons: { icon: [{ url: "/icons/icon-192.png", sizes: "192x192" }], apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }] },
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
    <html lang="en-GB" suppressHydrationWarning data-accent={pref?.accent} data-theme-pref={pref?.theme}>
      <head>
        {/* the accent choices (src/lib/accents.ts): only the accent tokens change */}
        <style dangerouslySetInnerHTML={{ __html: accentCss() }} />
        {/* sets data-theme before first paint (no flash of the wrong theme) */}
        <script dangerouslySetInnerHTML={{ __html: themeBootScript }} />
      </head>
      {/* the motion tokens as CSS variables, so every stylesheet presses and fades alike */}
      <body style={{ ...uiCssVars, ...motionCssVars }}>
        <FeedbackProvider><ToastProvider>{children}</ToastProvider></FeedbackProvider>
      </body>
    </html>
  );
}
