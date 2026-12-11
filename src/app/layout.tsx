import type { Metadata, Viewport } from "next";
import "./globals.css";
import { FeedbackProvider } from "@/components/feedback/FeedbackProvider";
import { ToastProvider } from "@/components/feedback/Toast";
import { THEME_COLORS, themeBootScript } from "@/lib/theme";
import { motionCssVars, uiCssVars } from "@/lib/motion/tokens";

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

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-GB" suppressHydrationWarning>
      <head>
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
