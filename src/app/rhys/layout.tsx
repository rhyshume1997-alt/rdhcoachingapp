import { requireCoach } from "@/server/auth";
import { motionCssVars } from "@/lib/motion/tokens";
import "@/components/coach/coach.css";
import "@/components/coach/setup.css";
import "@/components/live/live.css";
import "@/components/live/rhys.css";

export const dynamic = "force-dynamic";

export default async function Layout({ children }: { children: React.ReactNode }) {
  await requireCoach();
  // motion tokens as CSS variables for Rhys's stylesheets (display: contents, so no box of its own)
  return <div style={{ ...motionCssVars, display: "contents" }}>{children}</div>;
}
