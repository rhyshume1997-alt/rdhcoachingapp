import { requireCoach } from "@/server/auth";
import { motionCssVars } from "@/lib/motion/tokens";
import { PrefSaverProvider } from "@/components/theme/PrefSaver";
import { savePrefAction } from "@/server/actions/prefs";
import "@/components/coach/coach.css";
import "@/components/coach/setup.css";
import "@/components/live/live.css";
import "@/components/live/rhys.css";
import "@/components/live/coach-workspace.css";

export const dynamic = "force-dynamic";

export default async function Layout({ children }: { children: React.ReactNode }) {
  await requireCoach();
  // motion tokens as CSS variables for Rhys's stylesheets (display: contents, so no box of its own);
  // colour and light/dark changes are saved to Rhys's account (user_pref)
  return <div style={{ ...motionCssVars, display: "contents" }}><PrefSaverProvider save={savePrefAction}>{children}</PrefSaverProvider></div>;
}
