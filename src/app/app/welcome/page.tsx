import Link from "next/link";
import { ClientShell } from "@/components/client/ClientShell";
import { DeviceCode } from "@/components/live/LiveAccount";
import { FirstColour } from "@/components/live/FirstColour";
import "@/components/client/onboarding.css";
import { Drawing } from "@/components/brand/Drawing";
import { requireClient } from "@/server/auth";
import { together } from "@/server/db";
import { intakePending } from "@/server/live/questions";
import { myPref } from "@/server/live/prefs";

export const metadata = { title: "Welcome" };

export default async function Page() {
  const s = await requireClient();
  const who = { userId: s.userId, role: "client" as const, clientId: s.clientId };
  // Rhys's Initial Q&A, when it's one of the steps for new clients; and whether they've picked a colour
  const [intake, pref] = await together(who, () => Promise.all([intakePending(who), myPref(who)]));
  return (
    <ClientShell active="today" hideTabs live>
      <main className="auth">
        {/* a small built-in step before anything of Rhys's: shown once, and skippable */}
        {!pref ? <FirstColour then="refresh" where="Account" /> : (
          <>
            <Drawing name="trainers" size={96} />
            <div><div className="label accent">You&apos;re in</div><h1 className="d-xl">Welcome, {s.name}.</h1></div>
            <p>One thing first: put the app on your home screen so it&apos;s one tap away. On iPhone, tap Share, then Add to Home Screen. On Android, use the menu and Install app.</p>
            <p>The home-screen app needs signing in once. Get a code below, open the app from your home screen and type it on the sign-in page.</p>
            <DeviceCode />
            {intake && <Link href="/app/questions" className="btn btn-line btn-lg btn-block" style={{ textDecoration: "none" }}>Answer Rhys&apos;s questions</Link>}
            <Link href="/app" className="btn btn-accent btn-lg btn-block" data-back="" style={{ textDecoration: "none" }}>Skip for now</Link>
          </>
        )}
      </main>
    </ClientShell>
  );
}
