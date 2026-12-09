import Link from "next/link";
import { ClientShell } from "@/components/client/ClientShell";
import { DeviceCode, SignOutButton } from "@/components/live/LiveAccount";
import { PasskeyList } from "@/components/live/Passkeys";
import { myPasskeys, requireClient } from "@/server/auth";

export const metadata = { title: "Your account" };

export default async function Page() {
  const s = await requireClient();
  const keys = await myPasskeys();
  return (
    <ClientShell active="today" live>
      <header className="app-top"><h1 className="d-l" style={{ margin: 0 }}>Your account</h1></header>
      <section className="section">
        <p className="t-s muted" style={{ marginTop: 0 }}>{s.name} · {s.email}</p>
        <Link href="/app/plan" className="row" style={{ textDecoration: "none", borderTop: "1px solid var(--line)", borderBottom: "1px solid var(--line)", display: "flex", justifyContent: "space-between", padding: "14px 0", color: "var(--ink)" }}>
          <span><b>Plan and payments</b><span className="t-s muted" style={{ display: "block" }}>Your payments, card details, bringing a friend, ending</span></span><span aria-hidden>›</span>
        </Link>
        <div className="sec-gap" />
        <div className="sec-head"><span className="label">Face ID or fingerprint</span></div>
        <p className="t-s muted">Sign in with your face, finger or screen lock instead of a code. Set it up on each phone, and in the home-screen app too.</p>
        <PasskeyList keys={keys} />
        <div className="sec-gap" />
        <div className="sec-head"><span className="label">Add the app to your home screen</span></div>
        <p className="t-s muted">On iPhone: Share, then Add to Home Screen. The home-screen app signs in separately, so get a code here and type it in there.</p>
        <DeviceCode />
        <div className="sec-gap" />
        <p className="t-xs dim">Rhys sees what you log here: training, check-ins, photos and food. Nobody else does. To get a copy of your data or have it deleted, ask Rhys.</p>
        <SignOutButton />
        <Link href="/app" className="btn btn-line btn-lg btn-block" style={{ textDecoration: "none", marginTop: 12 }}>Back to today</Link>
      </section>
    </ClientShell>
  );
}
