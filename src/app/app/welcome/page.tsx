import Link from "next/link";
import { ClientShell } from "@/components/client/ClientShell";
import { DeviceCode } from "@/components/live/LiveAccount";
import "@/components/client/onboarding.css";
import { requireClient } from "@/server/auth";

export const metadata = { title: "Welcome" };

export default async function Page() {
  const s = await requireClient();
  return (
    <ClientShell active="today" hideTabs live>
      <main className="auth">
        <div><div className="label accent">You&apos;re in</div><h1 className="d-xl">Welcome, {s.name}.</h1></div>
        <p>One thing first: put the app on your home screen so it&apos;s one tap away. On iPhone, tap Share, then Add to Home Screen. On Android, use the menu and Install app.</p>
        <p>The home-screen app needs signing in once. Get a code below, open the app from your home screen, tap &ldquo;Got a code?&rdquo; and type it in.</p>
        <DeviceCode />
        <Link href="/app" className="btn btn-accent btn-lg btn-block" style={{ textDecoration: "none" }}>Skip for now</Link>
      </main>
    </ClientShell>
  );
}
