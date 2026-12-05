import type { Metadata, Viewport } from "next";
import "./globals.css";
import { FeedbackProvider } from "@/components/feedback/FeedbackProvider";

export const metadata: Metadata = {
  title: { default: "RDH Coaching", template: "%s · RDH Coaching" },
  description: "RDH Coaching client and coach app (Phase 0 prototype, synthetic data).",
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: "RDH", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
  themeColor: "#0A0A0A",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-GB">
      <body>
        <FeedbackProvider>{children}</FeedbackProvider>
      </body>
    </html>
  );
}
