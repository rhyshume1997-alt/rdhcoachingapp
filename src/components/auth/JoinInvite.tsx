"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ClientShell, ProtoBar } from "@/components/client/ClientShell";
import "@/components/client/onboarding.css";
import { Wordmark } from "@/components/brand/Wordmark";
import { AuthPhoto } from "@/components/brand/AuthPhoto";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { Pressable } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { inviteState } from "@/domain/coaching/onboarding";
import { coachClients } from "@/prototype/fixtures";
import { useOnboarding } from "@/prototype/onboarding-store";

/**
 * The link Rhys sends. It names the client, works once, and runs out after 7 days. Accepting it
 * makes their account (no password: Face ID / fingerprint, or email links) and drops them into
 * Start here. Phase 1 checks the token on the server against a stored hash.
 */
export function JoinInvite({ code }: { code: string }) {
  const router = useRouter();
  const { emit } = useFeedback();
  const [s, setS, hydrated] = useOnboarding();
  const [now] = useState(() => new Date().toISOString());
  const entry = Object.entries(s.clients).find(([, c]) => c.invite?.code === code);
  const client = entry ? coachClients.find((c) => c.id === entry[0]) : undefined;
  const state = entry ? inviteState(entry[1], now) : "none";
  const first = client?.name.split(" ")[0];

  const accept = () => {
    if (!entry) return;
    emit("success");
    setS((x) => {
      const c = x.clients[entry[0]]!;
      return { ...x, clients: { ...x.clients, [entry[0]]: { ...c, invite: { ...c.invite!, acceptedAt: new Date().toISOString() } } } };
    });
    router.push("/client/start");
  };

  return (
    <ClientShell active="today" hideTabs>
      <ProtoBar items={[{ href: "/coach/onboarding", label: "← Rhys sends it" }, { href: "/client/start", label: "Start here" }, { href: "/login", label: "Sign in" }]} />
      <header className="app-top"><Wordmark height={22} /><div className="right"><ThemeToggle compact /></div></header>
      <AuthPhoto />
      <main className="auth">
        {!hydrated ? <div style={{ minHeight: 400 }} /> : state === "live" && client ? (
          <>
            <div>
              <div className="label accent">You&apos;re invited</div>
              <h1 className="d-xl">Welcome to RDH, {first}.</h1>
            </div>
            <p>Rhys has set up your account. One tap to make it yours, then a couple of minutes getting set up.</p>
            {entry![1].email && <label className="st-field"><span>Your email</span><input value={entry![1].email} readOnly aria-readonly /></label>}
            <Pressable className="btn btn-accent btn-lg btn-block" feedback={null} onClick={accept}>Set up Face ID or fingerprint</Pressable>
            <button className="st-later" onClick={accept}>Use email links instead</button>
            <p className="auth-demo">Demo only: no account is made and nothing is stored but this browser. In Phase 1 the phone asks for Face ID or fingerprint here.</p>
          </>
        ) : (
          <>
            <div>
              <div className="label">Invite</div>
              <h1 className="d-xl">{state === "used" ? "Already used." : "That link's no good."}</h1>
            </div>
            <p>{state === "used" ? "This invite's been used. If it was you, sign in." : state === "expired" ? "It ran out. Invites last 7 days. Message Rhys for a new one." : "It might be mistyped or old. Message Rhys for a new one."}</p>
            <Link href="/login" className="btn btn-line btn-lg btn-block" style={{ textDecoration: "none" }}>Sign in</Link>
          </>
        )}
      </main>
    </ClientShell>
  );
}
