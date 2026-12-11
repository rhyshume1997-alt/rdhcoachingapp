import { LiveSync } from "@/components/live/LiveSync";
import { requireClient } from "@/server/auth";
import { ownerKeyFor } from "@/server/live/owner";
import { PrefSaverProvider } from "@/components/theme/PrefSaver";
import { savePrefAction } from "@/server/actions/prefs";
import "@/components/live/live.css";

export const dynamic = "force-dynamic";

export default async function Layout({ children }: { children: React.ReactNode }) {
  const s = await requireClient();
  return (
    // colour and light/dark changes are saved to the person's account (user_pref)
    <PrefSaverProvider save={savePrefAction}>
      {children}
      <LiveSync ownerKey={ownerKeyFor(s.userId)} />
    </PrefSaverProvider>
  );
}
